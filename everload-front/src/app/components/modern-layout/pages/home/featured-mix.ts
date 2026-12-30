import { MusicMetadataDto } from '../../../../services/music.service';

export interface FeaturedSong { track: MusicMetadataDto; pathId: number; }

const LS_SEEN = 'modern_home_featured_seen';
const SEEN = 80;
const SIZE = 20;
const PER_ARTIST = 2;

const plain = (value?: string) => (value || '').trim().toLowerCase();

export const featuredKey = ({ track }: FeaturedSong) => `${plain(track.artist)}|${plain(track.album || track.title)}`;

/** Albums of the banner, oldest first. */
export function seenFeatured(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(LS_SEEN) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch { return []; }
}

export function rememberFeatured(song: FeaturedSong): void {
  const key = featuredKey(song);
  try { localStorage.setItem(LS_SEEN, JSON.stringify([...seenFeatured().filter(k => k !== key), key].slice(-SEEN))); } catch { /* storage is full or blocked */ }
}

/**
 * Songs for the banner, taking turns between the sources: each time different ones,
 * leaving for the end the albums shown lately and without insisting on one artist.
 */
export function featuredMix(sources: FeaturedSong[][], seen: string[] = seenFeatured()): FeaturedSong[] {
  const lastSeen = new Map(seen.map((key, i) => [key, i]));
  const queues = sources.map(songs => songs
    .filter(song => song.pathId >= 0 && song.track.path && plain(song.track.album || song.track.title))
    .map(song => ({ song, key: featuredKey(song), luck: Math.random() }))
    .sort((a, b) => (lastSeen.get(a.key) ?? -1) - (lastSeen.get(b.key) ?? -1) || a.luck - b.luck));
  const albums = new Set<string>();
  const artists = new Map<string, number>();
  const mix: FeaturedSong[] = [];
  const next = queues.map(() => 0);
  for (let turn = 0, idle = 0; mix.length < SIZE && idle < queues.length; turn = (turn + 1) % queues.length) {
    idle++;
    while (next[turn] < queues[turn].length) {
      const { song, key } = queues[turn][next[turn]++];
      const artist = plain(song.track.artist);
      if (albums.has(key) || (artist && (artists.get(artist) ?? 0) >= PER_ARTIST)) continue;
      albums.add(key);
      artists.set(artist, (artists.get(artist) ?? 0) + 1);
      mix.push(song);
      idle = 0;
      break;
    }
  }
  return mix;
}
