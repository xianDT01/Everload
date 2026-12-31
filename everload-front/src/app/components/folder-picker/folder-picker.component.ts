import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, NgZone, OnDestroy, OnInit, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { copyText } from '../../services/copy-text';
import { SetupService, SetupStorage, SetupStorageTest } from '../../services/setup.service';

export interface PickedFolder { path: string; name: string; readable: boolean; test: SetupStorageTest | null; }

const RECHECK_MS = 5000;
/** Where the Compose files of the project put the library inside the container. */
const DOCKER_PATH = '/app/nas_storage';

/**
 * Lets an administrator choose a folder by looking at it, and try it before saving.
 * When nothing has been connected to Docker yet it explains how, and notices by itself when it is done.
 */
@Component({
  selector: 'app-folder-picker', standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, TranslateModule],
  templateUrl: './folder-picker.component.html', styleUrls: ['./folder-picker.component.css']
})
export class FolderPickerComponent implements OnInit, OnDestroy {
  @Input() start = '';
  @Output() picked = new EventEmitter<PickedFolder>();

  readonly systems = [
    { id: 'Linux', path: '/mnt/nas/musica' }, { id: 'Synology', path: '/volume1/music' },
    { id: 'Unraid', path: '/mnt/user/Music' }, { id: 'Windows', path: 'D:/Musica' }, { id: 'macOS', path: '/Users/Shared/Music' }
  ];
  readonly restart = 'docker compose up -d';
  storage?: SetupStorage;
  test: SetupStorageTest | null = null;
  busy = false;
  testing = false;
  failed = false;
  guide = false;
  justConnected = false;
  hostPath = '';
  readOnly = false;
  composeStyle: 'env' | 'yaml' = 'env';
  copied = '';
  shownSongs = 0;
  private timer?: ReturnType<typeof setInterval>;
  private frame = 0;
  private request = 0;

  constructor(private readonly setup: SetupService, private readonly translate: TranslateService, private readonly zone: NgZone) {}

  async ngOnInit(): Promise<void> {
    await this.open(this.start);
    if (!this.storage?.readable && this.start) await this.open('');
    if (this.nothingConnected) this.showGuide(true);
  }
  ngOnDestroy(): void { this.stopWaiting(); cancelAnimationFrame(this.frame); this.request++; }

  t(key: string, params?: object): string { return this.translate.instant('FOLDERS.' + key, params); }

  /** A connected folder that EverLoad may not open needs a permission, not to be connected again. */
  get locked(): boolean { return !this.storage?.relativePath && this.test?.problem === 'NO_READ'; }
  /** The mount point exists in every install, so an empty one means that no folder was connected. */
  get nothingConnected(): boolean {
    const s = this.storage;
    return !!s && !s.relativePath && !this.locked && (!s.readable || (!s.folders.length && !s.songs));
  }
  get crumbs(): { name: string; path: string }[] {
    const parts = (this.storage?.relativePath || '').split('/').filter(Boolean);
    return parts.map((name, i) => ({ name, path: parts.slice(0, i + 1).join('/') }));
  }
  get insidePath(): string {
    const s = this.storage;
    if (!s) return DOCKER_PATH;
    return s.root + (s.relativePath ? '/' + s.relativePath : '');
  }
  get connectedRoot(): string { return this.storage?.root || DOCKER_PATH; }
  get cleanHostPath(): string {
    return this.hostPath.trim().replace(/^["']|["']$/g, '').replace(/\\/g, '/').replace(/(.)\/+$/, '$1');
  }
  /** Only a full path works in Docker: anything else would silently create an empty volume. */
  get hostPathProblem(): 'RELATIVE' | 'INSIDE' | '' {
    const path = this.cleanHostPath;
    if (!path) return '';
    if ([DOCKER_PATH, this.connectedRoot].some(root => path === root || path.startsWith(root + '/'))) return 'INSIDE';
    return /^(\/|[a-z]:\/)/i.test(path) ? '' : 'RELATIVE';
  }
  get configLine(): string {
    const path = this.cleanHostPath || this.systems[0].path, mode = this.readOnly ? 'ro' : 'rw';
    return this.composeStyle === 'env'
      ? `EVERLOAD_MUSIC_DIR=${path}\nEVERLOAD_MUSIC_MODE=${mode}`
      : `volumes:\n  - "${path}:${this.connectedRoot}:${mode}"`;
  }
  get permissionCommand(): string {
    const path = this.cleanHostPath || this.systems[0].path;
    return `sudo chmod -R a+rX '${path.replace(/'/g, `'\\''`)}'`;
  }

  async open(path: string, quiet = false): Promise<void> {
    if (this.busy && !quiet) return;
    const request = ++this.request;
    if (!quiet) this.busy = true;
    try {
      const storage = await firstValueFrom(this.setup.storage(path));
      const test = storage.readable || storage.relativePath ? null : await firstValueFrom(this.setup.testStorage(''));
      if (request !== this.request) return;
      this.storage = storage; this.failed = false; this.test = test?.problem === 'NO_READ' ? test : null; this.testing = false;
      this.emit();
    } catch {
      if (request === this.request && !quiet) { this.storage = undefined; this.failed = true; this.test = null; this.emit(); }
    } finally { if (request === this.request) this.busy = false; }
  }
  up(): void { void this.open(this.crumbs[this.crumbs.length - 2]?.path ?? ''); }

  async tryFolder(): Promise<void> {
    if (this.testing || !this.storage) return;
    const request = ++this.request;
    this.testing = true; this.test = null; this.busy = false;
    let result: SetupStorageTest | null = null;
    try { result = await firstValueFrom(this.setup.testStorage(this.storage.relativePath)); }
    catch { if (request === this.request) this.failed = true; }
    if (request !== this.request) return;
    this.testing = false; this.test = result;
    if (!result) return;
    this.failed = false; this.countUp(result.songs); this.emit();
  }

  showGuide(show: boolean): void {
    this.guide = show; this.justConnected = false;
    this.stopWaiting();
    if (!show || !this.nothingConnected) return;
    this.zone.runOutsideAngular(() => { this.timer = setInterval(() => this.zone.run(() => void this.waitForFolder()), RECHECK_MS); });
  }
  /** While the container restarts the requests fail: that is expected, so it simply keeps asking. */
  private async waitForFolder(): Promise<void> {
    if (document.hidden || this.busy) return;
    await this.open('', true);
    if (this.storage && !this.nothingConnected) { this.showGuide(false); this.justConnected = !this.locked; }
  }
  private stopWaiting(): void { clearInterval(this.timer); this.timer = undefined; }
  get waiting(): boolean { return !!this.timer; }

  async copy(id: string, text: string): Promise<void> {
    this.copied = await copyText(text) ? id : '';
    setTimeout(() => { if (this.copied === id) this.copied = ''; }, 2000);
  }
  freeSpace(bytes: number): string {
    const gb = bytes / 1024 ** 3;
    return gb >= 1024 ? `${(gb / 1024).toFixed(1)} TB` : `${Math.round(gb)} GB`;
  }
  private countUp(total: number): void {
    cancelAnimationFrame(this.frame);
    if (total < 2 || matchMedia('(prefers-reduced-motion:reduce)').matches) { this.shownSongs = total; return; }
    const from = performance.now();
    const step = (now: number) => {
      const done = Math.min(1, Math.max(0, now - from) / 900);
      this.shownSongs = Math.round(total * (1 - (1 - done) ** 3));
      if (done < 1) this.frame = requestAnimationFrame(step);
    };
    this.shownSongs = 0; this.frame = requestAnimationFrame(step);
  }
  private emit(): void {
    const readable = this.test ? this.test.readable : !!this.storage?.readable;
    this.picked.emit({ path: this.storage?.relativePath || '', name: this.crumbs[this.crumbs.length - 1]?.name || '',
      readable: readable && !this.nothingConnected, test: this.test });
  }
}
