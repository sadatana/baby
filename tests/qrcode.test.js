import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { qrMatrix, qrSvg } from '../public/js/qrcode.js';

const bitsOf = (m) => m.map((row) => row.map((b) => (b ? 1 : 0)).join('')).join('');

test('qrMatrix matches a reference encoder bit for bit', () => {
  // 期待値は Python の qrcode ライブラリ（version=3, M, mask 2）で作った行列の SHA-256
  const { version, size, modules } = qrMatrix('https://example.com/#invite=abc', { ecc: 'M', mask: 2 });
  assert.equal(version, 3);
  assert.equal(size, 29);
  assert.equal(createHash('sha256').update(bitsOf(modules)).digest('hex'),
    '4921d0b1f0982b9df72719266f2548d654b4ed248810c75913365837abb703ca');
});

test('qrMatrix picks the smallest version that fits and draws finder patterns', () => {
  const url = `https://maternity-app.sadatana.workers.dev/#invite=${'A'.repeat(43)}`;
  const { version, size, modules, mask } = qrMatrix(url);
  assert.equal(version, 6); // 101 バイト（M の型番 5 は 84 バイトまで）
  assert.equal(size, 41);
  assert.ok(mask >= 0 && mask < 8);
  for (const [x0, y0] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
    assert.equal(modules[y0][x0], true);
    assert.equal(modules[y0 + 1][x0 + 1], false);
    assert.equal(modules[y0 + 3][x0 + 3], true);
  }
  assert.equal(modules[size - 8][8], true); // 常に黒のモジュール
});

test('qrMatrix handles UTF-8 text and rejects text that is too long', () => {
  assert.equal(qrMatrix('すくすくノート').version, 2); // 21 バイト（M の型番 1 は 14 バイトまで）
  assert.throws(() => qrMatrix('x'.repeat(3000), { ecc: 'H' }), /too long/);
});

test('qrSvg renders a white quiet zone and escapes the label', () => {
  const svg = qrSvg('hello', { label: '<招待>' });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 29 29"/);
  assert.match(svg, /aria-label="&lt;招待&gt;"/);
  assert.match(svg, /<rect width="29" height="29" fill="#fff"\/>/);
});
