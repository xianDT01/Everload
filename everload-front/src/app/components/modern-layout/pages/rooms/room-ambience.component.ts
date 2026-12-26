import { CommonModule } from '@angular/common';
import { Component, ElementRef, NgZone, OnDestroy, OnInit } from '@angular/core';
import { distinctUntilChanged, map, Subscription } from 'rxjs';
import { MusicService } from '../../../../services/music.service';
import { fromRoomTrack } from '../../../../services/rooms.model';
import { RoomsService } from '../../../../services/rooms.service';

/** A room full of reactions is at its hottest. */
const FULL_HEAT = 12;
const FRAME_MS = 33;

/** Light of the room: the colours of the cover, moved by the music and lit up by the reactions of everybody. */
@Component({
  selector: 'app-room-ambience', standalone: true, imports: [CommonModule],
  template: `<div class="cover" *ngIf="cover" [style.background-image]="cover"></div><div class="glow"></div><div class="shade"></div>`,
  styles: [`
    :host { position: absolute; inset: 0; z-index: 0; overflow: hidden; pointer-events: none; --beat: 0; --heat: 0; }
    div { position: absolute; inset: 0; }
    .cover { inset: -12%; background-position: center; background-size: cover; filter: blur(46px) saturate(1.5); opacity: calc(.34 + var(--heat) * .3); transform: scale(calc(1 + var(--beat) * .09)); will-change: transform, opacity; }
    .glow { background: radial-gradient(90% 60% at 50% 108%, var(--ml-accent), transparent 70%); opacity: calc(var(--heat) * .75 + var(--beat) * .1); }
    .shade { background: linear-gradient(color-mix(in srgb, var(--ml-main, var(--ml-bg)) 25%, transparent), color-mix(in srgb, var(--ml-main, var(--ml-bg)) 62%, transparent)); }
  `]
})
export class RoomAmbienceComponent implements OnInit, OnDestroy {
  cover = '';
  private heat = 0;
  private beat = 0;
  private average = 0;
  private last = 0;
  private frame = 0;
  private readonly subs = new Subscription();

  constructor(private readonly rooms: RoomsService, private readonly music: MusicService, private readonly host: ElementRef<HTMLElement>, private readonly zone: NgZone) {}

  ngOnInit(): void {
    this.subs.add(this.rooms.view$.pipe(map(view => view?.current ?? null), distinctUntilChanged((a, b) => a?.id === b?.id)).subscribe(item => {
      const url = item ? this.music.getPlaybackCoverUrl(fromRoomTrack(item.track), item.track.nasPathId ?? 0) : '';
      this.cover = url ? `url(${JSON.stringify(url)})` : '';
    }));
    this.subs.add(this.rooms.reactions$.subscribe(() => this.heat = Math.min(1, this.heat + 1 / FULL_HEAT)));
    this.zone.runOutsideAngular(() => this.frame = requestAnimationFrame(now => this.draw(now)));
  }

  ngOnDestroy(): void { cancelAnimationFrame(this.frame); this.subs.unsubscribe(); }

  private draw(now: number): void {
    this.frame = requestAnimationFrame(next => this.draw(next));
    const host = this.host.nativeElement;
    // The page stays alive behind the others.
    if (now - this.last < FRAME_MS || !host.isConnected) return;
    const seconds = Math.min(1, (now - this.last) / 1000);
    this.last = now;
    this.heat *= Math.exp(-seconds / 7);
    this.beat += (this.pulse(now) - this.beat) * .3;
    const calm = !!host.closest('.ml-reduced-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    host.style.setProperty('--beat', calm ? '0' : this.beat.toFixed(3));
    host.style.setProperty('--heat', this.heat.toFixed(3));
  }

  /** How strong the low notes are now compared with the last seconds. */
  private pulse(now: number): number {
    const player = this.music.mainPlayer;
    if (!player.state.playing) return 0;
    const spectrum = player.getFrequencyData();
    // YouTube does not let anybody listen to its audio: breathe slowly instead.
    if (!spectrum?.some(level => level > 0)) return .35 + .35 * Math.sin(now / 900);
    let low = 0;
    for (let i = 1; i < 9; i++) low += spectrum[i];
    low /= 8 * 255;
    this.average += (low - this.average) * .03;
    return Math.max(0, Math.min(1, (low - this.average) * 4 + low * .3));
  }
}
