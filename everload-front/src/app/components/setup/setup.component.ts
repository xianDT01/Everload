import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, ElementRef, HostBinding, HostListener, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { firstValueFrom, Subscription } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { SetupLibrary, SetupPlatform, SetupService } from '../../services/setup.service';
import { copyText } from '../../services/copy-text';
import { FolderPickerComponent, PickedFolder } from '../folder-picker/folder-picker.component';
import { ModernAppearanceService } from '../modern-layout/modern-appearance.service';
import { SetupDeckComponent } from './setup-deck.component';

interface ServiceEntry {
  id: SetupPlatform; title: string; icon: string; fields: { key: string; label: string; value: string; visible: boolean }[];
  configured: boolean; state: string; busy: boolean; helpOpen?: boolean;
}

@Component({
  selector: 'app-setup', standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, MatIconModule, TranslateModule, FolderPickerComponent, SetupDeckComponent],
  templateUrl: './setup.component.html', styleUrls: ['./setup.component.css']
})
export class SetupComponent implements OnInit, OnDestroy {
  @ViewChild('stepTitle') stepTitle?: ElementRef<HTMLElement>;
  step = 1;
  checking = true;
  closed = false;
  busy = false;
  error = '';
  attempted = false;
  showPassword = false;
  showConfirmation = false;
  suggested = false;
  showCodeHelp = false;
  language = localStorage.getItem('language') || 'es';
  readonly languages = [{ id: 'es', label: 'Español' }, { id: 'gl', label: 'Galego' }, { id: 'en', label: 'English' }];
  readonly steps = ['WELCOME', 'ADMIN', 'LIBRARY', 'SERVICES', 'SUMMARY'];
  readonly codeCommand = 'docker compose exec everload cat /app/data/setup-code';
  readonly serviceGuides: Record<SetupPlatform, { portal: string; docs: string }> = {
    spotify: { portal: 'https://developer.spotify.com/dashboard', docs: 'https://developer.spotify.com/documentation/web-api/concepts/apps' },
    youtube: { portal: 'https://console.cloud.google.com/apis/credentials', docs: 'https://developers.google.com/youtube/data/getting-started' },
    acoustid: { portal: 'https://acoustid.org/webservice', docs: 'https://acoustid.org/faq' }
  };
  readonly themes = ['gruvbox-classic', 'spotify', 'liquid-glass', 'nord', 'dracula', 'rosepine', 'rosepine-dawn', 'catppuccin-latte']
    .map(id => ({ id, label: this.appearance.themes.find(theme => theme.id === id)?.label ?? id }));
  theme = 'gruvbox-classic';
  codeCopied = false;
  folder: PickedFolder | null = null;
  name = '';
  private nameTouched = false;
  songs = 0;
  firstSong: { pathId: number; path: string; title: string } | null = null;
  playing: HTMLAudioElement | null = null;
  playFailed = false;
  libraries: SetupLibrary[] = [];
  private destroyed = false;
  private authSubscription?: Subscription;
  readonly form = this.fb.nonNullable.group({
    code: ['', [Validators.required, Validators.maxLength(128)]],
    username: ['', [Validators.required, Validators.pattern('[a-zA-Z0-9_.-]{3,40}')]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.minLength(12), Validators.maxLength(72)]],
    confirmation: ['', [Validators.required, Validators.maxLength(72)]]
  });
  readonly services: ServiceEntry[] = [
    { id: 'spotify', title: 'Spotify', icon: 'music_note', configured: false, state: '', busy: false,
      fields: [{ key: 'clientId', label: 'CLIENT_ID', value: '', visible: true }, { key: 'clientSecret', label: 'CLIENT_SECRET', value: '', visible: false }] },
    { id: 'youtube', title: 'YouTube', icon: 'play_circle', configured: false, state: '', busy: false,
      fields: [{ key: 'apiKey', label: 'API_KEY', value: '', visible: false }] },
    { id: 'acoustid', title: 'AcoustID', icon: 'fingerprint', configured: false, state: '', busy: false,
      fields: [{ key: 'acoustidApiKey', label: 'API_KEY', value: '', visible: false }] }
  ];

  constructor(private readonly fb: FormBuilder, private readonly setup: SetupService, public auth: AuthService,
              private readonly router: Router, private readonly translate: TranslateService, private readonly changeDetector: ChangeDetectorRef,
              private readonly appearance: ModernAppearanceService, private readonly host: ElementRef<HTMLElement>) {}

  @HostBinding('style.color-scheme') get scheme(): string { return this.appearance.themes.find(theme => theme.id === this.theme)?.dark === false ? 'light' : 'dark'; }
  @HostBinding('class') get themeClass(): string { return 'theme-' + this.theme; }

  t(key: string, params?: object): string { return this.translate.instant('SETUP.' + key, params); }
  async ngOnInit(): Promise<void> {
    this.theme = await firstValueFrom(this.appearance.theme$); this.pickInk(); this.refreshLights();
    this.authSubscription = this.auth.currentUser$.subscribe(() => {
      if (this.step >= 3 && !this.auth.isLoggedIn()) this.close();
    });
    try {
      const status = await firstValueFrom(this.setup.status());
      if (!status.required) {
        if (this.auth.isLoggedIn() && this.auth.isAdmin() && sessionStorage.getItem('everload_setup_step')) {
          this.go(Math.max(3, Math.min(5, Number(sessionStorage.getItem('everload_setup_step')) || 3)));
          await this.loadConfiguration();
        } else this.close();
      }
    } catch { this.error = 'LOAD_FAILED'; }
    finally { this.checking = false; }
  }
  ngOnDestroy(): void { this.destroyed = true; this.liftNeedle(); this.authSubscription?.unsubscribe(); this.clearSecrets(); }
  setLanguage(language: string): void {
    this.language = language; localStorage.setItem('language', language); this.translate.use(language);
    document.documentElement.lang = language;
  }
  setTheme(id: string): void { this.appearance.setTheme(id); this.theme = id; this.pickInk(); }
  /** Black or white over the accent colour of the theme, whichever reads better. */
  private pickInk(): void {
    setTimeout(() => {
      if (this.destroyed) return;
      const element = this.host.nativeElement;
      const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(getComputedStyle(element).getPropertyValue('--color-indigo-600').trim());
      const [r, g, b] = (hex ? hex.slice(1) : ['fa', 'bd', '2f']).map(part => {
        const value = Number.parseInt(part, 16) / 255;
        return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
      });
      element.style.setProperty('--accent-ink', .2126 * r + .7152 * g + .0722 * b > .2 ? '#17130d' : '#ffffff');
    });
  }
  lights: { name: string; on: boolean }[] = [];
  private refreshLights(): void { this.lights = this.services.map(service => ({ name: service.title, on: service.configured })); }
  get deckOwner(): string { return this.form.controls.username.value.trim() || this.auth.getCurrentUser()?.username || ''; }
  get deckDetail(): string {
    if (this.songs) return this.t('DECK_SONGS', { n: this.songs.toLocaleString(this.language) });
    return this.libraries[0]?.name.slice(0, 18) ?? '';
  }

  get passwordScore(): number {
    const value = this.form.controls.password.value;
    if (!value) return 0;
    if (value.length < 12) return 1;
    const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/].filter(kind => kind.test(value)).length;
    if (new Set(value).size < 6) return 1;
    return value.length >= 18 || (value.length >= 14 && kinds >= 3) ? 3 : 2;
  }
  suggestPassword(): void {
    const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const pick = () => { let n: number; do n = crypto.getRandomValues(new Uint8Array(1))[0]; while (n >= 216); return letters[n % letters.length]; };
    const password = Array.from({ length: 4 }, () => Array.from({ length: 5 }, pick).join('')).join('-');
    this.form.patchValue({ password, confirmation: password });
    this.showPassword = this.showConfirmation = this.suggested = true;
  }
  async copyCode(): Promise<void> {
    this.codeCopied = await copyText(this.codeCommand);
    setTimeout(() => this.codeCopied = false, 2000);
  }
  start(): void { this.go(2); }
  retry(): void { window.location.reload(); }
  go(step: number): void {
    if (step < 3 && this.step >= 3) return;
    this.error = ''; this.step = step; this.liftNeedle();
    if (step >= 3) sessionStorage.setItem('everload_setup_step', String(step));
    setTimeout(() => {
      if (!this.destroyed) {
        this.changeDetector.detectChanges();
        this.host.nativeElement.scrollTo?.(0, 0);
        this.stepTitle?.nativeElement.focus({ preventScroll: true });
      }
    });
  }
  fieldError(field: string): boolean {
    const control = this.form.get(field);
    return !!control && (this.attempted || control.touched) &&
      (control.invalid || (field === 'confirmation' && control.value !== this.form.controls.password.value));
  }
  async createAdmin(): Promise<void> {
    this.attempted = true;
    if (this.form.invalid || this.form.controls.password.value !== this.form.controls.confirmation.value || this.busy) return;
    this.busy = true; this.error = '';
    try {
      await firstValueFrom(this.auth.createAdministrator(this.form.getRawValue()));
      this.form.reset(); this.attempted = false; this.go(3);
      await this.loadConfiguration();
    } catch (error: any) {
      const code = error.error?.error;
      if (code === 'SETUP_CLOSED' || (error.status === 409 && !['SETUP_USERNAME', 'SETUP_EMAIL'].includes(code))) this.close();
      else this.error = ['SETUP_CODE', 'SETUP_USERNAME', 'SETUP_EMAIL', 'SETUP_PASSWORD'].includes(code) ? code : 'CREATE_FAILED';
    } finally { this.busy = false; }
  }
  private async loadConfiguration(): Promise<void> {
    try {
      const config = await firstValueFrom(this.setup.configuration());
      this.libraries = config.libraries;
      this.services.forEach(service => service.configured = config.services[service.id]);
      this.refreshLights();
    } catch { this.error = 'LOAD_FAILED'; }
  }
  onFolder(folder: PickedFolder): void {
    this.folder = folder; this.error = '';
    this.songs = folder.test?.songs ?? 0;
    if (!this.nameTouched) this.name = (folder.name || this.t('LIBRARY_DEFAULT')).slice(0, 100);
  }
  onName(): void { this.nameTouched = !!this.name.trim(); }
  async saveLibrary(): Promise<void> {
    const folder = this.folder, name = this.name.trim();
    if (this.busy || !folder?.readable || !name) return;
    if (this.libraries.some(library => library.name === name)) { this.error = 'LIBRARY_NAME_TAKEN'; return; }
    this.busy = true; this.error = '';
    try {
      const test = folder.test ?? await firstValueFrom(this.setup.testStorage(folder.path));
      if (test.problem) { this.error = 'LIBRARY_FAILED'; return; }
      const library = await firstValueFrom(this.setup.library(name, folder.path));
      this.libraries.push(library); this.songs = test.songs;
      if (test.sample) this.firstSong = { pathId: library.id, path: test.sample, title: this.songTitle(test.sample) };
      this.name = ''; this.nameTouched = false; this.folder = null; this.go(4);
    } catch { this.error = 'LIBRARY_FAILED'; }
    finally { this.busy = false; }
  }
  private songTitle(path: string): string {
    const file = path.split('/').pop() ?? path;
    return file.replace(/\.[^.]+$/, '').replace(/^(\d{1,3}\s*[-._]\s*|0\d\s+)/, '').replace(/_/g, ' ');
  }

  // ── The first song ────────────────────────────────────────────────────────

  async dropNeedle(): Promise<void> {
    const token = this.auth.getToken();
    if (!this.firstSong || !token || this.playing) return;
    this.playFailed = false;
    const audio = new Audio(this.setup.songUrl(this.firstSong.pathId, this.firstSong.path, token));
    audio.preservesPitch = false; audio.volume = .8;
    audio.onended = () => { if (this.playing === audio) this.playing = null; };
    this.playing = audio;
    try { await audio.play(); }
    catch { if (this.playing === audio) { this.playing = null; this.playFailed = true; } }
  }
  liftNeedle(): void { this.playing?.pause(); this.playing = null; }

  dirty(service: ServiceEntry): void { service.state = ''; }
  async saveService(service: ServiceEntry, verify = false): Promise<void> {
    if (service.busy) return;
    const values = Object.fromEntries(service.fields.map(field => [field.key, field.value.trim()]));
    const hasValues = Object.values(values).some(Boolean);
    if (hasValues && Object.values(values).some(value => !value)) { service.state = 'FIELDS'; return; }
    if (!hasValues && !service.configured) { service.state = 'FIELDS'; return; }
    service.busy = true; service.state = '';
    try {
      if (hasValues) {
        await firstValueFrom(this.setup.save(service.id, values));
        service.configured = true; this.refreshLights();
        service.fields.forEach(field => field.value = '');
      }
      service.state = 'saved';
      if (verify && service.id !== 'acoustid') service.state = (await firstValueFrom(this.setup.verify(service.id))).status;
    } catch { service.state = service.configured ? 'failed' : 'SAVE_FAILED'; }
    finally { service.busy = false; }
  }
  get serviceBusy(): boolean { return this.services.some(service => service.busy); }
  async finishServices(): Promise<void> {
    if (this.serviceBusy) return;
    for (const service of this.services) {
      if (service.fields.some(field => !!field.value.trim())) await this.saveService(service);
    }
    this.clearSecrets(); this.go(5); await this.loadConfiguration();
  }
  async summary(): Promise<void> { this.clearSecrets(); this.go(5); await this.loadConfiguration(); }
  private clearSecrets(): void { this.form.reset(); this.services.forEach(service => service.fields.forEach(field => field.value = '')); }
  close(): void { this.clearSecrets(); this.closed = true; this.error = ''; this.liftNeedle(); }
  enter(): void {
    this.liftNeedle();
    sessionStorage.removeItem('everload_setup_step');
    void this.router.navigateByUrl(this.auth.isLoggedIn() ? '/' : '/login');
  }
  @HostListener('window:storage', ['$event']) onStorage(event: StorageEvent): void {
    if (event.key !== 'auth_token' && event.key !== 'auth_user') return;
    if (this.step >= 3) this.close();
    else this.setup.status().subscribe({ next: status => { if (!status.required) this.close(); }, error: () => {} });
  }
}
