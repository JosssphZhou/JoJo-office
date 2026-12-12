#!/usr/bin/env python3
"""Writes a pixel font's letters as a table of squares for the level-up cards (src/client/cards/pixel-type.ts).

A pixel font's outlines are all straight lines on a grid: every square of the grid is either inside a letter or
outside it. This reads which, at the middle of each square, for every printable ASCII letter and the extra ones
the cards draw (the tier's star, the arrow between the levels), and writes them out as rows of # and . that the
card paints square by square. The table is the font's own letters, so it stays under the font's license: the
license text goes beside it.

    python3 scripts/card-glyphs.py <font file> <font units per square> <TS name> <out.ts>

Needs fontTools (pip install fonttools). The cards' two fonts: Departure Mono 1.500 (https://departuremono.com,
50 units a square) and Jersey 10 1.001 (https://github.com/scfried/soft-type-jersey, 75 units a square):

    python3 scripts/card-glyphs.py DepartureMono-Regular.otf 50 DEPARTURE_MONO src/client/cards/fonts/departure-mono.ts
    python3 scripts/card-glyphs.py Jersey10-Regular.ttf 75 JERSEY_10 src/client/cards/fonts/jersey-10.ts
"""
import json
import sys

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

# Printable ASCII, which every font must have; then the tier's star and the arrow between the old level and the
# new, when the font has them.
ASCII = ''.join(chr(c) for c in range(0x20, 0x7F))
EXTRAS = '★►'


def outlines(glyphs, name):
    """The glyph's closed outlines as lists of points; a curve means it is not a pixel font."""
    pen = DecomposingRecordingPen(glyphs)
    glyphs[name].draw(pen)
    out, cur = [], []
    for op, args in pen.value:
        if op == 'moveTo':
            cur = [args[0]]
        elif op == 'lineTo':
            cur.append(args[0])
        elif op in ('closePath', 'endPath'):
            if cur:
                out.append(cur)
            cur = []
        else:
            raise SystemExit(f'{name}: {op} is a curve, so this is not a pixel font')
    return out


def inside(outlines, x, y):
    """Whether (x, y) is inside, by the nonzero winding rule fonts fill by."""
    winding = 0
    for points in outlines:
        for (x0, y0), (x1, y1) in zip(points, points[1:] + points[:1]):
            side = (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)
            if y0 <= y < y1 and side > 0:
                winding += 1
            elif y1 <= y < y0 and side < 0:
                winding -= 1
    return winding != 0


def letter(font, char, unit):
    """[advance, left, top, rows]: squares the pen moves on, where the squares start right of the pen and above
    the baseline, and the rows from the top, | between them."""
    name = font.getBestCmap().get(ord(char))
    if name is None:
        raise SystemExit(f'{char!r} is not in the font')
    advance = font['hmtx'][name][0] / unit
    if advance != int(advance):
        raise SystemExit(f'{char!r} moves the pen {advance} squares, not a whole number')
    shapes = outlines(font.getGlyphSet(), name)
    if not shapes:
        return [int(advance), 0, 0, '']
    xs = [x for s in shapes for x, _ in s]
    ys = [y for s in shapes for _, y in s]
    left, right = int(min(xs) // unit), int(-(-max(xs) // unit))
    bottom, top = int(min(ys) // unit), int(-(-max(ys) // unit))
    rows = [
        ''.join('#' if inside(shapes, (i + 0.5) * unit, (j + 0.5) * unit) else '.' for i in range(left, right))
        for j in range(top - 1, bottom - 1, -1)
    ]
    return [int(advance), left, top, '|'.join(rows)]


def main():
    path, unit, const, out = sys.argv[1], float(sys.argv[2]), sys.argv[3], sys.argv[4]
    font = TTFont(path)
    names = font['name']
    family = names.getDebugName(1)
    version = names.getDebugName(5)
    copyright_ = names.getDebugName(0)
    cap = round(font['OS/2'].sCapHeight / unit)
    lines = [
        f'// {family} ({version}), {copyright_}',
        '// Its letters as squares, written by scripts/card-glyphs.py from the font itself. This file is under the SIL',
        '// Open Font License 1.1 like the font (the license text is beside it), not under the repository\'s license.',
        "import type { PixelFont } from '../pixel-type';",
        '',
        f'export const {const}: PixelFont = {{',
        f'  cap: {cap},',
        '  glyphs: {',
    ]
    cmap = font.getBestCmap()
    for char in ASCII + ''.join(c for c in EXTRAS if ord(c) in cmap):
        advance, left, top, rows = letter(font, char, unit)
        lines.append(f'    {json.dumps(char, ensure_ascii=False)}: [{advance}, {left}, {top}, {json.dumps(rows)}],')
    lines += ['  },', '};', '']
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(lines))


if __name__ == '__main__':
    main()
