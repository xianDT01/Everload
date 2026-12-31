import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, Subject, catchError, concat, concatMap, from, last, of, tap, toArray } from 'rxjs';
import type { ToastNotification } from '../../../services/notification.service';
import { FavoriteChange, MusicMetadataDto, MusicService, YTMUSIC_PATH_ID } from '../../../services/music.service';

const SHOWN_MS = 6000;
const UNDONE_MS = 2500;

export interface Notice {
  kind: 'playlist' | 'queue' | 'heart' | 'removed' | 'error' | 'done';
  /** Translation key. */
  title: string;
  params?: Record<string, unknown>;
  detail?: string;
  cover?: string;
  /** Playlist whose artwork goes with the song's. */
  list?: any;
  /** Playlist the notice can take to. */
  open?: number;
  undo?: (notice: Notice) => void;
  retry?: () => void;
  /** The notice is gone without having been undone. */
  done?: () => void;
  /** Notices of the same key that come one after another become one. */
  key?: string;
  entries?: Entry[];
}

interface Entry { id: unknown; name: string; data?: any; }

/** Icon over the cover of the song. */
export const NOTICE_BADGES: Record<Notice['kind'], string> = { playlist: 'playlist_add', queue: 'queue_music', heart: 'heart_broken', removed: 'remove', error: 'priority_high', done: 'undo' };
const TOAST_ICONS: Record<string, string> = { success: 'check', error: 'priority_high', warning: 'priority_high', info: 'notifications' };
export function toastIcon(toast: ToastNotification): string {
  if (toast.roomId) return 'headphones';
  return toast.chatGroupId ? 'chat_bubble' : TOAST_ICONS[toast.type] ?? 'notifications';
}

/** What is said after an action on a song, one notice at a time. Modern, the island, the corner and the Windows desktop each draw it their way. */
@Injectable({ providedIn: 'root' })
export class ModernNoticesService {
  readonly notice$ = new BehaviorSubject<Notice | null>(null);
  /** A playlist has other songs than before. */
  readonly playlistChanged$ = new Subject<number>();
  /** Whether the Windows desktop is open and shows the notices in its balloons. */
  onDesktop: () => boolean = () => false;
  private timer?: ReturnType<typeof setTimeout>;
  private duration = SHOWN_MS;

  constructor(private readonly music: MusicService) { music.favoriteChanges$.subscribe(change => this.favorite(change)); }

  show(notice: Notice, duration = SHOWN_MS): void {
    const previous = this.notice$.value;
    this.notice$.next(notice);
    this.duration = duration;
    this.release();
    previous?.done?.();
  }

  close(): void {
    const notice = this.take();
    notice?.done?.();
  }

  undo(): void {
    const notice = this.take();
    notice?.undo?.(notice);
  }
  retry(): void { this.take()?.retry?.(); }

  /** Stays while the pointer or the focus is on it, unless there is nothing left to do. */
  hold(): void { if (this.notice$.value?.kind !== 'done') clearTimeout(this.timer); }
  release(): void {
    clearTimeout(this.timer);
    if (this.notice$.value) this.timer = setTimeout(() => this.close(), this.duration);
  }

  // ── Playlists ─────────────────────────────────────────────────────────────

  addToPlaylist(list: any, track: MusicMetadataDto, pathId: number, canOpen = true): void {
    const about = { detail: this.song(track), cover: this.music.getPlaybackCoverUrl(track, pathId), list, params: { list: list.name } };
    this.music.addTrackToPlaylist(list.id, track, pathId).subscribe({
      next: saved => {
        const known = saved?.id != null && (list.tracks ?? []).some((t: any) => t.id === saved.id);
        if (known) { this.alreadyIn(list, track, pathId, canOpen); return; }
        list.tracks = [...(list.tracks ?? []), { trackPath: track.path, nasPathId: pathId, album: track.album, source: track.source, ...saved }];
        const entries = this.together(`add:${list.id}`, { id: saved?.id ?? track.path, name: track.title || track.name, data: saved?.id });
        const ids = entries.map(entry => entry.data).filter(id => id != null);
        this.grouped(`add:${list.id}`, entries, 'NOTICE.ADDED', { ...about, kind: 'playlist', open: canOpen ? list.id : undefined,
          undo: ids.length ? notice => this.takeBack(list, ids, notice) : undefined });
        this.playlistChanged$.next(list.id);
      },
      error: err => this.failed('NOTICE.ADD_FAILED', about, err, () => this.addToPlaylist(list, track, pathId, canOpen)),
    });
  }

  alreadyIn(list: any, track: MusicMetadataDto, pathId: number, canOpen = true): void {
    this.show({ kind: 'playlist', title: 'NOTICE.ALREADY', params: { list: list.name }, detail: this.song(track),
      cover: this.music.getPlaybackCoverUrl(track, pathId), list, open: canOpen ? list.id : undefined });
  }

  /** `order` holds the ids of the playlist's songs before this one went, so that it can go back to its place. */
  removeFromPlaylist(list: any, track: any, order: number[]): void {
    const about = { detail: this.song(track), cover: this.savedCover(track), params: { list: list.name } };
    this.music.removeTrackFromPlaylist(list.id, track.id).subscribe({
      next: () => {
        const key = `remove:${list.id}`;
        const entries = this.together(key, { id: track.id, name: track.title, data: { track, order } });
        this.grouped(key, entries, 'NOTICE.REMOVED', { ...about, kind: 'removed', undo: notice => this.putBack(list, entries, notice) });
      },
      error: err => {
        this.failed('NOTICE.REMOVE_FAILED', about, err, () => this.removeFromPlaylist(list, track, order));
        this.playlistChanged$.next(list.id);
      },
    });
  }

  /** For a queued song, which only knows the playlist it came from. */
  removeQueuedFromPlaylist(track: MusicMetadataDto): void {
    const { playlist, playlistTrackId } = track;
    if (!playlist || !playlistTrackId) return;
    const known = { id: playlistTrackId, trackPath: track.path, title: track.title || track.name, artist: track.artist, album: track.album,
      source: track.source, nasPathId: track.nasPathId, durationSeconds: track.duration };
    this.music.getPlaylist(playlist.id).pipe(catchError(() => of(null))).subscribe(list => {
      const tracks: any[] = list?.tracks ?? [];
      this.removeFromPlaylist(playlist, tracks.find(t => t.id === playlistTrackId) ?? known, tracks.map(t => t.id));
    });
  }

  private takeBack(list: any, ids: number[], about: Partial<Notice>): void {
    this.finish(concat(...ids.map(id => this.music.removeTrackFromPlaylist(list.id, id))), about, () => {
      list.tracks = (list.tracks ?? []).filter((t: any) => !ids.includes(t.id));
      this.playlistChanged$.next(list.id);
    }, () => this.takeBack(list, ids, about));
  }

  /** The songs come back as new ones: the old order is asked for with their new ids. */
  private putBack(list: any, entries: Entry[], about: Partial<Notice>): void {
    const renewed = new Map<number, number>();
    const order: number[] = entries[0].data.order;
    this.finish(from(entries).pipe(
      concatMap(({ data: { track } }) => this.music.addTrackToPlaylist(list.id,
        { ...track, path: track.trackPath, name: track.title, duration: track.durationSeconds }, track.nasPathId)
        .pipe(tap(saved => { if (saved?.id != null) renewed.set(track.id, saved.id); }))),
      toArray(),
      concatMap(() => order.length ? this.music.orderPlaylistTracks(list.id, order.map(id => renewed.get(id) ?? id)) : of(null)),
    ), about, () => this.playlistChanged$.next(list.id), () => this.putBack(list, entries, about));
  }

  // ── Queue ─────────────────────────────────────────────────────────────────

  enqueue(track: MusicMetadataDto, pathId: number, where: 'next' | 'last'): void {
    const item = this.music.enqueue(track, pathId, where);
    if (this.music.remote) return; // A room tells about its own queue.
    const key = `queue:${where}`;
    const entries = this.together(key, { id: item ?? track.path, name: track.title || track.name, data: item });
    const items = entries.map(entry => entry.data).filter(queued => !!queued);
    const about = { detail: this.song(track), cover: this.music.getPlaybackCoverUrl(track, pathId) };
    this.grouped(key, entries, where === 'next' ? 'NOTICE.NEXT' : 'NOTICE.QUEUED', { ...about, kind: 'queue', undo: !items.length ? undefined : notice => {
      for (const queued of items) {
        const index = this.music.queueSnapshot.tracks.indexOf(queued);
        if (index >= 0) this.music.removeFromQueue(index);
      }
      this.undone(notice);
    } });
  }

  // ── Favourites ────────────────────────────────────────────────────────────

  /** A heart that fills speaks for itself; one that empties by mistake can be lost for good. */
  private favorite(change: FavoriteChange): void {
    const key = 'heart';
    const id = `${change.nasPathId}|${change.trackPath}`;
    const current = this.notice$.value;
    if (change.isFavorite) {
      if (current?.key === key && current.entries?.some(entry => entry.id === id)) this.close();
      return;
    }
    const entries = this.together(key, { id, name: change.title || change.trackPath, data: change });
    const about = { detail: this.song(change), cover: this.savedCover({ ...change, source: change.nasPathId === YTMUSIC_PATH_ID ? 'ytmusic' : 'nas' }) };
    this.grouped(key, entries, 'NOTICE.UNLIKED', { ...about, kind: 'heart', undo: notice => this.likeAgain(entries, notice) });
  }

  private likeAgain(entries: Entry[], about: Partial<Notice>): void {
    const left = [...entries];
    this.finish(from(entries).pipe(concatMap(({ data: c }) =>
      this.music.toggleFavorite(c.trackPath, c.title ?? '', c.artist ?? '', c.album ?? '', c.nasPathId).pipe(tap(() => left.shift())))),
      about, () => {}, () => this.likeAgain(left, about));
  }

  // ── Shared ────────────────────────────────────────────────────────────────

  private take(): Notice | null {
    clearTimeout(this.timer);
    const notice = this.notice$.value;
    if (notice) this.notice$.next(null);
    return notice;
  }

  private together(key: string, entry: Entry): Entry[] {
    const current = this.notice$.value;
    const before = current?.key === key ? current.entries ?? [] : [];
    return [...before.filter(other => other.id !== entry.id), entry];
  }

  private grouped(key: string, entries: Entry[], title: string, notice: Omit<Notice, 'title'>): void {
    const many = entries.length > 1;
    this.show({ ...notice, key, entries, title: many ? `${title}_MANY` : title, params: { ...notice.params, count: entries.length },
      detail: many ? entries.map(entry => entry.name).join(', ') : notice.detail });
  }

  private finish(work: Observable<unknown>, about: Partial<Notice>, after: () => void, retry: () => void): void {
    work.pipe(last(null, null)).subscribe({
      next: () => { after(); this.undone(about); },
      error: err => this.failed('NOTICE.UNDO_FAILED', about, err, retry),
    });
  }

  private undone(about: Partial<Notice>): void {
    this.show({ kind: 'done', title: 'NOTICE.UNDONE', detail: about.detail, cover: about.cover }, UNDONE_MS);
  }

  private failed(title: string, about: Partial<Notice>, err: any, retry: () => void): void {
    this.show({ kind: 'error', title, params: about.params, detail: err?.error?.error || about.detail, cover: about.cover, retry }, 2 * SHOWN_MS);
  }

  private song(track: { title?: string; name?: string; artist?: string }): string {
    return [track.title || track.name, track.artist].filter(text => !!text).join(' · ');
  }

  private savedCover(track: { trackPath: string; nasPathId?: number; source?: string }): string {
    if (track.source === 'ytmusic') return `https://i.ytimg.com/vi/${encodeURIComponent(track.trackPath)}/mqdefault.jpg`;
    return this.music.getCoverUrlWithCache(track.nasPathId ?? 0, track.trackPath, (track.source || 'nas') as MusicMetadataDto['source']);
  }
}
