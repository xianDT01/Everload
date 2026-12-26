import { MusicMetadataDto } from '../../services/music.service';

export type Side = 'A' | 'B';
export const other = (side: Side): Side => side === 'A' ? 'B' : 'A';

export interface BpmSong { track: MusicMetadataDto; pathId: number; }
export interface BpmList { songs: BpmSong[]; /** Last song sent to the player, -1 for none. */ index: number; }

/** Equal power, so the middle of the crossfader does not sound quieter. */
export function crossGain(side: Side, cross: number): number {
  const way = (Math.max(-1, Math.min(1, cross)) + 1) / 2;
  return Math.max(0, Math.cos((side === 'A' ? way : 1 - way) * Math.PI / 2));
}

/** Pitch that makes a song beat like the other one, also at half or double time. Null when it does not reach. */
export function matchPitch(bpm: number, wanted: number, range: number): number | null {
  if (!(bpm > 0) || !(wanted > 0)) return null;
  const pitch = [1, 2, 0.5].map(times => wanted * times / bpm - 1).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  return Math.abs(pitch) <= range + 1e-9 ? pitch : null;
}

/** mm:ss.d of the display. */
export function clock(seconds: number): string {
  const tenths = Math.floor(Math.max(0, Number.isFinite(seconds) ? seconds : 0) * 10);
  return `${String(Math.floor(tenths / 600)).padStart(2, '0')}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`;
}

/** List and position of the song that follows on a player: its own list first, then the other one. */
export function following(lists: Record<Side, BpmList>, side: Side): { list: Side; index: number } | null {
  for (const list of [side, other(side)]) if (lists[list].index + 1 < lists[list].songs.length) return { list, index: lists[list].index + 1 };
  return null;
}

/** Moves or inserts songs keeping the mark on the song that is loaded. */
export function insertSongs(list: BpmList, songs: BpmSong[], at = list.songs.length): BpmList {
  const place = Math.max(0, Math.min(list.songs.length, at));
  return { songs: [...list.songs.slice(0, place), ...songs, ...list.songs.slice(place)], index: list.index >= place ? list.index + songs.length : list.index };
}
export function removeSong(list: BpmList, at: number): BpmList {
  return { songs: list.songs.filter((_, i) => i !== at), index: at <= list.index ? list.index - 1 : list.index };
}
export function moveSong(list: BpmList, from: number, to: number): BpmList {
  if (from === to || !list.songs[from]) return list;
  const loaded = list.songs[list.index];
  const songs = [...list.songs];
  const [song] = songs.splice(from, 1);
  songs.splice(from < to ? to - 1 : to, 0, song);
  return { songs, index: loaded ? songs.indexOf(loaded) : list.index };
}

export interface BpmMemory { lists: Record<Side, BpmSong[]>; fade: number; auto: boolean; range: number; mixer: boolean; }
/** Reads what was saved, dropping whatever is damaged. */
export function readMemory(raw: string | null): BpmMemory {
  let saved: any = null;
  try { saved = JSON.parse(raw || 'null'); } catch { /* Damaged: starts empty. */ }
  const songs = (value: unknown): BpmSong[] => Array.isArray(value)
    ? value.filter(item => typeof item?.track?.path === 'string' && Number.isFinite(item.pathId)).slice(0, 500) : [];
  return {
    lists: { A: songs(saved?.lists?.A), B: songs(saved?.lists?.B) },
    fade: saved?.fade >= 1 && saved.fade <= 20 ? saved.fade : 6,
    auto: saved?.auto === true, range: [0.08, 0.16].includes(saved?.range) ? saved.range : 0.08,
    mixer: saved?.mixer !== false
  };
}

/** Another order for what has not sounded yet; what already did stays where it was. */
export function shuffleSongs({ songs, index }: BpmList, random = Math.random): BpmList {
  const rest = songs.slice(index + 1);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return { songs: [...songs.slice(0, index + 1), ...rest], index };
}

/** The five filters of each player. */
export const EQ_BANDS = [[60, '60'], [250, '250'], [1000, '1K'], [4000, '4K'], [16000, '16K']] as const;

/** Line of the equaliser in a 100 × 40 drawing, from 20 Hz to 20 kHz and ±18 dB. */
export function eqCurve(gains: readonly number[]): string {
  return Array.from({ length: 51 }, (_, i) => {
    const octave = Math.log2(20) + i / 50 * Math.log2(1000);
    const gain = gains.reduce((sum, value, band) => {
      const away = octave - Math.log2(EQ_BANDS[band][0]);
      const shelf = (band === 0 && away < 0) || (band === gains.length - 1 && away > 0);
      return sum + value * (shelf ? 1 : Math.exp(-(away * away) / 1.6));
    }, 0);
    return `${i ? 'L' : 'M'}${i * 2} ${(20 - Math.max(-18, Math.min(18, gain)) / 18 * 19).toFixed(1)}`;
  }).join('');
}
