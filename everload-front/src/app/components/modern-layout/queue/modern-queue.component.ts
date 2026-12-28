import { Component, Input, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { CdkVirtualScrollViewport } from '@angular/cdk/scrolling';
import { auditTime, merge, Subscription } from 'rxjs';
import { MusicService, MusicMetadataDto } from '../../../services/music.service';
import { ModernStateService } from '../modern-state.service';

const ROW_HEIGHT = 52;
const EDGE = 40;

/** `index` is the place in the stored queue; the list itself follows the playing order. */
interface QueueRow { index: number; track: MusicMetadataDto; }

@Component({
  selector: 'app-modern-queue',
  templateUrl: './modern-queue.component.html',
  styleUrls: ['./modern-queue.component.css']
})
export class ModernQueueComponent implements OnInit, OnDestroy {
  /** Inside the fullscreen player, which already has a title and a close button. */
  @Input() embedded = false;
  @ViewChild(CdkVirtualScrollViewport) viewport?: CdkVirtualScrollViewport;

  readonly rowHeight = ROW_HEIGHT;
  rows: QueueRow[] = [];
  currentIndex = -1;
  pathId = 0;
  dragFrom = -1;
  /** Gap where the dragged song would land: 0 is above the first row. */
  dropGap = -1;
  private pointerY = 0;
  private scroller?: ReturnType<typeof setInterval>;
  private stopListening?: () => void;
  private centered = false;
  /** Song just taken off the queue that is still in one of the user's playlists. */
  removed: MusicMetadataDto | null = null;
  removeFailed = false;
  private removedTimer?: ReturnType<typeof setTimeout>;
  private sub!: Subscription;

  constructor(public music: MusicService, public state: ModernStateService, private readonly zone: NgZone) {}

  ngOnInit() {
    // The shuffled order is rebuilt right after the queue is emitted, so read it on the next tick.
    this.sub = merge(this.music.queue$, this.music.shuffle$).pipe(auditTime(0)).subscribe(() => {
      const queue = this.music.queueSnapshot;
      this.endDrag();
      this.rows = this.music.getPlayOrder().map(index => ({ index, track: queue.tracks[index] }));
      this.currentIndex = queue.index;
      this.pathId = queue.pathId;
      if (!this.centered && this.rows.length) {
        this.centered = true;
        setTimeout(() => this.viewport?.scrollToIndex(Math.max(0, this.currentPosition - 1)));
      }
    });
  }

  ngOnDestroy() { this.sub.unsubscribe(); this.endDrag(); clearTimeout(this.removedTimer); }

  get currentPosition(): number { return this.rows.findIndex(row => row.index === this.currentIndex); }

  playAt(row: QueueRow) { this.music.playQueueIndex(row.index); }

  remove(row: QueueRow, event: Event) {
    event.stopPropagation();
    this.music.removeFromQueue(row.index);
    this.notice(row.track.playlist ? row.track : null);
  }

  /** The only song has nothing to give way to, and in a room the current one is everybody's. */
  canRemove(row: QueueRow): boolean {
    return row.index !== this.currentIndex || (this.rows.length > 1 && !this.music.remote);
  }

  removeFromPlaylist() {
    const track = this.removed;
    if (!track?.playlist || !track.playlistTrackId) return;
    this.notice(null);
    this.music.removeTrackFromPlaylist(track.playlist.id, track.playlistTrackId).subscribe({ error: () => this.notice(track, true) });
  }

  private notice(track: MusicMetadataDto | null, failed = false) {
    clearTimeout(this.removedTimer);
    this.removed = track;
    this.removeFailed = failed;
    if (track) this.removedTimer = setTimeout(() => this.removed = null, 10000);
  }

  onHandleKey(position: number, event: KeyboardEvent) {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    this.music.moveInQueue(position, position + step);
  }

  // The CDK drag list loses its row when virtual scrolling recycles it, so follow the pointer here.
  startDrag(position: number, event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    this.endDrag();
    this.dragFrom = position;
    this.pointerY = event.clientY;
    this.updateGap();
    const move = (e: PointerEvent) => { this.pointerY = e.clientY; this.updateGap(); };
    const up = () => this.zone.run(() => this.drop());
    const cancel = () => this.zone.run(() => this.endDrag());
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') cancel(); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('keydown', key);
    this.stopListening = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', cancel);
      document.removeEventListener('keydown', key);
    };
    this.zone.runOutsideAngular(() => this.scroller = setInterval(() => this.autoScroll(), 16));
  }

  private drop() {
    const from = this.dragFrom;
    const to = this.dropGap > from ? this.dropGap - 1 : this.dropGap;
    this.endDrag();
    if (from >= 0 && to >= 0 && to !== from) this.music.moveInQueue(from, to);
  }

  private endDrag() {
    clearInterval(this.scroller);
    this.stopListening?.();
    this.stopListening = undefined;
    this.dragFrom = this.dropGap = -1;
  }

  private updateGap() {
    const element = this.viewport?.elementRef.nativeElement;
    if (!element || this.dragFrom < 0) return;
    const y = this.pointerY - element.getBoundingClientRect().top + element.scrollTop;
    this.dropGap = Math.min(this.rows.length, Math.max(0, Math.round(y / ROW_HEIGHT)));
  }

  private autoScroll() {
    const element = this.viewport?.elementRef.nativeElement;
    if (!element) return;
    const box = element.getBoundingClientRect();
    const speed = this.pointerY < box.top + EDGE ? -8 : this.pointerY > box.bottom - EDGE ? 8 : 0;
    if (!speed) return;
    const before = element.scrollTop;
    element.scrollTop += speed;
    if (element.scrollTop !== before) this.zone.run(() => this.updateGap());
  }

  coverUrl(t: MusicMetadataDto): string {
    return this.music.getPlaybackCoverUrl(t, this.pathId);
  }

  fmt(s: number): string {
    if (!s || !Number.isFinite(s)) return '';
    return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
  }
}
