import { Component, ElementRef, EventEmitter, HostListener, Input, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { browseCatalogue, CatalogueSkin, CATALOGUE_PAGE, downloadSkin } from './winamp-catalogue';
import { importSkin, listSkins, removeSkin, WinampSkin } from './winamp-skin';

/** Choose, find, import and delete Winamp skins. */
@Component({
  selector: 'app-winamp-skins', standalone: true, imports: [CommonModule, A11yModule, MatIconModule, TranslateModule],
  template: `
    <div class="back" (click)="closed.emit()">
      <section role="dialog" aria-modal="true" aria-labelledby="wa-skins-title" [class.wide]="tab === 'all'" cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (click)="$event.stopPropagation()">
        <header><mat-icon>palette</mat-icon><strong id="wa-skins-title">{{ 'WINAMP.SKINS' | translate }}</strong>
          <button type="button" class="x" (click)="closed.emit()" [title]="'COMMON.CLOSE' | translate" [attr.aria-label]="'COMMON.CLOSE' | translate">×</button></header>
        <nav>
          <button type="button" [class.on]="tab === 'all'" [attr.aria-pressed]="tab === 'all'" (click)="tab = 'all'">{{ 'WINAMP.SKIN_ALL' | translate }}<small *ngIf="total"> ({{ total | number }})</small></button>
          <button type="button" [class.on]="tab === 'mine'" [attr.aria-pressed]="tab === 'mine'" (click)="tab = 'mine'">{{ 'WINAMP.SKIN_MINE' | translate }}<small> ({{ names.length }})</small></button>
        </nav>

        <ng-container *ngIf="tab === 'all'">
          <div class="find">
            <input #box type="search" maxlength="80" [value]="search" (input)="type(box.value)" (keydown.enter)="look(box.value)" [placeholder]="'WINAMP.SKIN_SEARCH' | translate" [attr.aria-label]="'WINAMP.SKIN_SEARCH' | translate">
            <button type="button" (click)="surprise()" [disabled]="!total || !!wearing"><mat-icon>casino</mat-icon>{{ 'WINAMP.SKIN_RANDOM' | translate }}</button>
          </div>
          <div class="grid" #grid (scroll)="scrolled()" [attr.aria-busy]="loading">
            <button type="button" class="card" *ngFor="let skin of skins; trackBy: byId" [class.on]="skin.id === worn" [disabled]="!!wearing" (click)="wear(skin)" [title]="skin.name">
              <img [src]="skin.picture" alt="" width="275" height="348" loading="lazy" decoding="async" referrerpolicy="no-referrer">
              <span>{{ skin.name }}</span><i *ngIf="wearing === skin.id">{{ 'WINAMP.SKIN_LOADING' | translate }}</i>
            </button>
            <p class="state" role="status" *ngIf="loading">{{ 'WINAMP.SKIN_LOADING' | translate }}</p>
            <p class="state" role="status" *ngIf="!loading && !failed && !skins.length">{{ 'WINAMP.SKIN_NONE' | translate }}</p>
            <p class="state" *ngIf="!loading && (failed || more)"><button type="button" (click)="load()">{{ (failed ? 'WINAMP.SKIN_RETRY' : 'WINAMP.SKIN_MORE') | translate }}</button></p>
          </div>
        </ng-container>

        <ng-container *ngIf="tab === 'mine'">
          <p>{{ 'WINAMP.SKINS_HINT' | translate }}</p>
          <ul>
            <li><button type="button" [class.on]="!current" (click)="choose(null)">{{ 'WINAMP.SKIN_BASE' | translate }}</button></li>
            <li *ngFor="let name of names"><button type="button" [class.on]="current === name" (click)="choose(name)">{{ name }}</button>
              <button type="button" class="bin" (click)="remove(name)" [title]="'WINAMP.SKIN_DELETE' | translate" [attr.aria-label]="('WINAMP.SKIN_DELETE' | translate) + ': ' + name"><mat-icon>delete_outline</mat-icon></button></li>
          </ul>
        </ng-container>

        <p class="error" role="alert" *ngIf="error">{{ error | translate }}</p>
        <footer>
          <a href="https://skins.webamp.org/" target="_blank" rel="noopener noreferrer">{{ 'WINAMP.SKIN_SOURCE' | translate }}</a>
          <button type="button" (click)="file.click()" [disabled]="busy">{{ 'WINAMP.SKIN_IMPORT' | translate }}</button>
          <input #file type="file" accept=".wsz,.zip" multiple hidden (change)="add(file.files); file.value = ''" />
        </footer>
      </section>
    </div>`,
  styles: [`
    .back{position:fixed;inset:0;z-index:13000;display:grid;place-items:center;background:#0004}
    section{display:flex;flex-direction:column;width:min(380px,92vw);max-height:80vh;border:3px solid #0755df;border-top-width:1px;border-radius:7px 7px 0 0;background:#ece9d8;color:#000;font:11px/1.4 Tahoma,Verdana,sans-serif;box-shadow:2px 3px 8px #0006}
    section.wide{width:min(760px,96vw);height:80vh}
    header{display:flex;align-items:center;gap:6px;padding:4px 4px 4px 7px;background:linear-gradient(#4196ff,#0861ef 14%,#0755dc 70%,#0348bc);color:#fff;font-size:13px}
    header strong{flex:1} mat-icon{width:16px;height:16px;font-size:16px;line-height:16px}
    nav{display:flex;gap:2px;padding:8px 10px 0;border-bottom:1px solid #919b9c}
    nav button{margin-bottom:-1px;padding:4px 12px;border:1px solid #919b9c;border-radius:3px 3px 0 0;background:#f4f2e8}
    nav button.on{border-top:2px solid #e68b2c;border-bottom-color:#ece9d8;background:#ece9d8;font-weight:bold} small{font-size:10px;font-weight:normal;color:#444}
    .find{display:flex;gap:6px;padding:9px 10px}
    .find input{flex:1;min-width:0;padding:4px 6px;border:1px solid #7f9db9;background:#fff;color:#000;font:inherit}
    .grid{flex:1;min-height:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(138px,1fr));align-content:start;gap:8px;margin:0 10px;padding:8px;overflow:auto;background:#fff;border:1px solid #7f9db9}
    .card{position:relative;display:flex;flex-direction:column;min-width:0;padding:4px;border:1px solid transparent;border-radius:3px;background:none;text-align:center}
    .card img{width:100%;height:auto;aspect-ratio:275/348;background:#d9dde4;image-rendering:auto}
    .card span{overflow:hidden;padding-top:3px;text-overflow:ellipsis;white-space:nowrap}
    .card i{position:absolute;inset:4px 4px auto;padding:6px;background:#000b;color:#fff;font-style:normal}
    .card:hover{border-color:#98b5e2;background:#e3ebf8} .card.on{background:#316ac5;color:#fff} .card:disabled{cursor:progress}
    .state{grid-column:1/-1;text-align:center}
    p{margin:9px 10px 6px} .error{color:#a40000}
    ul{flex:1;min-height:90px;margin:0 10px;padding:2px;overflow:auto;list-style:none;background:#fff;border:1px solid #7f9db9}
    li{display:flex} button{font:inherit;color:inherit;cursor:pointer}
    li button{flex:1;min-width:0;padding:5px 7px;border:0;background:none;text-align:left;overflow-wrap:anywhere}
    li button:hover{background:#e3ebf8} li button.on{background:#316ac5;color:#fff} li .bin{flex:none}
    footer{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px} a{color:#0033aa}
    footer button,.find button,.state button{display:inline-flex;align-items:center;gap:4px;padding:4px 12px;border:1px solid #003c74;border-radius:3px;background:linear-gradient(#fff,#ecebe5 85%,#d8d0c4)}
    .x{width:21px;height:21px;padding:0;border:1px solid #fff;border-radius:3px;background:linear-gradient(135deg,#ffcaab,#e96742 45%,#c33018);color:#fff;font-weight:bold}
    button:focus-visible,a:focus-visible{outline:1px dotted #000;outline-offset:-3px}`]
})
export class WinampSkinsComponent implements OnInit, OnDestroy {
  @Input() owner = '';
  @Input() current = '';
  /** Files dropped on the desktop. */
  @Input() set files(value: FileList | null) { if (value?.length) { this.tab = 'mine'; void this.add(value); } }
  @Output() chosen = new EventEmitter<string | null>();
  @Output() imported = new EventEmitter<WinampSkin>();
  @Output() closed = new EventEmitter<void>();
  @ViewChild('grid') grid?: ElementRef<HTMLElement>;
  tab: 'all' | 'mine' = 'all';
  names: string[] = [];
  busy = false;
  error = '';

  skins: CatalogueSkin[] = [];
  search = '';
  total = 0;
  more = false;
  loading = false;
  failed = false;
  /** The skin being downloaded and the last one put on. */
  wearing = '';
  worn = '';
  private offset = 0;
  private request?: AbortController;
  private typing?: ReturnType<typeof setTimeout>;

  ngOnInit(): void { void this.refresh(); void this.load(); }
  ngOnDestroy(): void { this.request?.abort(); clearTimeout(this.typing); }
  @HostListener('keydown.escape', ['$event']) escape(event: Event): void { event.stopPropagation(); this.closed.emit(); }
  byId(_: number, skin: CatalogueSkin): string { return skin.id; }

  type(text: string): void { clearTimeout(this.typing); this.typing = setTimeout(() => this.look(text), 350); }
  look(text: string): void {
    clearTimeout(this.typing);
    text = text.trim();
    if (text === this.search) return;
    this.search = text; this.skins = []; this.offset = 0; this.more = false;
    void this.load();
  }
  scrolled(): void {
    const box = this.grid?.nativeElement;
    if (box && this.more && !this.loading && !this.failed && box.scrollHeight - box.scrollTop - box.clientHeight < 500) void this.load();
  }
  async load(): Promise<void> {
    this.request?.abort();
    const request = this.request = new AbortController();
    this.loading = true; this.failed = false; this.error = '';
    try {
      const page = await browseCatalogue(this.search, this.offset, request.signal);
      if (request !== this.request) return;
      const known = new Set(this.skins.map(skin => skin.id));
      this.skins = [...this.skins, ...page.skins.filter(skin => !known.has(skin.id))];
      this.offset += CATALOGUE_PAGE; this.more = page.more;
      if (page.total) this.total = page.total;
    } catch {
      if (request !== this.request || request.signal.aborted) return;
      this.failed = true; this.error = 'WINAMP.SKIN_CATALOGUE';
    }
    this.loading = false;
  }
  async wear(skin: CatalogueSkin): Promise<void> {
    if (this.wearing) return;
    this.wearing = skin.id; this.error = '';
    try {
      this.imported.emit(await importSkin(this.owner, await downloadSkin(skin), true));
      this.worn = skin.id;
    } catch (error) { this.error = this.reason(error, 'SKIN_CATALOGUE'); }
    this.wearing = '';
    await this.refresh();
  }
  async surprise(): Promise<void> {
    if (!this.total || this.wearing) return;
    this.wearing = '?'; this.error = '';
    let skin: CatalogueSkin | undefined;
    try { skin = (await browseCatalogue('', Math.floor(Math.random() * Math.max(1, this.total - CATALOGUE_PAGE)))).skins[0]; }
    catch { this.error = 'WINAMP.SKIN_CATALOGUE'; }
    this.wearing = '';
    if (skin) await this.wear(skin);
  }

  choose(name: string | null): void { this.worn = ''; this.chosen.emit(name); }
  async add(files: FileList | null): Promise<void> {
    if (!files?.length || this.busy) return;
    this.busy = true; this.error = '';
    let last: WinampSkin | null = null;
    for (const file of Array.from(files).slice(0, 30)) {
      try { const skin = await importSkin(this.owner, file); last?.dispose(); last = skin; }
      catch (error) { this.error = this.reason(error, 'SKIN_FORMAT'); }
    }
    this.busy = false;
    if (last) { this.worn = ''; this.imported.emit(last); }
    await this.refresh();
  }
  async remove(name: string): Promise<void> {
    try { await removeSkin(this.owner, name); if (this.current === name) this.choose(null); } catch { this.error = 'WINAMP.SKIN_STORAGE'; }
    await this.refresh();
  }
  private reason(error: unknown, other: string): string {
    const code = (error as Error)?.message;
    return 'WINAMP.' + (['SKIN_SIZE', 'SKIN_STORAGE', 'SKIN_FORMAT'].includes(code) ? code : other);
  }
  private async refresh(): Promise<void> { try { this.names = await listSkins(this.owner); } catch { this.error = 'WINAMP.SKIN_STORAGE'; } }
}
