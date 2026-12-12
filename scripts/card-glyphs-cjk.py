#!/usr/bin/env python3
"""Writes a bitmap font's common Chinese characters as a table of squares for the level-up cards' Chinese page
(src/client/cards/pixel-type.ts), beside the tables card-glyphs.py writes for their Latin letters.

A BDF font is its letters' squares already. This reads the ones GB2312 has, the 6,763 common Chinese characters
and the punctuation and full-width letters Chinese text is written with, and writes them out. Most Chinese
characters fill the same 9 × 9 cell on the same 10-square advance, so those go into one string, each character
followed by its 81 squares as 14 letters of base64; anything else (punctuation narrower or set lower) goes in as
[advance, left, top, rows] the way the Latin tables have it. The table is the font's own letters, so it stays
under the font's licenses: the license texts go beside it, and it is not called by the font's name, which the
license keeps for the font itself.

    python3 scripts/card-glyphs-cjk.py <font.bdf> <TS name> <out.ts>

The cards' Chinese font: Fusion Pixel Font 10px proportional zh_hans 2026.09.25
(https://github.com/TakWolf/fusion-pixel-font, the release's bdf zip):

    python3 scripts/card-glyphs-cjk.py fusion-pixel-10px-proportional-zh_hans.bdf CJK_PIXEL_10 src/client/cards/fonts/cjk-pixel-10.ts
"""
import json
import sys

# The cell most Chinese characters fill: its size, where it starts right of the pen and above the baseline, and
# how far the pen moves.
CELL = 9
LEFT = 0
TOP = 8
ADVANCE = 10
# GB2312's rows: its punctuation and symbols, its full-width letters, and its Chinese characters.
ROWS = [0xA1, 0xA3, *range(0xB0, 0xF8)]
# Six squares to a letter, the first square the highest bit; the last letter's lowest three bits are left empty.
BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
LETTERS = -(-CELL * CELL // 6)


def gb2312():
    out = []
    for hi in ROWS:
        for lo in range(0xA1, 0xFF):
            try:
                out.append(bytes([hi, lo]).decode('gb2312'))
            except UnicodeDecodeError:
                pass
    return out


def read_bdf(path):
    """{char: (advance, width, height, x, y, rows)} and the font's properties, rows as strings of # and ."""
    glyphs, props = {}, {}
    with open(path, encoding='utf-8') as fh:
        lines = iter(fh.read().splitlines())
    cur = None
    for line in lines:
        parts = line.split()
        if not parts:
            continue
        key = parts[0]
        if cur is None and key in ('FAMILY_NAME', 'FONT_VERSION', 'COPYRIGHT', 'CAP_HEIGHT'):
            props[key] = line.split(None, 1)[1].strip().strip('"')
        if key == 'STARTCHAR':
            cur = {}
        elif cur is None:
            continue
        elif key == 'ENCODING':
            cur['code'] = int(parts[1])
        elif key == 'DWIDTH':
            cur['advance'] = int(parts[1])
        elif key == 'BBX':
            cur['bbx'] = tuple(int(p) for p in parts[1:5])
        elif key == 'BITMAP':
            w, h, _, _ = cur['bbx']
            rows = []
            for _ in range(h):
                hexrow = next(lines).strip()
                bits = bin(int(hexrow, 16))[2:].zfill(len(hexrow) * 4)[:w]
                rows.append(bits.replace('1', '#').replace('0', '.'))
            cur['rows'] = rows
        elif key == 'ENDCHAR':
            if cur.get('code', -1) >= 0:
                glyphs[chr(cur['code'])] = (cur['advance'], *cur['bbx'], cur['rows'])
            cur = None
    return glyphs, props


def trimmed(advance, w, h, x, y, rows):
    """[advance, left, top, rows] with the rows cut down to the ink."""
    cols = [i for i in range(w) if any(r[i] == '#' for r in rows)]
    lines = [j for j in range(h) if '#' in rows[j]]
    if not cols:
        return [advance, 0, 0, '']
    a, b, c, d = cols[0], cols[-1] + 1, lines[0], lines[-1] + 1
    return [advance, x + a, y + h - c, '|'.join(r[a:b] for r in rows[c:d])]


def in_cell(advance, w, h, x, y, rows):
    """The glyph's squares in the common cell, row by row from the top left, or None when it is not in it."""
    if advance != ADVANCE or x < LEFT or y + h > TOP or x + w > LEFT + CELL or y < TOP - CELL:
        return None
    cell = [['.'] * CELL for _ in range(CELL)]
    for j, row in enumerate(rows):
        for i, square in enumerate(row):
            cell[TOP - (y + h) + j][x - LEFT + i] = square
    return ''.join(''.join(r) for r in cell)


def main():
    path, const, out = sys.argv[1], sys.argv[2], sys.argv[3]
    glyphs, props = read_bdf(path)
    cells, others, missing = [], {}, []
    for char in gb2312():
        g = glyphs.get(char)
        if g is None:
            missing.append(char)
            continue
        squares = in_cell(*g)
        if squares is None:
            others[char] = trimmed(*g)
            continue
        bits = squares.replace('#', '1').replace('.', '0').ljust(LETTERS * 6, '0')
        cells.append(char + ''.join(BASE64[int(bits[k:k + 6], 2)] for k in range(0, len(bits), 6)))
    lines = [
        f"// {props.get('FAMILY_NAME', '')} ({props.get('FONT_VERSION', '')}), {props.get('COPYRIGHT', '')}",
        '// Its common Chinese characters as squares, written by scripts/card-glyphs-cjk.py from the font itself. This file',
        '// is under the SIL Open Font License 1.1 and the notices of the fonts it is made from, like the font (the texts',
        "// are beside it), not under the repository's license, and the license keeps the font's name for the font.",
        "import type { PixelFont } from '../pixel-type';",
        '',
        f'export const {const}: PixelFont = {{',
        f"  cap: {props.get('CAP_HEIGHT', 7)},",
        '  glyphs: {',
    ]
    for char, g in others.items():
        lines.append(f'    {json.dumps(char, ensure_ascii=False)}: [{g[0]}, {g[1]}, {g[2]}, {json.dumps(g[3])}],')
    assert all(len(c) == 1 + LETTERS and ord(c[0]) < 0x10000 for c in cells)
    lines += [
        '  },',
        f'  cells: {{ size: {CELL}, left: {LEFT}, top: {TOP}, advance: {ADVANCE}, letters: {json.dumps("".join(cells), ensure_ascii=False)} }},',
        '};',
        '',
    ]
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(lines))
    print(f'{len(cells)} in the cell, {len(others)} others, {len(missing)} of GB2312 not in the font: {"".join(missing[:40])}')


if __name__ == '__main__':
    main()
