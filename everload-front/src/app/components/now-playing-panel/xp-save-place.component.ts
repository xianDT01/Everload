import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { NasPath, NasService } from '../../services/nas.service';
import { readXpValue, writeXpValues } from './xp-desktop-settings';
import { parts, Place } from './xp-explorer-files';
import { XpFolderTreeComponent } from './xp-folder-tree.component';

const KEY = 'np-youtube-place';

/** Where to save on the NAS: the chosen folder, a "Browse for Folder" window to change it and the button that saves. */
@Component({
  selector: 'app-xp-save-place', standalone: true, imports: [CommonModule, TranslateModule, XpFolderTreeComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="line">
      <span class="label" id="xp-save-place">{{ 'WINDOWS.YOUTUBE_XP_SAVE_IN' | translate }}</span>
      <output class="path" aria-labelledby="xp-save-place" [title]="text(place)">{{ text(place) || ('WINDOWS.YOUTUBE_XP_NO_PLACE' | translate) }}</output>
      <button type="button" class="browse" (click)="ask()">{{ 'WINDOWS.YOUTUBE_XP_BROWSE' | translate }}</button>
      <button type="button" class="save" (click)="place ? save.emit(place) : ask()">{{ 'WINDOWS.YOUTUBE_XP_SAVE_NAS' | translate }}</button>
    </div>
    <div class="veil" *ngIf="asking" (mousedown)="$event.stopPropagation()" (keydown.escape)="$event.stopPropagation(); close()" (keydown.tab)="keepInside($event)" (keydown.shift.tab)="keepInside($event)">
      <section class="dialog" role="dialog" aria-modal="true" [attr.aria-label]="'WINDOWS.YOUTUBE_XP_BROWSE_TITLE' | translate">
        <header><strong>{{ 'WINDOWS.YOUTUBE_XP_BROWSE_TITLE' | translate }}</strong><button type="button" (click)="close()" [attr.aria-label]="'COMMON.CLOSE' | translate">×</button></header>
        <p>{{ (failed ? 'XPX.PATHS_ERROR' : 'XPX.PICK_HELP') | translate }}</p>
        <div class="tree"><app-xp-folder-tree [drives]="drives" [place]="asking" (picked)="asking = $event"></app-xp-folder-tree></div>
        <p class="path" [title]="text(asking)">{{ text(asking) }}</p>
        <div class="buttons"><button type="button" class="ok" [disabled]="asking.pathId === null" (click)="choose()">{{ 'XPX.OK' | translate }}</button><button type="button" (click)="close()">{{ 'COMMON.CANCEL' | translate }}</button></div>
      </section>
    </div>`,
  styles: [`:host{display:block;font:12px Tahoma,Verdana,sans-serif} button{font:inherit;cursor:pointer} .path{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
    .line{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;color:#5c1010} .label{grid-column:1/-1} .line .path{box-sizing:border-box;height:30px;padding:0 8px;border:1px solid #bc8f8f;border-radius:4px;background:#fff;color:#240000;line-height:28px}
    .line button{min-height:30px;padding:0 12px;border:1px solid #b98b8b;border-radius:5px;background:linear-gradient(#fff,#ffd8d8);color:#6c1010} .save{grid-column:1/-1;justify-self:start;margin-top:4px}
    .veil{position:fixed;inset:0;z-index:100001;display:grid;place-items:center;color:#000;font-size:11px} .dialog{box-sizing:border-box;width:min(360px,92vw);border:3px solid #0755df;border-top-width:1px;border-radius:7px 7px 0 0;background:#ece9d8;box-shadow:2px 3px 9px #0007}
    header{display:flex;align-items:center;justify-content:space-between;padding:3px 2px 4px 7px;background:linear-gradient(#4196ff,#0861ef 14%,#0755dc 70%,#096bf0 92%,#0348bc);color:#fff;font-size:13px;text-shadow:1px 1px #003080} header button{width:21px;height:21px;padding:0;border:1px solid #fff;border-radius:3px;background:linear-gradient(135deg,#ffcaab,#e96742 45%,#c33018);color:#fff;font:bold 15px/1 Tahoma,sans-serif}
    p{min-height:14px;margin:10px 12px 0} .tree{height:230px;margin:8px 12px 0;overflow:auto;border:1px solid #7f9db9;background:#fff} .buttons{display:flex;justify-content:flex-end;gap:7px;padding:12px} .buttons button{min-width:75px;height:23px;border:1px solid #003c74;border-radius:3px;background:linear-gradient(#fff,#ecebe5 86%,#d8d0c4);color:#000} .buttons button:disabled{border-color:#c9c7ba;color:#a1a192;cursor:default}
    button:focus-visible{outline:1px dotted #000;outline-offset:-4px}`]
})
export class XpSavePlaceComponent implements OnInit, OnDestroy {
  @Input() user = '';
  /** The folder open in NAS Explorer, offered until another one is chosen. */
  @Input() pathId: number | null = null;
  @Input() sub = '';
  @Output() save = new EventEmitter<Place>();
  drives: NasPath[] = [];
  failed = false;
  place: Place | null = null;
  asking: Place | null = null;
  private loading?: Subscription;

  constructor(private readonly nas: NasService, private readonly cdr: ChangeDetectorRef, private readonly host: ElementRef<HTMLElement>) {}

  ngOnInit(): void { this.load(); }
  ngOnDestroy(): void { this.loading?.unsubscribe(); }

  text(place: Place | null): string {
    const drive = place && this.drives.find(item => item.id === place.pathId);
    return drive ? [drive.name, ...parts(place.sub)].join('\\') : '';
  }

  ask(): void {
    this.asking = this.place ?? { pathId: null, sub: '' };
    if (this.failed) this.load();
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.tree .on .name, .tree .name')?.focus());
  }
  close(): void { this.asking = null; this.host.nativeElement.querySelector<HTMLElement>('.browse')?.focus(); }
  choose(): void {
    if (!this.asking || this.asking.pathId === null) return;
    this.place = { pathId: this.asking.pathId, sub: this.asking.sub };
    writeXpValues(this.user, { [KEY]: JSON.stringify(this.place) });
    this.close();
  }
  keepInside(event: Event): void {
    const buttons = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.dialog button:not(:disabled)'));
    const back = (event as KeyboardEvent).shiftKey, edge = back ? buttons[0] : buttons[buttons.length - 1];
    if (document.activeElement !== edge) return;
    event.preventDefault(); (back ? buttons[buttons.length - 1] : buttons[0]).focus();
  }

  private load(): void {
    this.loading?.unsubscribe();
    this.loading = this.nas.getPaths().subscribe({
      next: drives => {
        this.drives = drives; this.failed = false;
        const known = (place: Place | null) => place && drives.some(drive => drive.id === place.pathId) ? place : null;
        this.place = known(this.remembered()) ?? known({ pathId: this.pathId, sub: this.sub });
        this.cdr.markForCheck();
      },
      error: () => { this.failed = true; this.cdr.markForCheck(); }
    });
  }
  private remembered(): Place | null {
    try {
      const saved = JSON.parse(readXpValue(this.user, KEY) || 'null');
      return Number.isFinite(saved?.pathId) && typeof saved.sub === 'string' ? { pathId: saved.pathId, sub: saved.sub } : null;
    } catch { return null; }
  }
}
