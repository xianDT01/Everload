import { Injectable } from '@angular/core';
import { BehaviorSubject, catchError, concatMap, finalize, from, of, Subscription, switchMap, tap } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { AutoPlaylistDto, MusicMetadataDto, MusicService } from '../../services/music.service';
import { NasService } from '../../services/nas.service';

export interface Album { key: string; name: string; artist: string; songs: MusicMetadataDto[]; }
export interface Artist { key: string; name: string; songs: MusicMetadataDto[]; }

const same = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
export const compareText = (a: string, b: string): number => same.compare(a, b);
export const songKey = (path: string, pathId?: number | null): string => `${pathId ?? 0}|${path}`;
export const songTitle = (song?: MusicMetadataDto | null): string => song ? song.title || song.name.replace(/\.[^.]+$/, '') : '';
export const autoKey = (auto: AutoPlaylistDto): string => `${auto.id}:${auto.detail ?? ''}`;
export const fold = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** The server writes 26/12/2026 19:34: the year goes first to compare. */
const moment = (text = ''): string => text.replace(/^(\d+)\/(\d+)\/(\d+)/, '$3/$2/$1');

/** A song as playlists, favourites and history keep it. */
export function storedSong(item: any): MusicMetadataDto {
  const path = item.trackPath || item.path;
  return { name: item.title || path.split(/[\\/]/).pop() || path, path, directory: false, size: 0, lastModified: item.playedAt || '', title: item.title || '',
    artist: item.artist || '', album: item.album || '', duration: item.durationSeconds || 0, format: '', bpm: 0, hasCover: false, source: item.source || 'nas',
    available: item.available, nasPathId: item.nasPathId == null ? undefined : Number(item.nasPathId) } as MusicMetadataDto;
}

/** Songs without an album stay out: they are not one album together. */
export function albumsOf(songs: MusicMetadataDto[]): Album[] {
  const found = new Map<string, Album>();
  for (const song of songs) {
    if (!song.album) continue;
    // One album may have guests in some songs: the folder keeps it together.
    const folder = song.path.replace(/[^\\/]*$/, ''), key = fold(song.album) + '|' + songKey(folder, song.nasPathId);
    const album = found.get(key);
    if (!album) found.set(key, { key, name: song.album, artist: song.artist || '', songs: [song] });
    else album.songs.push(song);
  }
  // Files are numbered, so the path keeps the order of the record.
  for (const album of found.values()) { album.songs.sort((a, b) => compareText(a.path, b.path)); album.artist = commonArtist(album.songs); }
  return [...found.values()].sort((a, b) => compareText(a.name, b.name));
}
function commonArtist(songs: MusicMetadataDto[]): string {
  const counts = new Map<string, number>();
  for (const { artist } of songs) if (artist) counts.set(artist, (counts.get(artist) || 0) + 1);
  const [best] = [...counts].sort((a, b) => b[1] - a[1]);
  return best && best[1] * 2 >= songs.length ? best[0] : '';
}

export function artistsOf(songs: MusicMetadataDto[]): Artist[] {
  const found = new Map<string, Artist>();
  for (const song of songs) {
    if (!song.artist) continue;
    const key = fold(song.artist), artist = found.get(key);
    if (artist) artist.songs.push(song); else found.set(key, { key, name: song.artist, songs: [song] });
  }
  return [...found.values()].sort((a, b) => compareText(a.name, b.name));
}

/** The music of this person, read once and shared by the players of the desktop. */
@Injectable({ providedIn: 'root' })
export class DesktopLibrary {
  songs: MusicMetadataDto[] = [];
  albums: Album[] = [];
  artists: Artist[] = [];
  recent: MusicMetadataDto[] = [];
  playlists: any[] = [];
  autos: AutoPlaylistDto[] = [];
  loading = false;
  failed = false;
  readonly changed = new BehaviorSubject(0);
  private byKey = new Map<string, MusicMetadataDto>();
  private owner = '';
  private readAt = 0;
  private reading?: Subscription;

  constructor(private readonly music: MusicService, private readonly nas: NasService, private readonly auth: AuthService) {}

  /** Reads the library again when it belongs to somebody else, is old or it is asked for. */
  load(again = false): void {
    const owner = this.auth.getCurrentUser()?.username || '';
    if (owner !== this.owner) { this.owner = owner; again = true; this.put([]); this.recent = []; this.playlists = []; this.autos = []; }
    if (this.loading && !again || !again && Date.now() - this.readAt < 600_000) return;
    this.reading?.unsubscribe();
    this.loading = true; this.failed = false; this.tell();
    const songs: MusicMetadataDto[] = [], recent: MusicMetadataDto[] = [];
    const own = (pathId: number) => (song: MusicMetadataDto) => ({ ...song, nasPathId: song.nasPathId ?? pathId });
    this.reading = this.nas.getPaths().pipe(
      switchMap(paths => from(paths.filter(path => path.readable !== false)).pipe(concatMap(path => this.music.getFullLibraryOverview(path.id).pipe(
        tap(({ tracks }) => songs.push(...tracks.filter(track => !track.directory).map(own(path.id)))),
        switchMap(() => this.music.getRecentTracks(path.id, 60).pipe(tap(tracks => recent.push(...tracks.map(own(path.id)))), catchError(() => of([])))),
        // A folder that does not answer leaves the others in place.
        catchError(() => { this.failed = true; return of([]); })
      )))),
      finalize(() => { this.loading = false; this.tell(); })
    ).subscribe({
      complete: () => { this.readAt = this.failed ? 0 : Date.now(); recent.sort((a, b) => moment(b.lastModified).localeCompare(moment(a.lastModified))); this.recent = recent.slice(0, 80); this.put(songs); },
      error: () => { this.failed = true; }
    });
    this.reading.add(this.music.getAutoPlaylists().subscribe({ next: autos => { this.autos = (autos || []).filter(auto => auto.tracks?.length); this.tell(); }, error: () => {} }));
    this.loadPlaylists();
  }

  loadPlaylists(): void {
    this.music.getPlaylists().subscribe({ next: playlists => { this.playlists = playlists || []; this.tell(); }, error: () => {} });
  }

  /** The complete song of the library when it is there, or what the list remembers. */
  resolve(items: any[] | null | undefined): MusicMetadataDto[] {
    return (items || []).filter(item => item.trackPath || item.path).map(item => {
      const song = this.byKey.get(songKey(item.trackPath || item.path, item.nasPathId));
      return song ? { ...song, available: item.available } : storedSong(item);
    });
  }

  private put(songs: MusicMetadataDto[]): void {
    this.songs = songs; this.albums = albumsOf(songs); this.artists = artistsOf(songs);
    this.byKey = new Map(songs.map(song => [songKey(song.path, song.nasPathId), song]));
  }
  private tell(): void { this.changed.next(this.changed.value + 1); }
}
