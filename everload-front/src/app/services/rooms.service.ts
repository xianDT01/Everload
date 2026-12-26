import { Injectable, NgZone } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, catchError, firstValueFrom, Observable, of, ReplaySubject, Subject } from 'rxjs';
import { AuthService } from './auth.service';
import { MusicMetadataDto, MusicService, PlaybackRemote } from './music.service';
import { NotificationService } from './notification.service';
import { RoomSync } from './room-sync';
import { EventStreamParser, fromRoomTrack, RoomCard, RoomEcho, RoomMessage, RoomReaction, RoomReveal, RoomSettings, RoomSummary, RoomTrack, RoomView, ServerEvent, toRoomTrack } from './rooms.model';

const SESSION_KEY = 'ev_room';
const MAX_MESSAGES = 150;

/**
 * The room this person is in. While inside, it is the remote of the main player, so every play button
 * of the app goes through here; their own queue waits untouched until they leave.
 */
@Injectable({ providedIn: 'root' })
export class RoomsService implements PlaybackRemote {
  readonly view$ = new BehaviorSubject<RoomView | null>(null);
  readonly messages$ = new BehaviorSubject<RoomMessage[]>([]);
  readonly reactions$ = new Subject<RoomReaction>();
  readonly reveals$ = new Subject<RoomReveal>();
  /** The evening that just ended, until the person closes it. */
  readonly summary$ = new BehaviorSubject<RoomSummary | null>(null);
  /** Reactions of other times to the current song. */
  echoes: { itemId: string | null; list: RoomEcho[] } = { itemId: null, list: [] };
  /** Live connection lost; it reconnects by itself. */
  readonly offline$ = new BehaviorSubject<boolean>(false);
  readonly sync: RoomSync;
  joining: string | null = null;
  private connection?: AbortController;
  private ticker?: ReturnType<typeof setInterval>;
  private own: { queue: MusicService['queueSnapshot']; track: MusicMetadataDto | null; pathId: number | null; time: number } | null = null;
  private resumed = false;

  constructor(private readonly http: HttpClient, private readonly auth: AuthService, private readonly music: MusicService,
    private readonly notify: NotificationService, private readonly translate: TranslateService, private readonly zone: NgZone) {
    this.sync = new RoomSync(music, {
      blocked: () => this.view$.next(this.view),
      failed: itemId => this.post('/skip', { itemId, failed: true }).subscribe(),
      length: (itemId, seconds) => this.post('/length', { itemId, seconds }).subscribe(),
    });
    this.auth.currentUser$.subscribe(user => { if (!user && this.view) this.close(); });
  }

  get view(): RoomView | null { return this.view$.value; }
  get me(): string { return this.auth.getCurrentUser()?.username ?? ''; }
  get isOwner(): boolean { return !!this.view && this.view.owner === this.me; }
  /** Without the creator inside, anybody may start or stop the music. */
  get canControl(): boolean {
    const view = this.view;
    return !!view && (this.isOwner || !view.members.some(member => member.username === view.owner));
  }
  private get api(): string { return `${this.auth.BASE}/api/rooms`; }

  // ── Rooms ────────────────────────────────────────────────────────────────

  list(): Observable<RoomCard[]> { return this.http.get<RoomCard[]>(this.api); }
  create(settings: RoomSettings): Observable<RoomCard> { return this.http.post<RoomCard>(this.api, settings); }
  change(settings: RoomSettings): Observable<unknown> { return this.http.put(`${this.api}/${this.view?.id}`, settings); }
  deleteRoom(): void {
    if (this.view) this.http.delete(`${this.api}/${this.view.id}`).subscribe({ error: () => this.refused() });
  }
  remove(queueIndex: number): void {
    const item = this.itemAt(queueIndex);
    if (item) this.removeItem(item.id);
  }

  /** After reloading the page, goes back to the room it was in. */
  resume(): void {
    if (this.resumed) return;
    this.resumed = true;
    const id = sessionStorage.getItem(SESSION_KEY);
    if (id && this.me) void this.join(id, true);
  }

  async join(id: string, quiet = false): Promise<boolean> {
    if (this.view?.id === id) return true;
    if (this.joining) return false;
    this.joining = id;
    try {
      const view = await firstValueFrom(this.http.post<RoomView>(`${this.api}/${id}/join`, {}));
      this.enter(view);
      return true;
    } catch (error: any) {
      sessionStorage.removeItem(SESSION_KEY);
      if (!quiet) this.notify.showToast('error', this.text('ROOMS.TITLE'), this.text(error?.status === 403 ? 'ROOMS.PRIVATE_REFUSED' : error?.status === 404 ? 'ROOMS.GONE' : 'ROOMS.FAILED'));
      return false;
    } finally {
      this.joining = null;
    }
  }

  leave(): void {
    const view = this.view;
    if (!view) return;
    this.http.post<RoomSummary | null>(`${this.api}/${view.id}/leave`, {}).subscribe({ next: summary => this.remember(summary), error: () => undefined });
    this.close();
  }

  /** One song is not an evening. */
  private remember(summary: RoomSummary | null): void { if (summary && summary.songs.length > 1) this.summary$.next(summary); }

  showSummary(): void {
    this.http.get<RoomSummary>(`${this.api}/${this.view?.id}/summary`).subscribe({ next: summary => this.summary$.next(summary), error: () => this.refused() });
  }

  private enter(view: RoomView): void {
    this.summary$.next(null);
    this.connection?.abort();
    const player = this.music.mainPlayer;
    if (!this.own) {
      const { currentTrack, pathId, currentTime } = player.state;
      this.own = { queue: this.music.queueSnapshot, track: currentTrack, pathId, time: currentTime };
    }
    player.drive(() => { player.disableLoop(); player.setPlaybackRate(1); });
    this.music.remote = this;
    this.sync.stop();
    this.sync.pausedHere = false;
    this.sync.waitingForTouch = !(navigator.userActivation?.hasBeenActive ?? true);
    this.sync.clockOffset = view.now - Date.now();
    sessionStorage.setItem(SESSION_KEY, view.id);
    this.messages$.next([]);
    this.view$.next(null);
    this.show(view);
    clearInterval(this.ticker);
    this.ticker = setInterval(() => { if (this.view) this.sync.update(this.view); }, 500);
    void this.listen(view.id);
    void this.measureClock();
  }

  /** Gives the person their own music back, paused where it was. */
  private close(): void {
    this.connection?.abort();
    this.connection = undefined;
    clearInterval(this.ticker);
    this.sync.stop();
    sessionStorage.removeItem(SESSION_KEY);
    this.music.remote = null;
    const own = this.own;
    this.own = null;
    if (own) {
      this.music.mainPlayer.prepare(own.track, own.pathId, own.time);
      this.music.showQueue(own.queue);
    }
    this.offline$.next(false);
    this.messages$.next([]);
    this.view$.next(null);
  }

  // ── Live connection ──────────────────────────────────────────────────────

  private async listen(id: string): Promise<void> {
    const connection = this.connection = new AbortController();
    let wait = 1000;
    while (!connection.signal.aborted) {
      try {
        const response = await fetch(`${this.api}/${id}/events`, {
          headers: { Authorization: `Bearer ${this.auth.getToken()}`, Accept: 'text/event-stream' },
          cache: 'no-store', signal: connection.signal,
        });
        if (response.status === 403 || response.status === 404) {
          // The server restarted, or it was away too long: ask to enter again.
          const view = await firstValueFrom(this.http.post<RoomView>(`${this.api}/${id}/join`, {}).pipe(
            catchError(error => { 
        if (error.status === 403 || error.status === 404) return of(null);
        throw error;
      })));
          if (connection.signal.aborted) return;
          if (!view) { this.close(); this.notify.showToast('info', this.text('ROOMS.TITLE'), this.text('ROOMS.GONE')); return; }
          this.show(view);
          continue;
        }
        if (!response.ok || !response.body) throw new Error(String(response.status));
        this.offline$.next(false);
        wait = 1000;
        await this.read(response.body, connection.signal);
      } catch { /* Tries again below. */ }
      if (connection.signal.aborted) return;
      this.offline$.next(true);
      await new Promise(resolve => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, 10_000);
    }
  }

  private async read(body: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    const parser = new EventStreamParser();
    // The server speaks every 15 seconds; longer silence means a dead connection.
    let silence: ReturnType<typeof setTimeout> | undefined;
    try {
      while (true) {
        clearTimeout(silence);
        silence = setTimeout(() => void reader.cancel().catch(() => undefined), 40_000);
        const { value, done } = await reader.read();
        if (done || signal.aborted) return;
        for (const event of parser.push(decoder.decode(value, { stream: true }))) {
          if (signal.aborted) return;
          this.zone.run(() => this.receive(event));
        }
      }
    } finally { clearTimeout(silence); }
  }

  receive(event: ServerEvent): void {
    const data = JSON.parse(event.data);
    switch (event.name) {
      case 'state': this.show(data); break;
      case 'messages': this.messages$.next(data); break;
      case 'message': this.messages$.next([...this.messages$.value, data].slice(-MAX_MESSAGES)); break;
      case 'reaction': this.reactions$.next(data); break;
      case 'echoes': this.echoes = data; break;
      case 'reveal': this.reveals$.next(data); break;
      case 'summary': this.remember(data); break;
      case 'bye':
        this.close();
        if (data !== 'left') this.notify.showToast('info', this.text('ROOMS.TITLE'), this.text(data === 'kicked' ? 'ROOMS.KICKED' : 'ROOMS.CLOSED'));
        break;
    }
  }

  private show(view: RoomView): void {
    const before = this.view;
    this.view$.next(view);
    const songs = [view.current, ...view.queue].filter(item => !!item).map(item => item!.id).join();
    const shown = before && [before.current, ...before.queue].filter(item => !!item).map(item => item!.id).join();
    this.sync.update(view);
    if (songs !== shown) {
      const tracks = (view.current ? [view.current, ...view.queue] : view.queue).map(item => fromRoomTrack(item.track));
      this.music.showQueue({ tracks, pathId: 0, index: tracks.length ? 0 : -1 });
    }
  }

  /** The answer that travelled fastest gives the best estimate of the server's clock. */
  private async measureClock(): Promise<void> {
    let best = Infinity;
    for (let i = 0; i < 4 && this.view; i++) {
      const sent = Date.now();
      try {
        const { now } = await firstValueFrom(this.http.get<{ now: number }>(`${this.api}/time`));
        const trip = Date.now() - sent;
        if (trip < best) { best = trip; this.sync.clockOffset = now + trip / 2 - Date.now(); }
      } catch { return; }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }

  // ── Player buttons ───────────────────────────────────────────────────────

  play(): void {
    const view = this.view;
    if (!view) return;
    if (this.sync.pausedHere || this.sync.waitingForTouch) { this.sync.resume(view); this.view$.next(view); }
    if (view.paused && this.canControl) this.post('/playback', { paused: false }).subscribe();
  }

  /** The creator pauses the room; anybody else, only their own device. */
  pause(): void {
    if (!this.view) return;
    if (this.canControl) this.post('/playback', { paused: true }).subscribe(); else this.pauseHere();
  }

  pauseHere(): void {
    if (!this.view) return;
    this.sync.silence();
    this.view$.next(this.view);
  }

  seek(position: number): void { if (this.canControl) this.post('/playback', { position }).subscribe(); }

  /** Skips, or votes to skip when somebody else is in charge. */
  next(): void {
    const item = this.view?.current;
    if (item) this.post('/skip', { itemId: item.id, failed: false }).subscribe();
  }

  /** Any song pressed anywhere in the app ends up in the shared queue. */
  add(track: MusicMetadataDto, pathId: number): void {
    const shared = toRoomTrack(track, pathId);
    if (!shared) { this.notify.showToast('warning', this.text('ROOMS.TITLE'), this.text('ROOMS.NOT_SHAREABLE')); return; }
    this.addShared(shared);
  }

  pick(queueIndex: number): void {
    const item = this.itemAt(queueIndex);
    if (item) this.vote(item.id);
  }

  private itemAt(queueIndex: number) {
    const view = this.view;
    return view ? view.queue[view.current ? queueIndex - 1 : queueIndex] : undefined;
  }

  // ── Inside ───────────────────────────────────────────────────────────────

  addShared(track: RoomTrack): void {
    this.post('/queue', track).subscribe(done => {
      if (done) this.notify.showToast('success', this.text('ROOMS.ADDED'), track.title, 2500);
    });
  }

  vote(itemId: string): void { this.post(`/queue/${itemId}/vote`, {}).subscribe(); }
  removeItem(itemId: string): void {
    this.http.delete(`${this.api}/${this.view?.id}/queue/${itemId}`).subscribe({ error: () => this.refused() });
  }
  say(type: RoomMessage['type'], content: string): Observable<boolean> { return this.post('/messages', { type, content }); }
  react(type: RoomReaction['type'], content: string): void { this.post('/reactions', { type, content }).subscribe(); }
  invite(username: string): Observable<boolean> { return this.post(`/invite/${encodeURIComponent(username)}`, {}); }
  guess(username: string): void {
    const itemId = this.view?.current?.id;
    if (itemId) this.post('/guess', { itemId, username }).subscribe();
  }
  /** Asks to be called when a room's appointment comes, or stops asking. */
  remind(id: string): Observable<{ reminded: boolean }> { return this.http.post<{ reminded: boolean }>(`${this.api}/${id}/remind`, {}); }
  /** Lets phones without an account add songs, or locks them out. */
  setParty(open: boolean): void {
    const url = `${this.api}/${this.view?.id}/party`;
    (open ? this.http.post(url, {}) : this.http.delete(url)).subscribe({ error: () => this.refused() });
  }
  kick(username: string): void { this.post(`/kick/${encodeURIComponent(username)}`, {}).subscribe(); }

  /** Media of the server: avatars and stickers. */
  media(url?: string | null): string | null { return !url ? null : url.startsWith('/api/') ? this.auth.BASE + url : url; }

  private post(path: string, body: unknown): Observable<boolean> {
    const id = this.view?.id;
    if (!id) return of(false);
    const result = new ReplaySubject<boolean>(1);
    this.http.post(`${this.api}/${id}${path}`, body).subscribe({
      next: () => { result.next(true); result.complete(); },
      error: () => { this.refused(); result.next(false); result.complete(); },
    });
    return result;
  }

  private refused(): void { this.notify.showToast('error', this.text('ROOMS.TITLE'), this.text('ROOMS.FAILED')); }
  private text(key: string): string { return this.translate.instant(key); }
}
