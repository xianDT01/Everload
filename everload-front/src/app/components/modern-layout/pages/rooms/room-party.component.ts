import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, ElementRef, EventEmitter, HostListener, OnDestroy, Output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { distinctUntilChanged, map, Subscription } from 'rxjs';
import qrcode from 'qrcode-generator';
import { MusicService } from '../../../../services/music.service';
import { fromRoomTrack, RoomItem } from '../../../../services/rooms.model';
import { RoomsService } from '../../../../services/rooms.service';
import { RoomAmbienceComponent } from './room-ambience.component';
import { RoomStageComponent } from './room-stage.component';

/** The room on a television: big cover and lyrics, what comes next and a code for the phones. */
@Component({
  selector: 'app-room-party', standalone: true, imports: [CommonModule, MatIconModule, TranslateModule, RoomStageComponent, RoomAmbienceComponent],
  templateUrl: './room-party.component.html', styleUrls: ['./room-party.component.css']
})
export class RoomPartyComponent implements AfterViewInit, OnDestroy {
  @Output() closed = new EventEmitter<void>();
  /** SVG path of the code, one unit per square. */
  code = '';
  size = 0;
  link = '';
  private home: Node | null = null;
  private entered = false;
  private wake?: { release(): Promise<void> };
  private readonly sub: Subscription;

  constructor(public rooms: RoomsService, private readonly music: MusicService, private readonly host: ElementRef<HTMLElement>) {
    this.sub = rooms.view$.pipe(map(view => view?.party ?? null), distinctUntilChanged()).subscribe(party => this.draw(party));
    this.sub.add(rooms.view$.subscribe(view => { if (!view) this.closed.emit(); }));
  }

  ngAfterViewInit(): void {
    const element = this.host.nativeElement;
    // Out of the page, whose container would not let it fill the screen, but inside the theme.
    const shell = element.closest('.ml-shell');
    if (shell) { this.home = element.parentNode; shell.appendChild(element); }
    element.requestFullscreen?.().then(() => this.entered = true, () => undefined); // It fills the window anyway.
    (navigator as any).wakeLock?.request('screen').then((lock: any) => this.wake = lock, () => undefined);
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
    if (document.fullscreenElement === this.host.nativeElement) void document.exitFullscreen();
    void this.wake?.release();
    if (this.home) this.host.nativeElement.remove();
  }

  @HostListener('document:fullscreenchange') changed(): void { if (this.entered && !document.fullscreenElement) this.closed.emit(); }
  @HostListener('document:keydown.escape') close(): void { this.closed.emit(); }

  cover(item: RoomItem): string { return this.music.getPlaybackCoverUrl(fromRoomTrack(item.track), item.track.nasPathId ?? 0); }

  private draw(party: string | null): void {
    this.code = '';
    if (!party) return;
    this.link = `${location.origin}/party/${party}`;
    const qr = qrcode(0, 'M');
    qr.addData(this.link);
    qr.make();
    this.size = qr.getModuleCount();
    for (let row = 0; row < this.size; row++) for (let column = 0; column < this.size; column++) {
      if (qr.isDark(row, column)) this.code += `M${column} ${row}h1v1h-1z`;
    }
  }
}
