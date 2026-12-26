export interface Pixel { x: number; y: number; }

/** Every pixel between two points, both included. */
export function linePoints(from: Pixel, to: Pixel): Pixel[] {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)), points: Pixel[] = [];
  for (let i = 0; i <= steps; i++) points.push({x: Math.round(from.x + (to.x - from.x) * i / (steps || 1)), y: Math.round(from.y + (to.y - from.y) * i / (steps || 1))});
  return points;
}

/** The outline of the ellipse inscribed between two corners. */
export function ellipsePoints(from: Pixel, to: Pixel): Pixel[] {
  const rx = Math.abs(to.x - from.x) / 2, ry = Math.abs(to.y - from.y) / 2, cx = (from.x + to.x) / 2, cy = (from.y + to.y) / 2;
  const steps = Math.max(8, Math.ceil((rx + ry) * 5)), points: Pixel[] = [];
  for (let i = 0; i < steps; i++) {
    const turn = i / steps * Math.PI * 2;
    points.push({x: Math.round(cx + Math.cos(turn) * rx), y: Math.round(cy + Math.sin(turn) * ry)});
  }
  return points;
}

/** Paints the area of one colour that touches the point. */
export function floodFill({data, width, height}: {data: Uint8ClampedArray; width: number; height: number}, {x, y}: Pixel, color: string): void {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
  const rgb = Number.parseInt(color.slice(1), 16);
  const ink = new Uint32Array(new Uint8Array([rgb >> 16, rgb >> 8 & 255, rgb & 255, 255]).buffer)[0];
  const old = pixels[y * width + x];
  if (old === ink) return;
  const pending = [y * width + x];
  while (pending.length) {
    let at = pending.pop()!;
    if (pixels[at] !== old) continue;
    const row = Math.floor(at / width) * width;
    while (at > row && pixels[at - 1] === old) at--;
    for (let above = false, below = false; at < row + width && pixels[at] === old; at++) {
      pixels[at] = ink;
      const up = row > 0 && pixels[at - width] === old, down = row + width < pixels.length && pixels[at + width] === old;
      if (up && !above) pending.push(at - width);
      if (down && !below) pending.push(at + width);
      above = up; below = down;
    }
  }
}
