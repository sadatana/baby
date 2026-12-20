#!/usr/bin/env python3
"""こども家庭庁「令和5年乳幼児身体発育調査 調査結果の概要」の表1〜3（体重・身長・頭囲の
3, 10, 25, 50, 75, 90, 97 パーセンタイル値）から public/js/jp-percentiles.js を生成する。

元データ（PDF）: https://www.cfa.go.jp/policies/boshihoken/r5-nyuuyoujityousa の「調査結果の概要」

  curl -sSL -o /tmp/r5.pdf https://www.cfa.go.jp/assets/contents/node/basic_page/field_ref_resources/b32105e4-fa26-42eb-97d0-2e5cbaef703a/25a6391e/20241225_policies_boshihoken_r5-nyuuyoujityousa_10.pdf
  pdftotext -layout /tmp/r5.pdf /tmp/r5.txt
  python3 scripts/gen-jp-percentiles.py /tmp/r5.txt

年齢の扱い:
- 「出生時」は 0ヶ月、「1日」「30日」などの日齢は 日数 ÷ 30.4375 ヶ月
- 「1～2月未満」「1年0～6月未満」などの区間は、区間の中央の月齢（1.5ヶ月、15ヶ月）の値とする
  （母子健康手帳の発育曲線も各区間の中央にこの値を置いて描かれている）
"""
import json
import os
import re
import sys

DAYS_PER_MONTH = 30.4375
TABLES = [(key, f"表{n} 一般調査及び病院調査による身体発育値") for key, n in (("weight", "１"), ("length", "２"), ("head", "３"))]
ROW = re.compile(r"^\s*(\S.*?)\s+((?:\d+\.\d+\s+){13}\d+\.\d+)\s*$")
ZEN = str.maketrans("０１２３４５６７８９", "0123456789")


def age_in_months(label, year):
    s = label.translate(ZEN).replace(" ", "")
    if s == "出生時":
        return 0.0, year
    m = re.fullmatch(r"(\d+)日", s)
    if m:
        return round(int(m.group(1)) / DAYS_PER_MONTH, 4), year
    m = re.fullmatch(r"(?:(\d+)年)?(\d+)～(\d+)月未満", s)
    if not m:
        raise SystemExit(f"unknown age label: {label!r}")
    if m.group(1) is not None:
        year = int(m.group(1))
    lo, hi = int(m.group(2)), int(m.group(3))
    return year * 12 + (lo + hi) / 2, year


def parse(text):
    out = {}
    starts = [(key, text.index(mark)) for key, mark in TABLES]
    for i, (key, pos) in enumerate(starts):
        if i + 1 < len(starts):
            end = starts[i + 1][1]
        else:  # 表3 の後ろは「（２）身体発育曲線」の節
            end = text.find("（２）", pos)
            end = end if end >= 0 else len(text)
        male, female, year = [], [], 0
        for line in text[pos:end].splitlines():
            m = ROW.match(line)
            if not m:
                continue
            month, year = age_in_months(m.group(1), year)
            vals = [float(v) for v in m.group(2).split()]
            male.append({"month": month, "p": vals[:7]})
            female.append({"month": month, "p": vals[7:]})
        out[key] = {"male": male, "female": female}
    return out


def main(path):
    data = parse(open(path, encoding="utf-8").read())
    for key, by_sex in data.items():
        for sex, rows in by_sex.items():
            months = [r["month"] for r in rows]
            assert months == sorted(months) and len(set(months)) == len(months), (key, sex)
            for r in rows:
                assert all(a < b for a, b in zip(r["p"], r["p"][1:])), (key, sex, r)
            print(f"{key} {sex}: {len(rows)} rows, {months[0]}〜{months[-1]}ヶ月", file=sys.stderr)
    dest = os.path.join(os.path.dirname(__file__), "..", "public", "js", "jp-percentiles.js")
    with open(dest, "w", encoding="utf-8") as f:
        f.write("// 自動生成ファイル（scripts/gen-jp-percentiles.py）。手で編集しないでください。\n")
        f.write("// 出典: こども家庭庁「令和5年乳幼児身体発育調査」調査結果の概要 表1〜3（令和7年度からの母子健康手帳の発育曲線の元データ）\n")
        f.write("// 3, 10, 25, 50, 75, 90, 97 パーセンタイル値。weight: kg / length: cm / head: cm\n")
        f.write("// month は月齢（日齢は日数÷30.4375、「1～2月未満」などの区間は中央の月齢）\n")
        f.write("export const JP_PERCENTILES = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")


if __name__ == "__main__":
    main(sys.argv[1])
