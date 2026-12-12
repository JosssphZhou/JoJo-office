// An icon from the interface kit drawn onto a canvas, for the text and signs in the 3D scene. The page draws icons as
// SVG, but a texture is drawn once and at once, so this walks the same shapes (ui/kit/icons.ts) and strokes them itself.
// It imports icons.ts and not the kit's index, which would bring the window styles into the scene.
import { iconNodes, type IconName } from '../ui/kit/icons';

/** Draws `name` in a `size` square whose top left is (x, y), stroked in `color` (shapes the icon marks as filled are filled). */
export function drawIcon(g: CanvasRenderingContext2D, name: IconName, x: number, y: number, size: number, color: string, strokeWidth?: number): void {
  // A canvas stand-in that draws nothing (the tests' runner has no browser) has no Path2D either.
  if (typeof Path2D === 'undefined') return;
  const { nodes, width } = iconNodes(name);
  const k = size / 24;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.lineWidth = strokeWidth ?? width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = color;
  g.fillStyle = color;
  for (const [tag, a] of nodes) {
    const n = (key: string) => Number(a[key] ?? 0);
    const filled = a.fill === 'currentColor';
    const stroked = a.stroke !== 'none';
    const path = new Path2D();
    switch (tag) {
      case 'path':
        path.addPath(new Path2D(a.d));
        break;
      case 'circle':
        path.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2);
        break;
      case 'ellipse':
        path.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, Math.PI * 2);
        break;
      case 'rect':
        path.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx') || n('ry'));
        break;
      case 'line':
        path.moveTo(n('x1'), n('y1'));
        path.lineTo(n('x2'), n('y2'));
        break;
      case 'polyline':
      case 'polygon': {
        const pts = (a.points ?? '').trim().split(/[\s,]+/).map(Number);
        for (let i = 0; i + 1 < pts.length; i += 2) (i ? path.lineTo(pts[i], pts[i + 1]) : path.moveTo(pts[i], pts[i + 1]));
        if (tag === 'polygon') path.closePath();
        break;
      }
    }
    if (filled) g.fill(path);
    if (stroked) g.stroke(path);
  }
  g.restore();
}
