import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { map } from 'rxjs';
import { AutoMixService, mixListOf } from '../../../../services/auto-mix.service';
import { MusicService } from '../../../../services/music.service';

const name = (track: any): string => track?.title || track?.name || '';

/** Says what Auto-Mix is about to do in a playlist, and lets the person hear it without waiting. */
@Component({
  selector: 'app-playlist-mix', standalone: true, imports: [CommonModule, MatIconModule, TranslateModule],
  styles: [`
    :host { display: block; margin-top: 14px; }
    .pm { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 10px 14px; border-radius: 14px; background: color-mix(in srgb, var(--ml-accent) 12%, transparent); }
    .pm > mat-icon { flex: none; color: var(--ml-accent); }
    .pm div { flex: 1; min-width: 0; }
    strong, small { display: block; overflow: hidden; text-overflow: ellipsis; }
    strong { font-size: 13px; white-space: nowrap; }
    .pm .pm-how { flex: 0 0 100%; display: flex; gap: 6px; }
    .pm .pm-how button { padding: 6px 12px; font-weight: 600; color: var(--ml-muted); background: color-mix(in srgb, var(--ml-text) 8%, transparent); }
    .pm .pm-how button.on { color: var(--ml-text); background: color-mix(in srgb, var(--ml-accent) 40%, transparent); }
    small { margin-top: 2px; font-size: 12px; color: var(--ml-muted); }
    button { flex: none; border: 0; border-radius: 999px; padding: 8px 14px; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; color: var(--ml-bg); background: var(--ml-accent); }
    button:disabled { opacity: .5; cursor: default; }
    @media (max-width: 700px) { .pm { text-align: left; } .pm > button { width: 100%; } }
  `],
  template: `
    <div class="pm" *ngIf="view$ | async as view" role="status">
      <mat-icon aria-hidden="true">graphic_eq</mat-icon>
      <div>
        <strong>{{ view.title ?? ('AUTO_MIX.' + view.key | translate) }}</strong>
        <small *ngIf="view.title">{{ 'AUTO_MIX.' + view.key | translate: view }}</small>
      </div>
      <button type="button" *ngIf="view.key === 'SOON'" [disabled]="view.near" (click)="mix.hear()">{{ 'AUTO_MIX.HEAR' | translate }}</button>
      <div class="pm-how" role="group">
        <button type="button" *ngFor="let whole of [false, true]" [class.on]="mix.whole === whole" [attr.aria-pressed]="mix.whole === whole"
                (click)="mix.setWhole(whole)">{{ (whole ? 'AUTO_MIX.WHOLE' : 'AUTO_MIX.BEST') | translate }}</button>
      </div>
    </div>`
})
export class PlaylistMixComponent {
  @Input() list: unknown;
  readonly view$ = this.music.mainPlayer.state$.pipe(map(state => this.describe(state)));

  constructor(readonly mix: AutoMixService, private readonly music: MusicService) {}

  private describe(state: any): { key: string; title?: string; time?: string; near?: boolean } {
    if (!state.currentTrack || mixListOf(state.currentTrack) !== String(this.list)) return { key: 'PRESS_PLAY' };
    const next = this.mix.next;
    if (this.music.mainPlayer.mixing$.value) return { key: 'NOW', title: name(state.currentTrack) };
    if (!next) return { key: 'NOT_NEXT', title: name(state.currentTrack) };
    const title = `${name(state.currentTrack)} → ${name(next.track)}`;
    if (!next.mix) return { key: 'PREPARING', title };
    const left = Math.max(0, Math.round(next.mix.start - state.currentTime));
    return { key: 'SOON', title, time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, near: left <= 8 };
  }
}
