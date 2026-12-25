export interface LrcLine { time: number; text: string; }

export function parseLrc(lrc: string): LrcLine[] {
  const lines: LrcLine[] = [];
  for (const raw of lrc.split('\n')) {
    const m = raw.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)/);
    if (!m) continue;
    const text = m[3].trim();
    if (text) lines.push({ time: +m[1] * 60 + +m[2], text });
  }
  return lines.sort((a, b) => a.time - b.time);
}

/** Index of the line being sung at `time`, or -1 before the first one. */
export function activeLyricAt(lines: LrcLine[], time: number): number {
  let index = -1;
  for (let i = 0; i < lines.length && lines[i].time <= time; i++) index = i;
  return index;
}
