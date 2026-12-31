const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const read = new Map<string, number[]>();

/** The notes with the same weight whatever the volume is. */
function shape(notes: string): number[] {
  let shaped = read.get(notes);
  if (!shaped) {
    const values = Array.from(notes, Number);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const size = Math.hypot(...values.map(value => value - mean)) || 1;
    shaped = values.map(value => (value - mean) / size);
    if (read.size > 20_000) read.clear();
    read.set(notes, shaped);
  }
  return shaped;
}

/** From -1, two parts that clash, to 1, the same notes; 0 when it is not known. */
export function harmony(a: string | null | undefined, b: string | null | undefined): number {
  if (a?.length !== 12 || b?.length !== 12) return 0;
  const other = shape(b);
  return shape(a).reduce((sum, value, note) => sum + value * other[note], 0);
}

/** The same for the keys of two songs, by how many notes of their scales they do not share. */
export function keyFit(a: number | null | undefined, b: number | null | undefined): number {
  if (a == null || b == null || a < 0 || b < 0) return 0;
  // Each minor key has the notes of the major one three steps above.
  const place = (key: number) => (key < 12 ? key : key - 9) * 7 % 12;
  const steps = Math.abs(place(a) - place(b));
  return [1, 0.5, -0.1, -0.2, -0.3, -0.6, -0.8][Math.min(steps, 12 - steps)];
}

/** "Am", "F♯"; nothing when the song has no clear key. */
export function keyName(key: number | null | undefined): string {
  if (key == null || key < 0) return '';
  return NAMES[key % 12] + (key < 12 ? '' : 'm');
}
