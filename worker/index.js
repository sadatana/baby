// Cloudflare Worker: 画面（静的ファイル）と API を配信する
//   env.DB: D1 / env.MEDIA: R2 / env.ASSETS: 静的ファイル（public/）
import {
  HttpError, json, uuid, randomToken, hashToken, b64url, randomBytes, recoveryCode, normalizeCode,
} from './util.js';
import { verifyRegistration, verifyAuthentication } from './webauthn.js';
import { generateVapidKeys, sendPush, validEndpoint } from './push.js';

const SESSION_COOKIE = '__Host-sid';
const SESSION_TTL = 60 * 24 * 3600 * 1000; // 60 日
const CHALLENGE_TTL = 5 * 60 * 1000;
const INVITE_TTL = 7 * 24 * 3600 * 1000;
const DEVICE_LINK_TTL = 15 * 60 * 1000;
const RELOGIN_LINK_TTL = 24 * 3600 * 1000;
const MAX_RECORD_BYTES = 32 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 動画（30 秒まで）は元のファイルのまま保存する
const SYNC_PAGE = 500;
const ROLES = ['admin', 'editor', 'viewer'];

// 記録の種類
// care（授乳・おむつ・睡眠）は回数が多いため通知しない
const BABY_TYPES = new Set(['child', 'fetal', 'growth', 'milestone', 'media', 'appointment', 'care', 'vaccine', 'gear', 'name', 'task']);
const MOM_TYPES = { weight: 'weight', journal: 'journal', contraction: 'labor', kick: 'labor' }; // 種類 → 共有設定の項目
const SOCIAL_TYPES = new Set(['reaction', 'comment']);
const SELF_TYPES = new Set(['prefs', 'share']); // id = 本人のユーザー ID
const ALL_TYPES = new Set([...BABY_TYPES, ...Object.keys(MOM_TYPES), ...SOCIAL_TYPES, ...SELF_TYPES]);
const ID_RE = /^[A-Za-z0-9._:-]{1,100}$/;
// 家族に通知する記録の種類と、通知の文言
const NOTIFY_LABELS = {
  appointment: '健診の予定', fetal: '健診の記録', growth: '身長・体重の記録', milestone: 'できごと', media: '写真・動画', comment: 'コメント', child: '赤ちゃんの情報',
};
const NOTIFY_INTERVAL = 10 * 60 * 1000; // 同じ端末への通知は 10 分に 1 回まで

export default {
  async fetch(request, env, execCtx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await handleApi(request, env, url, execCtx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.code || e.message }, e.status);
      console.error(e);
      return json({ error: 'internal_error' }, 500);
    }
  },
  // 毎朝 9 時（日本時間）: 翌日の健診・通院の予定と予防接種の予定を家族に通知する（wrangler.jsonc の triggers.crons）
  async scheduled(event, env, execCtx) {
    const job = sendReminders(env, event.scheduledTime || Date.now()).catch((e) => console.error(e));
    if (execCtx?.waitUntil) execCtx.waitUntil(job);
    else await job;
  },
};

// ---------- ルーティング ----------

const routes = [];
function route(method, pattern, handler) {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
  routes.push({ method, re, keys, handler });
}

async function handleApi(request, env, url, execCtx) {
  const ctx = {
    // レスポンスを返した後に続ける処理（通知の送信など）。テストや開発用サーバーではその場で待つ
    background: [],
    request,
    env,
    url,
    db: env.DB,
    now: Date.now(),
    origin: url.origin,
    rpId: url.hostname,
  };
  // 別サイトからの書き込みを防ぐ
  if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) {
    throw new HttpError(403, 'bad origin', 'bad_origin');
  }
  for (const r of routes) {
    if (r.method !== request.method) continue;
    const m = r.re.exec(url.pathname);
    if (!m) continue;
    ctx.params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const res = await r.handler(ctx);
    if (ctx.background.length) {
      const all = Promise.allSettled(ctx.background);
      if (execCtx?.waitUntil) execCtx.waitUntil(all);
      else await all;
    }
    return res;
  }
  throw new HttpError(404, 'not found', 'not_found');
}

async function body(ctx) {
  try {
    const data = await ctx.request.json();
    if (!data || typeof data !== 'object') throw new Error();
    return data;
  } catch {
    throw new HttpError(400, 'invalid json', 'invalid_json');
  }
}

function text(v, max, field) {
  const s = String(v ?? '').trim();
  if (!s || s.length > max) throw new HttpError(400, `invalid ${field}`, `invalid_${field}`);
  return s;
}

// ---------- セッション ----------

function readCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

function sessionCookie(token, maxAgeMs) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}`;
}

async function currentUser(ctx, { required = true } = {}) {
  if (ctx.user !== undefined) return ctx.user;
  const token = readCookie(ctx.request, SESSION_COOKIE);
  let user = null;
  if (token) {
    user = await ctx.db.prepare(
      `SELECT u.id, u.display_name FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    ).bind(await hashToken(token), ctx.now).first();
  }
  ctx.user = user ? { id: user.id, displayName: user.display_name } : null;
  if (!ctx.user && required) throw new HttpError(401, 'login required', 'unauthorized');
  return ctx.user;
}

async function createSession(ctx, userId) {
  const token = randomToken();
  await ctx.db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await hashToken(token), userId, ctx.now, ctx.now + SESSION_TTL).run();
  return sessionCookie(token, SESSION_TTL);
}

async function mePayload(ctx, userId) {
  const user = await ctx.db.prepare('SELECT id, display_name FROM users WHERE id = ?').bind(userId).first();
  const { results } = await ctx.db.prepare(
    `SELECT g.id, g.name, m.role FROM memberships m JOIN groups g ON g.id = m.group_id
     WHERE m.user_id = ? ORDER BY m.created_at`,
  ).bind(userId).all();
  const devices = await ctx.db.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?').bind(userId).first();
  return {
    user: { id: user.id, displayName: user.display_name },
    groups: results.map((g) => ({ id: g.id, name: g.name, role: g.role })),
    devices: devices.n,
  };
}

async function membership(ctx, groupId, roles = ROLES) {
  const user = await currentUser(ctx);
  const m = await ctx.db.prepare('SELECT role FROM memberships WHERE group_id = ? AND user_id = ?')
    .bind(groupId, user.id).first();
  if (!m) throw new HttpError(404, 'group not found', 'not_found');
  if (!roles.includes(m.role)) throw new HttpError(403, 'forbidden', 'forbidden');
  return { user, role: m.role };
}

// ---------- パスキー登録・ログイン ----------

async function findLink(ctx, token) {
  const link = await ctx.db.prepare('SELECT * FROM links WHERE token_hash = ?').bind(await hashToken(token)).first();
  if (!link || link.used_at || link.expires_at < ctx.now) throw new HttpError(400, 'link expired', 'link_invalid');
  return link;
}

async function findInvite(ctx, token) {
  const inv = await ctx.db.prepare(
    `SELECT i.*, g.name AS group_name, u.display_name AS inviter FROM invites i
     JOIN groups g ON g.id = i.group_id LEFT JOIN users u ON u.id = i.created_by WHERE i.token_hash = ?`,
  ).bind(await hashToken(String(token || ''))).first();
  if (!inv || inv.used_at || inv.expires_at < ctx.now) throw new HttpError(400, 'invite expired', 'invite_invalid');
  return inv;
}

async function saveChallenge(ctx, kind, data) {
  await ctx.db.prepare('DELETE FROM challenges WHERE expires_at < ?').bind(ctx.now).run();
  const id = uuid();
  const challenge = b64url(randomBytes(32));
  await ctx.db.prepare('INSERT INTO challenges (id, challenge, kind, data, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, challenge, kind, JSON.stringify(data), ctx.now + CHALLENGE_TTL).run();
  return { id, challenge };
}

async function takeChallenge(ctx, id, kind) {
  const row = await ctx.db.prepare('DELETE FROM challenges WHERE id = ? AND kind = ? RETURNING *')
    .bind(String(id || ''), kind).first();
  if (!row || row.expires_at < ctx.now) throw new HttpError(400, 'challenge expired', 'challenge_invalid');
  return { challenge: row.challenge, data: JSON.parse(row.data) };
}

const APP_NAME = 'すくすくノート';

route('GET', '/api/health', () => json({ ok: true }));

// intent: { type: 'new' } 新しく家族グループを作る / { type: 'invite', token } 招待で参加 / { type: 'link', token } 既存アカウントに端末を追加
route('POST', '/api/auth/register/options', async (ctx) => {
  const b = await body(ctx);
  const intent = b.intent || {};
  let userId;
  let name;
  let exclude = [];
  if (intent.type === 'new' || intent.type === 'invite') {
    if (intent.type === 'invite') await findInvite(ctx, intent.token);
    name = text(b.displayName, 20, 'name');
    userId = uuid();
  } else if (intent.type === 'link') {
    const link = await findLink(ctx, String(intent.token || ''));
    const user = await ctx.db.prepare('SELECT id, display_name FROM users WHERE id = ?').bind(link.user_id).first();
    userId = user.id;
    name = user.display_name;
    const { results } = await ctx.db.prepare('SELECT id FROM passkeys WHERE user_id = ?').bind(userId).all();
    exclude = results.map((r) => ({ type: 'public-key', id: r.id }));
  } else {
    throw new HttpError(400, 'invalid intent', 'invalid_intent');
  }
  const ch = await saveChallenge(ctx, 'register', { intent, userId, displayName: name });
  return json({
    challengeId: ch.id,
    options: {
      challenge: ch.challenge,
      rp: { name: APP_NAME, id: ctx.rpId },
      user: { id: b64url(new TextEncoder().encode(userId)), name, displayName: name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'preferred' },
      attestation: 'none',
      excludeCredentials: exclude,
      timeout: CHALLENGE_TTL,
    },
  });
});

route('POST', '/api/auth/register/verify', async (ctx) => {
  const b = await body(ctx);
  const { challenge, data } = await takeChallenge(ctx, b.challengeId, 'register');
  const cred = await verifyRegistration(b.credential, { challenge, origin: ctx.origin, rpId: ctx.rpId });
  const exists = await ctx.db.prepare('SELECT id FROM passkeys WHERE id = ?').bind(cred.credentialId).first();
  if (exists) throw new HttpError(409, 'already registered', 'passkey_exists');

  const { intent, userId, displayName } = data;
  const deviceName = String(b.deviceName || '').slice(0, 40);
  const stmts = [];
  let recovery = null;
  if (intent.type === 'new') {
    const groupName = text(b.groupName || `${displayName}の家族`, 30, 'group_name');
    const groupId = uuid();
    recovery = recoveryCode();
    stmts.push(
      ctx.db.prepare('INSERT INTO users (id, display_name, created_at) VALUES (?, ?, ?)').bind(userId, displayName, ctx.now),
      ctx.db.prepare('INSERT INTO groups (id, name, seq, created_at) VALUES (?, ?, 0, ?)').bind(groupId, groupName, ctx.now),
      ctx.db.prepare('INSERT INTO memberships (group_id, user_id, role, created_at) VALUES (?, ?, ?, ?)')
        .bind(groupId, userId, 'admin', ctx.now),
      ctx.db.prepare('INSERT INTO recovery_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)')
        .bind(userId, await hashToken(normalizeCode(recovery)), ctx.now),
    );
  } else if (intent.type === 'invite') {
    const inv = await findInvite(ctx, intent.token);
    // 1 回限り: 同時に使われても片方だけが成功するよう条件付きで更新する
    const used = await ctx.db.prepare(
      'UPDATE invites SET used_at = ?, used_by = ? WHERE token_hash = ? AND used_at IS NULL RETURNING group_id',
    ).bind(ctx.now, userId, inv.token_hash).first();
    if (!used) throw new HttpError(400, 'invite expired', 'invite_invalid');
    recovery = recoveryCode();
    stmts.push(
      ctx.db.prepare('INSERT INTO users (id, display_name, created_at) VALUES (?, ?, ?)').bind(userId, displayName, ctx.now),
      ctx.db.prepare('INSERT INTO memberships (group_id, user_id, role, created_at) VALUES (?, ?, ?, ?)')
        .bind(inv.group_id, userId, inv.role, ctx.now),
      ctx.db.prepare('INSERT INTO recovery_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)')
        .bind(userId, await hashToken(normalizeCode(recovery)), ctx.now),
    );
  } else {
    const link = await findLink(ctx, String(intent.token || ''));
    if (link.user_id !== userId) throw new HttpError(400, 'link mismatch', 'link_invalid');
    const used = await ctx.db.prepare('UPDATE links SET used_at = ? WHERE token_hash = ? AND used_at IS NULL RETURNING user_id')
      .bind(ctx.now, link.token_hash).first();
    if (!used) throw new HttpError(400, 'link expired', 'link_invalid');
  }
  stmts.push(ctx.db.prepare(
    `INSERT INTO passkeys (id, user_id, alg, public_key, sign_count, device_name, created_at, last_used_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(cred.credentialId, userId, cred.alg, JSON.stringify(cred.jwk), cred.signCount, deviceName, ctx.now, ctx.now));
  await ctx.db.batch(stmts);

  const cookie = await createSession(ctx, userId);
  return json({ ...(await mePayload(ctx, userId)), recoveryCode: recovery }, 200, { 'set-cookie': cookie });
});

route('POST', '/api/auth/login/options', async (ctx) => {
  const ch = await saveChallenge(ctx, 'login', {});
  return json({
    challengeId: ch.id,
    options: { challenge: ch.challenge, rpId: ctx.rpId, userVerification: 'preferred', allowCredentials: [], timeout: CHALLENGE_TTL },
  });
});

route('POST', '/api/auth/login/verify', async (ctx) => {
  const b = await body(ctx);
  const { challenge } = await takeChallenge(ctx, b.challengeId, 'login');
  const row = await ctx.db.prepare('SELECT * FROM passkeys WHERE id = ?').bind(String(b.credential?.id || '')).first();
  if (!row) throw new HttpError(401, 'unknown passkey', 'unknown_passkey');
  const { signCount } = await verifyAuthentication(b.credential, {
    challenge,
    origin: ctx.origin,
    rpId: ctx.rpId,
    passkey: { alg: row.alg, jwk: JSON.parse(row.public_key), signCount: row.sign_count },
  });
  await ctx.db.prepare('UPDATE passkeys SET sign_count = ?, last_used_at = ? WHERE id = ?').bind(signCount, ctx.now, row.id).run();
  const cookie = await createSession(ctx, row.user_id);
  return json(await mePayload(ctx, row.user_id), 200, { 'set-cookie': cookie });
});

// 復旧コード → パスキーを登録し直すためのリンク
route('POST', '/api/auth/recover', async (ctx) => {
  const b = await body(ctx);
  const code = normalizeCode(b.code);
  if (code.length !== 16) throw new HttpError(400, 'invalid code', 'invalid_code');
  const row = await ctx.db.prepare('SELECT user_id FROM recovery_codes WHERE code_hash = ?').bind(await hashToken(code)).first();
  if (!row) throw new HttpError(400, 'invalid code', 'invalid_code');
  const token = await createLink(ctx, row.user_id, 'recovery', row.user_id, DEVICE_LINK_TTL);
  return json({ token });
});

route('POST', '/api/auth/logout', async (ctx) => {
  const token = readCookie(ctx.request, SESSION_COOKIE);
  if (token) await ctx.db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hashToken(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
});

async function createLink(ctx, userId, kind, createdBy, ttl) {
  const token = randomToken();
  await ctx.db.prepare(
    'INSERT INTO links (token_hash, user_id, kind, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(await hashToken(token), userId, kind, createdBy, ctx.now, ctx.now + ttl).run();
  return token;
}

// ---------- 自分のアカウント ----------

route('GET', '/api/me', async (ctx) => {
  const user = await currentUser(ctx);
  return json(await mePayload(ctx, user.id));
});

route('PATCH', '/api/me', async (ctx) => {
  const user = await currentUser(ctx);
  const b = await body(ctx);
  await ctx.db.prepare('UPDATE users SET display_name = ? WHERE id = ?').bind(text(b.displayName, 20, 'name'), user.id).run();
  return json(await mePayload(ctx, user.id));
});

route('POST', '/api/me/device-link', async (ctx) => {
  const user = await currentUser(ctx);
  const token = await createLink(ctx, user.id, 'device', user.id, DEVICE_LINK_TTL);
  return json({ token, expiresAt: ctx.now + DEVICE_LINK_TTL });
});

route('POST', '/api/me/recovery-code', async (ctx) => {
  const user = await currentUser(ctx);
  const code = recoveryCode();
  await ctx.db.prepare(
    `INSERT INTO recovery_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, created_at = excluded.created_at`,
  ).bind(user.id, await hashToken(normalizeCode(code)), ctx.now).run();
  return json({ recoveryCode: code });
});

// 退会: 自分だけのグループは削除し、他の家族がいるグループからは抜ける（ママ個人の記録は削除）
route('DELETE', '/api/me', async (ctx) => {
  const user = await currentUser(ctx);
  const { results } = await ctx.db.prepare('SELECT group_id, role FROM memberships WHERE user_id = ?').bind(user.id).all();
  for (const m of results) await checkCanLeave(ctx, m.group_id, user.id, m.role);
  for (const m of results) await leaveGroup(ctx, m.group_id, user.id);
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    ctx.db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').bind(user.id),
    ctx.db.prepare('DELETE FROM passkeys WHERE user_id = ?').bind(user.id),
    ctx.db.prepare('DELETE FROM links WHERE user_id = ?').bind(user.id),
    ctx.db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(user.id),
    ctx.db.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
});

// ---------- 家族グループ・招待 ----------

route('GET', '/api/invites/:token', async (ctx) => {
  const inv = await findInvite(ctx, ctx.params.token);
  return json({ groupName: inv.group_name, role: inv.role, invitedBy: inv.inviter || '', expiresAt: inv.expires_at });
});

route('PATCH', '/api/groups/:gid', async (ctx) => {
  await membership(ctx, ctx.params.gid, ['admin']);
  const b = await body(ctx);
  await ctx.db.prepare('UPDATE groups SET name = ? WHERE id = ?').bind(text(b.name, 30, 'group_name'), ctx.params.gid).run();
  return json({ ok: true });
});

route('GET', '/api/groups/:gid/members', async (ctx) => {
  await membership(ctx, ctx.params.gid);
  const { results } = await ctx.db.prepare(
    `SELECT m.user_id, u.display_name, m.role, m.created_at FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.group_id = ? ORDER BY m.created_at`,
  ).bind(ctx.params.gid).all();
  return json({ members: results.map((r) => ({ userId: r.user_id, displayName: r.display_name, role: r.role, joinedAt: r.created_at })) });
});

route('POST', '/api/groups/:gid/invites', async (ctx) => {
  const { user } = await membership(ctx, ctx.params.gid, ['admin']);
  const b = await body(ctx);
  if (!ROLES.includes(b.role)) throw new HttpError(400, 'invalid role', 'invalid_role');
  const token = randomToken();
  await ctx.db.prepare(
    'INSERT INTO invites (token_hash, group_id, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(await hashToken(token), ctx.params.gid, b.role, user.id, ctx.now, ctx.now + INVITE_TTL).run();
  return json({ token, role: b.role, expiresAt: ctx.now + INVITE_TTL });
});

async function adminCount(ctx, groupId) {
  const r = await ctx.db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE group_id = ? AND role = 'admin'").bind(groupId).first();
  return r.n;
}

async function memberCount(ctx, groupId) {
  const r = await ctx.db.prepare('SELECT COUNT(*) AS n FROM memberships WHERE group_id = ?').bind(groupId).first();
  return r.n;
}

async function checkCanLeave(ctx, groupId, userId, role) {
  if (role === 'admin' && (await adminCount(ctx, groupId)) === 1 && (await memberCount(ctx, groupId)) > 1) {
    throw new HttpError(409, 'last admin', 'last_admin');
  }
}

async function leaveGroup(ctx, groupId, userId) {
  if ((await memberCount(ctx, groupId)) <= 1) {
    await deleteGroup(ctx, groupId);
    return;
  }
  // 本人のママの記録・設定・リアクション・コメントは削除する（赤ちゃんの記録は家族のものとして残す）
  const personal = [...Object.keys(MOM_TYPES), ...SOCIAL_TYPES, ...SELF_TYPES];
  const { results } = await ctx.db.prepare(
    `SELECT type, id FROM records WHERE group_id = ? AND owner_id = ? AND deleted_at IS NULL
     AND type IN (${personal.map(() => '?').join(',')})`,
  ).bind(groupId, userId, ...personal).all();
  await tombstone(ctx, groupId, userId, results);
  await ctx.db.prepare('DELETE FROM memberships WHERE group_id = ? AND user_id = ?').bind(groupId, userId).run();
}

async function deleteGroup(ctx, groupId) {
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM records WHERE group_id = ?').bind(groupId),
    ctx.db.prepare('DELETE FROM invites WHERE group_id = ?').bind(groupId),
    ctx.db.prepare('DELETE FROM memberships WHERE group_id = ?').bind(groupId),
    ctx.db.prepare('DELETE FROM groups WHERE id = ?').bind(groupId),
  ]);
  let cursor;
  do {
    const list = await ctx.env.MEDIA.list({ prefix: `${groupId}/`, cursor });
    if (list.objects.length) await ctx.env.MEDIA.delete(list.objects.map((o) => o.key));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
}

route('PATCH', '/api/groups/:gid/members/:uid', async (ctx) => {
  await membership(ctx, ctx.params.gid, ['admin']);
  const b = await body(ctx);
  if (!ROLES.includes(b.role)) throw new HttpError(400, 'invalid role', 'invalid_role');
  const target = await ctx.db.prepare('SELECT role FROM memberships WHERE group_id = ? AND user_id = ?')
    .bind(ctx.params.gid, ctx.params.uid).first();
  if (!target) throw new HttpError(404, 'member not found', 'not_found');
  if (target.role === 'admin' && b.role !== 'admin' && (await adminCount(ctx, ctx.params.gid)) === 1) {
    throw new HttpError(409, 'last admin', 'last_admin');
  }
  await ctx.db.prepare('UPDATE memberships SET role = ? WHERE group_id = ? AND user_id = ?').bind(b.role, ctx.params.gid, ctx.params.uid).run();
  return json({ ok: true });
});

// メンバーの削除（管理者）・グループからの退出（本人）
route('DELETE', '/api/groups/:gid/members/:uid', async (ctx) => {
  const { user, role } = await membership(ctx, ctx.params.gid);
  const self = ctx.params.uid === user.id;
  if (!self && role !== 'admin') throw new HttpError(403, 'forbidden', 'forbidden');
  const target = await ctx.db.prepare('SELECT role FROM memberships WHERE group_id = ? AND user_id = ?')
    .bind(ctx.params.gid, ctx.params.uid).first();
  if (!target) throw new HttpError(404, 'member not found', 'not_found');
  await checkCanLeave(ctx, ctx.params.gid, ctx.params.uid, target.role);
  await leaveGroup(ctx, ctx.params.gid, ctx.params.uid);
  return json({ ok: true });
});

// 端末をすべてなくしたメンバー向けの再ログイン用リンク（管理者が発行）
route('POST', '/api/groups/:gid/members/:uid/relogin-link', async (ctx) => {
  const { user } = await membership(ctx, ctx.params.gid, ['admin']);
  const target = await ctx.db.prepare('SELECT 1 AS ok FROM memberships WHERE group_id = ? AND user_id = ?')
    .bind(ctx.params.gid, ctx.params.uid).first();
  if (!target) throw new HttpError(404, 'member not found', 'not_found');
  const token = await createLink(ctx, ctx.params.uid, 'relogin', user.id, RELOGIN_LINK_TTL);
  return json({ token, expiresAt: ctx.now + RELOGIN_LINK_TTL });
});

// ---------- 同期 ----------

async function allocSeq(ctx, groupId, n) {
  const row = await ctx.db.prepare('UPDATE groups SET seq = seq + ? WHERE id = ? RETURNING seq').bind(n, groupId).first();
  return row.seq - n + 1;
}

async function shareSettings(ctx, groupId) {
  const { results } = await ctx.db.prepare(
    "SELECT owner_id, data FROM records WHERE group_id = ? AND type = 'share' AND deleted_at IS NULL",
  ).bind(groupId).all();
  return new Map(results.map((r) => [r.owner_id, JSON.parse(r.data)]));
}

export function isVisible(row, userId, shares) {
  if (row.type === 'prefs') return row.owner_id === userId;
  const category = MOM_TYPES[row.type];
  if (!category || row.owner_id === userId) return true;
  return !row.private && !!shares.get(row.owner_id)?.[category];
}

route('GET', '/api/groups/:gid/sync', async (ctx) => {
  const { user } = await membership(ctx, ctx.params.gid);
  const since = Math.max(0, Number(ctx.url.searchParams.get('since')) || 0);
  const shares = await shareSettings(ctx, ctx.params.gid);
  const { results } = await ctx.db.prepare(
    'SELECT * FROM records WHERE group_id = ? AND seq > ? ORDER BY seq LIMIT ?',
  ).bind(ctx.params.gid, since, SYNC_PAGE).all();
  const records = results.map((r) => (r.deleted_at || !isVisible(r, user.id, shares)
    ? { type: r.type, id: r.id, deleted: true, seq: r.seq }
    : {
      type: r.type,
      id: r.id,
      data: JSON.parse(r.data),
      ownerId: r.owner_id,
      createdBy: r.created_by,
      updatedBy: r.updated_by,
      updatedAt: r.updated_at,
      seq: r.seq,
    }));
  const cursor = results.length ? results[results.length - 1].seq : since;
  return json({ records, cursor, more: results.length === SYNC_PAGE });
});

function canWrite(type, role, existing, userId, deleting) {
  if (BABY_TYPES.has(type)) return role !== 'viewer';
  if (MOM_TYPES[type]) return role !== 'viewer' && (!existing || existing.owner_id === userId);
  if (SOCIAL_TYPES.has(type)) {
    if (!existing || existing.owner_id === userId) return true;
    return type === 'comment' && deleting && role === 'admin';
  }
  return true; // prefs / share（id = 本人で確認済み）
}

async function tombstone(ctx, groupId, userId, rows) {
  if (!rows.length) return;
  const base = await allocSeq(ctx, groupId, rows.length);
  await ctx.db.batch(rows.map((r, i) => ctx.db.prepare(
    `UPDATE records SET data = '{}', deleted_at = ?, updated_at = ?, updated_by = ?, seq = ?
     WHERE group_id = ? AND type = ? AND id = ?`,
  ).bind(ctx.now, ctx.now, userId, base + i, groupId, r.type, r.id)));
}

route('POST', '/api/groups/:gid/sync', async (ctx) => {
  const { user, role } = await membership(ctx, ctx.params.gid);
  const gid = ctx.params.gid;
  const b = await body(ctx);
  const changes = Array.isArray(b.changes) ? b.changes.slice(0, 200) : [];
  const results = [];
  const writes = [];
  const mediaToDelete = [];
  let shareChanged = false;

  for (const c of changes) {
    const result = { type: c?.type, id: c?.id };
    results.push(result);
    if (!ALL_TYPES.has(c?.type) || !ID_RE.test(String(c?.id ?? ''))) {
      result.status = 'invalid';
      continue;
    }
    if (SELF_TYPES.has(c.type) && c.id !== user.id) {
      result.status = 'forbidden';
      continue;
    }
    const deleting = !!c.deleted;
    const data = deleting ? {} : c.data;
    const dataText = JSON.stringify(data ?? null);
    if (!deleting && (!data || typeof data !== 'object' || Array.isArray(data) || dataText.length > MAX_RECORD_BYTES)) {
      result.status = 'invalid';
      continue;
    }
    const existing = await ctx.db.prepare('SELECT owner_id, updated_at, deleted_at FROM records WHERE group_id = ? AND type = ? AND id = ?')
      .bind(gid, c.type, c.id).first();
    if (!canWrite(c.type, role, existing, user.id, deleting)) {
      result.status = 'forbidden';
      continue;
    }
    const updatedAt = Math.min(Number(c.updatedAt) || ctx.now, ctx.now);
    if (existing && existing.updated_at > updatedAt) {
      result.status = 'stale';
      continue;
    }
    if (deleting && (!existing || existing.deleted_at)) {
      result.status = 'ok';
      continue;
    }
    result.status = 'ok';
    writes.push({ c, deleting, dataText, updatedAt, owner: existing?.owner_id ?? user.id, existed: !!existing });
    if (c.type === 'media' && deleting) mediaToDelete.push(c.id);
    if (c.type === 'share') shareChanged = true;
  }

  if (writes.length) {
    const base = await allocSeq(ctx, gid, writes.length);
    await ctx.db.batch(writes.map((w, i) => ctx.db.prepare(
      `INSERT INTO records (group_id, type, id, owner_id, data, private, created_by, updated_by, created_at, updated_at, deleted_at, seq)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(group_id, type, id) DO UPDATE SET data = excluded.data, private = excluded.private,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, seq = excluded.seq`,
    ).bind(
      gid, w.c.type, w.c.id, w.owner, w.dataText, w.c.type === 'journal' && w.c.data?.private ? 1 : 0,
      user.id, user.id, ctx.now, w.updatedAt, w.deleting ? ctx.now : null, base + i,
    )));
  }

  if (shareChanged) {
    // 共有設定が変わったら、家族の端末が表示・非表示を更新できるよう本人のママの記録を再送する
    const types = Object.keys(MOM_TYPES);
    const { results: rows } = await ctx.db.prepare(
      `SELECT type, id FROM records WHERE group_id = ? AND owner_id = ? AND deleted_at IS NULL
       AND type IN (${types.map(() => '?').join(',')})`,
    ).bind(gid, user.id, ...types).all();
    if (rows.length) {
      const base = await allocSeq(ctx, gid, rows.length);
      await ctx.db.batch(rows.map((r, i) => ctx.db.prepare('UPDATE records SET seq = ? WHERE group_id = ? AND type = ? AND id = ?')
        .bind(base + i, gid, r.type, r.id)));
    }
  }

  if (mediaToDelete.length) {
    await ctx.env.MEDIA.delete(mediaToDelete.flatMap((id) => [`${gid}/${id}/full`, `${gid}/${id}/thumb`]));
  }

  // 新しく追加された記録を家族に通知する（更新・削除は通知しない）
  const added = writes.filter((w) => !w.deleting && NOTIFY_LABELS[w.c.type] && !w.existed);
  if (added.length) ctx.background.push(notifyFamily(ctx, gid, user, added.map((w) => w.c.type)));
  // 陣痛のお知らせ（本人がオンにしている場合だけ）
  if (writes.some((w) => w.c.type === 'contraction' && !w.deleting && !w.existed)) ctx.background.push(laborAlert(ctx, gid, user));
  return json({ results });
});

// ---------- プッシュ通知 ----------

async function vapidKeys(ctx) {
  if (ctx.env.VAPID_PUBLIC_KEY && ctx.env.VAPID_PRIVATE_KEY) {
    return { publicKey: ctx.env.VAPID_PUBLIC_KEY, privateKey: JSON.parse(ctx.env.VAPID_PRIVATE_KEY) };
  }
  const row = await ctx.db.prepare("SELECT value FROM app_settings WHERE key = 'vapid'").first();
  if (row) return JSON.parse(row.value);
  // 初回: 鍵を作って保存する（同時に作られた場合は先に保存された方を使う）
  const keys = await generateVapidKeys();
  await ctx.db.prepare("INSERT INTO app_settings (key, value) VALUES ('vapid', ?) ON CONFLICT(key) DO NOTHING")
    .bind(JSON.stringify(keys)).run();
  return JSON.parse((await ctx.db.prepare("SELECT value FROM app_settings WHERE key = 'vapid'").first()).value);
}

function pushSubject(ctx) {
  return ctx.env.VAPID_SUBJECT || `mailto:noreply@${ctx.url?.hostname || new URL(ctx.env.APP_ORIGIN || 'https://localhost').hostname}`;
}

// 日本時間での日付（YYYY-MM-DD）
const JST = 9 * 3600 * 1000;
export function jstDate(ms) {
  return new Date(ms + JST).toISOString().slice(0, 10);
}

// 翌日の予定（健診・通院の予定、予防接種の予定）がある家族グループのメンバー全員に通知する
export async function sendReminders(env, now = Date.now()) {
  const ctx = { env, db: env.DB, now };
  const tomorrow = jstDate(now + 24 * 3600 * 1000);
  const { results } = await env.DB.prepare(
    `SELECT group_id, type, data FROM records
     WHERE deleted_at IS NULL AND type IN ('appointment', 'vaccine')
       AND (json_extract(data, '$.date') = ? OR json_extract(data, '$.plannedDate') = ?)`,
  ).bind(tomorrow, tomorrow).all();
  const byGroup = new Map();
  for (const r of results) {
    const d = JSON.parse(r.data);
    let text = null;
    if (r.type === 'appointment' && d.date === tomorrow && !d.done) text = `${d.title || '予定'}${d.time ? ` ${d.time}` : ''}`;
    if (r.type === 'vaccine' && d.plannedDate === tomorrow && !d.doneDate) text = `予防接種 ${d.label || ''}${d.time ? ` ${d.time}` : ''}`.trim();
    if (!text) continue;
    if (!byGroup.has(r.group_id)) byGroup.set(r.group_id, []);
    byGroup.get(r.group_id).push(text);
  }
  if (!byGroup.size) return 0;
  const keys = await vapidKeys(ctx);
  const subject = pushSubject(ctx);
  let sent = 0;
  for (const [gid, items] of byGroup) {
    const { results: subs } = await env.DB.prepare(
      `SELECT p.endpoint, p.p256dh, p.auth FROM push_subscriptions p
       JOIN memberships m ON m.user_id = p.user_id AND m.group_id = ?`,
    ).bind(gid).all();
    const body = `明日の予定: ${items.slice(0, 3).join('、')}${items.length > 3 ? ` ほか${items.length - 3}件` : ''}`;
    const payload = { title: 'すくすくノート', body, url: '/#lists', tag: `reminder-${gid}-${tomorrow}` };
    await Promise.all(subs.map(async (s) => {
      const r = await sendPush(s, payload, keys, subject, env.PUSH_FETCH || fetch);
      if (r === 'gone') await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(s.endpoint).run();
      if (r === 'ok') sent += 1;
    }));
  }
  return sent;
}

// 陣痛: 計測を始めたとき（3時間ぶりの1回目）と、間隔が10分以内になったときに家族へ知らせる
const LABOR_WINDOW = 3 * 3600 * 1000;
export function laborStage(starts) {
  // starts: 直近 3 時間の開始時刻（昇順）。最後が今回追加されたもの
  if (starts.length === 1) return 'start';
  const within10 = (arr) => {
    const recent = arr.slice(-5);
    if (recent.length < 4) return false;
    return (recent[recent.length - 1] - recent[0]) / (recent.length - 1) <= 10 * 60 * 1000;
  };
  return within10(starts) && !within10(starts.slice(0, -1)) ? 'ten' : null;
}

async function laborAlert(ctx, gid, user) {
  const share = (await shareSettings(ctx, gid)).get(user.id);
  if (!share?.laborAlert) return;
  const { results } = await ctx.db.prepare(
    `SELECT json_extract(data, '$.start') AS start FROM records
     WHERE group_id = ? AND type = 'contraction' AND owner_id = ? AND deleted_at IS NULL
       AND json_extract(data, '$.start') >= ? ORDER BY start`,
  ).bind(gid, user.id, ctx.now - LABOR_WINDOW).all();
  const stage = laborStage(results.map((r) => Number(r.start)).filter(Number.isFinite));
  if (!stage) return;
  // 同じ段階の通知は 3 時間に 1 回まで
  const key = `labor:${gid}:${user.id}:${stage}`;
  const memo = await ctx.db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(key).first();
  if (memo && ctx.now - Number(memo.value) < LABOR_WINDOW) return;
  await ctx.db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, String(ctx.now)).run();
  const { results: subs } = await ctx.db.prepare(
    `SELECT p.endpoint, p.p256dh, p.auth FROM push_subscriptions p
     JOIN memberships m ON m.user_id = p.user_id AND m.group_id = ?
     WHERE p.user_id != ?`,
  ).bind(gid, user.id).all();
  if (!subs.length) return;
  const keys = await vapidKeys(ctx);
  const payload = {
    title: 'すくすくノート',
    body: stage === 'start'
      ? `${user.displayName}さんが陣痛の計測を始めました`
      : `${user.displayName}さんの陣痛の間隔が10分以内になりました`,
    url: '/#mom',
    tag: `labor-${gid}-${user.id}`,
    urgent: true,
  };
  const subject = pushSubject(ctx);
  // 大事なお知らせなので、通常の 10 分の間引きはしない
  await Promise.all(subs.map(async (s) => {
    const r = await sendPush(s, payload, keys, subject, ctx.env.PUSH_FETCH || fetch);
    if (r === 'gone') await ctx.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(s.endpoint).run();
  }));
}

async function notifyFamily(ctx, gid, author, types) {
  const { results } = await ctx.db.prepare(
    `SELECT p.endpoint, p.p256dh, p.auth, p.last_sent_at FROM push_subscriptions p
     JOIN memberships m ON m.user_id = p.user_id AND m.group_id = ?
     WHERE p.user_id != ?`,
  ).bind(gid, author.id).all();
  const targets = results.filter((s) => !s.last_sent_at || ctx.now - s.last_sent_at >= NOTIFY_INTERVAL);
  if (!targets.length) return;
  const keys = await vapidKeys(ctx);
  const label = NOTIFY_LABELS[types.find((t) => t !== 'child') || types[0]];
  const payload = {
    title: 'すくすくノート',
    body: `${author.displayName}さんが${label}を追加しました`,
    url: '/#album',
    tag: `group-${gid}`,
  };
  const subject = pushSubject(ctx);
  await Promise.all(targets.map(async (s) => {
    const r = await sendPush(s, payload, keys, subject, ctx.env.PUSH_FETCH || fetch);
    if (r === 'gone') await ctx.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(s.endpoint).run();
    else if (r === 'ok') await ctx.db.prepare('UPDATE push_subscriptions SET last_sent_at = ? WHERE endpoint = ?').bind(ctx.now, s.endpoint).run();
  }));
}

route('GET', '/api/push/key', async (ctx) => {
  await currentUser(ctx);
  return json({ publicKey: (await vapidKeys(ctx)).publicKey });
});

route('POST', '/api/push/subscribe', async (ctx) => {
  const user = await currentUser(ctx);
  const b = await body(ctx);
  const endpoint = String(b.endpoint || '');
  const p256dh = String(b.keys?.p256dh || '');
  const auth = String(b.keys?.auth || '');
  if (!validEndpoint(endpoint) || !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) {
    throw new HttpError(400, 'invalid subscription', 'invalid_subscription');
  }
  await ctx.db.prepare(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
  ).bind(endpoint, user.id, p256dh, auth, ctx.now).run();
  return json({ ok: true });
});

route('DELETE', '/api/push/subscribe', async (ctx) => {
  const user = await currentUser(ctx);
  const b = await body(ctx);
  await ctx.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(String(b.endpoint || ''), user.id).run();
  return json({ ok: true });
});

// ---------- 写真 ----------

function mediaKey(ctx) {
  const { gid, id, size } = ctx.params;
  if (!ID_RE.test(id) || !['full', 'thumb'].includes(size)) throw new HttpError(400, 'invalid media', 'invalid_media');
  return `${gid}/${id}/${size}`;
}

route('PUT', '/api/groups/:gid/media/:id/:size', async (ctx) => {
  await membership(ctx, ctx.params.gid, ['admin', 'editor']);
  const key = mediaKey(ctx);
  const type = ctx.request.headers.get('content-type') || '';
  const image = /^image\/(jpeg|png|webp)$/.test(type);
  const video = ctx.params.size === 'full' && /^video\/(mp4|quicktime|webm)$/.test(type);
  if (!image && !video) throw new HttpError(415, 'unsupported media type', 'unsupported_media');
  const buf = await ctx.request.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > (video ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)) throw new HttpError(413, 'too large', 'too_large');
  await ctx.env.MEDIA.put(key, buf, { httpMetadata: { contentType: type } });
  return json({ ok: true, bytes: buf.byteLength });
});

route('GET', '/api/groups/:gid/media/:id/:size', async (ctx) => {
  await membership(ctx, ctx.params.gid);
  const obj = await ctx.env.MEDIA.get(mediaKey(ctx));
  if (!obj) throw new HttpError(404, 'not found', 'not_found');
  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType || 'image/jpeg',
      'cache-control': 'private, max-age=31536000, immutable',
    },
  });
});
