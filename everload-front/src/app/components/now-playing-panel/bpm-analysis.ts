/** Rate the songs are decoded at: enough for drums and light on memory. */
export const ANALYSIS_RATE = 11025;
const HOP = 64;
const FPS = ANALYSIS_RATE / HOP;
const SLOWEST = 65;
const FASTEST = 190;

export interface SongAnalysis { bpm: number; peaks: number[]; }

/** Loudest point of each slice of the song, from 0 to 1. */
export function wavePeaks(samples: Float32Array, slices: number): number[] {
  const size = samples.length / slices;
  const peaks: number[] = [];
  let top = 0;
  for (let i = 0; i < slices; i++) {
    let peak = 0;
    for (let j = Math.floor(i * size), end = Math.min(samples.length, Math.floor((i + 1) * size)); j < end; j++) peak = Math.max(peak, Math.abs(samples[j]));
    peaks.push(peak);
    top = Math.max(top, peak);
  }
  return top > 0 ? peaks.map(peak => Math.round(peak / top * 100) / 100) : peaks;
}

/** How much the sound grows at each instant: drums and attacks stand out. */
function attacks(samples: Float32Array): Float32Array {
  const frames = Math.floor(samples.length / HOP);
  const growth = new Float32Array(frames);
  let low = 0;
  let before = 0;
  let beforeLow = 0;
  for (let i = 0; i < frames; i++) {
    let energy = 0;
    let bass = 0;
    for (let j = i * HOP; j < (i + 1) * HOP; j++) {
      low += (samples[j] - low) * 0.08;
      energy += samples[j] * samples[j];
      bass += low * low;
    }
    energy = Math.log(1 + 1000 * energy / HOP);
    bass = Math.log(1 + 1000 * bass / HOP);
    if (i) growth[i] = Math.max(0, energy - before) + 1.5 * Math.max(0, bass - beforeLow);
    before = energy;
    beforeLow = bass;
  }
  const mean = growth.reduce((sum, value) => sum + value, 0) / (frames || 1);
  return growth.map(value => value - mean);
}

/** Likeness of the song with itself some frames later. */
function likeness(growth: Float32Array, lag: number): number {
  const whole = Math.floor(lag);
  const part = lag - whole;
  const end = growth.length - whole - 1;
  if (end <= 0) return 0;
  let sum = 0;
  for (let i = 0; i < end; i++) sum += growth[i] * (growth[i + whole] * (1 - part) + growth[i + whole + 1] * part);
  return sum / end;
}

/** Beats per minute of a song, or 0 when it has no clear pulse. */
export function detectBpm(samples: Float32Array): number {
  // A minute and a half from the middle skips intros and is enough to tell.
  const wanted = Math.min(samples.length, 90 * ANALYSIS_RATE);
  const from = Math.floor((samples.length - wanted) / 2);
  const growth = attacks(samples.subarray(from, from + wanted));
  const own = likeness(growth, 0);
  if (growth.length < 6 * FPS || own < 1e-6) return 0;

  const table = Float32Array.from({ length: Math.ceil(4 * 60 * FPS / SLOWEST) + 2 }, (_, lag) => likeness(growth, lag));
  const at = (lag: number) => { const whole = Math.floor(lag); return table[whole] + (table[whole + 1] - table[whole]) * (lag - whole); };
  let best = 0;
  let bestScore = 0;
  for (let bpm = SLOWEST; bpm <= FASTEST; bpm += 0.5) {
    const beat = 60 * FPS / bpm;
    const octaves = Math.log2(bpm / 120);
    const score = (at(beat) + at(beat * 2) + 0.5 * at(beat * 3) + at(beat * 4)) / 3.5 * Math.exp(-0.9 * octaves * octaves);
    if (score > bestScore) { bestScore = score; best = bpm; }
  }
  if (bestScore < own * 0.04) return 0;

  // Many beats later a small error grows, so there the tempo can be read with decimals.
  for (const [beats, reach, step] of [[8, 1.5, 0.1], [32, 0.4, 0.05]]) {
    let fine = best;
    let fineScore = -Infinity;
    for (let bpm = best - reach; bpm <= best + reach; bpm += step) {
      const score = likeness(growth, beats * 60 * FPS / bpm);
      if (score > fineScore) { fineScore = score; fine = bpm; }
    }
    if (fineScore > own * 0.03) best = fine;
  }
  return Math.round(best * 10) / 10;
}

/** Downloads a song once to draw it and count its beats. */
export async function analyseSong(url: string, signal: AbortSignal, slices = 400): Promise<SongAnalysis> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.arrayBuffer();
  const audio = await new OfflineAudioContext(1, 1, ANALYSIS_RATE).decodeAudioData(data);
  signal.throwIfAborted();
  const samples = new Float32Array(audio.getChannelData(0));
  if (audio.numberOfChannels > 1) audio.getChannelData(1).forEach((value, i) => { samples[i] = (samples[i] + value) / 2; });
  return { bpm: detectBpm(samples), peaks: wavePeaks(samples, slices) };
}
