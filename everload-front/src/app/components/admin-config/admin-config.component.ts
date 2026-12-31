import { Component, OnInit, OnDestroy, ViewChild, ElementRef } from '@angular/core';
import { HttpClient, HttpEventType, HttpParams } from '@angular/common/http';
import { TranslateService } from '@ngx-translate/core';
import { NasService, NasPath } from '../../services/nas.service';
import { ApiBaseService } from '../../services/api-base.service';
import { AuthService } from '../../services/auth.service';
import type { PickedFolder } from '../folder-picker/folder-picker.component';
import { AndroidRelease, AndroidReleaseService } from '../../services/android-release.service';

// ── Sistema tab interfaces ─────────────────────────────────────────────────────

interface MaintenanceStatus {
  active: boolean;
  message: string;
}

interface BackupDto {
  name: string;
  sizeBytes: number;
  sizeFormatted: string;
  createdAt: string;
  type?: string;
  description?: string;
}

interface SystemInfoDto {
  appVersion: string;
  currentCommit?: string;
  javaVersion: string;
  uptimeSeconds: number;
  dbPath: string;
  dbSizeBytes: number;
  dbSizeFormatted: string;
}

interface AdminDashboardDto {
  totalUsers: number;
  activeUsers: number;
  pendingUsers: number;
  totalDownloads: number;
  downloadsToday: number;
  downloadsLast7Days: number;
  databaseSizeBytes: number;
  volumeTotalBytes: number;
  volumeUsableBytes: number;
  processCpuPercent: number | null;
  jvmHeapUsedBytes: number;
  jvmHeapMaxBytes: number;
  jvmHeapPercent: number;
  downloadsByDay: Array<{ day: string; count: number }>;
  recentDownloads: Array<{ title: string; platform: string; username: string; createdAt: string }>;
}

interface UpdateCheckDto {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
  releaseNotes: string;
  checkConfigured: boolean;
  error: string;
  currentCommit?: string;
  latestCommit?: string;
  commitMessage?: string;
  commitDate?: string;
  commitUrl?: string;
}

// ─────────────────────────────────────────────────────────────────────────────

interface AdminConfig {
  clientId: string;
  clientSecret: string;
  apiKey: string;
  acoustidApiKey: string;
  githubToken: string;
  authHeroImages: string;
}

interface DownloadHistoryDto {
  title: string;
  type: string;
  platform: string;
  username?: string;
  createdAt: string;
}

interface DownloadHistoryVm {
  titulo: string;
  tipo: string;
  plataforma: string;
  usuario: string;
  fecha: string;
}

interface UserDto {
  id: number;
  username: string;
  email: string;
  role: string;
  status: string;
  avatarUrl?: string;
  createdAt: string;
  online?: boolean;
  lastSeen?: string;
  showLastSeen?: boolean;
}

interface AdminChatGroup {
  id: number;
  name: string;
  description?: string;
  type: string;
  createdAt: string;
  memberCount: number;
  messageCount: number;
  createdByUsername?: string;
}

/** Every section, with the text of its title. */
const TAB_TITLES = {
  overview: 'ADMIN.DASHBOARD', users: 'ADMIN.TAB_USERS', chat: 'ADMIN.TAB_CHAT', nas: 'ADMIN.TAB_NAS', authHero: 'ADMIN.TAB_AUTH_HERO', app: 'ADMIN.TAB_APP',
  config: 'ADMIN.TAB_CONFIG', sistema: 'ADMIN.TAB_SYSTEM', history: 'ADMIN.TAB_HISTORY', logs: 'ADMIN.TAB_LOGS', audit: 'ADMIN.TAB_AUDIT'
} as const;
type AdminTab = keyof typeof TAB_TITLES;

@Component({
  selector: 'app-admin-config',
  templateUrl: './admin-config.component.html',
  styleUrls: ['./admin-config.component.css']
})
export class AdminConfigComponent implements OnInit, OnDestroy {

  activeTab: AdminTab = 'overview';
  readonly languages = [{ id: 'es', label: 'Español' }, { id: 'gl', label: 'Galego' }, { id: 'en', label: 'English' }];
  showKeys = false;
  dashboard: AdminDashboardDto | null = null;
  dashboardLoading = false;
  dashboardError = false;
  dashboardUpdatedAt: Date | null = null;

  private get BASE(): string {
    return this.apiBase.backendUrl;
  }

  readonly defaultAuthHeroImages: string[] = [];

  config: AdminConfig = {
    clientId: '',
    clientSecret: '',
    apiKey: '',
    acoustidApiKey: '',
    githubToken: '',
    authHeroImages: this.defaultAuthHeroImages.join('\n')
  };
  showGithubToken = false;
  availableAuthHeroImages: string[] = [];
  authHeroImageLoading = false;
  selectedAuthHeroSlot = 0;
  intervalId: any;
  dashboardRefreshInterval: any;
  mensaje = '';
  cargando = false;

  logs: string[] = [];
  filtroLog = '';
  @ViewChild('logContainer') logContainer!: ElementRef<HTMLDivElement>;

  historial: DownloadHistoryVm[] = [];
  mensajeLimpieza = '';
  mensajeVaciarHistorial = '';
  mensajeLogLimpio = '';

  apiEstados: { [key: string]: string } = {
    youtube: '⏳', spotify: '⏳', tiktok: '⏳', facebook: '⏳', instagram: '⏳'
  };

  // Gestión de usuarios
  pendingUsers: UserDto[] = [];
  activeUsers: UserDto[] = [];
  inactiveUsers: UserDto[] = [];
  userMsg = '';
  readonly roles = ['ADMIN', 'NAS_USER', 'BASIC_USER'];
  /** Least powerful first: it is the one already selected when a stranger asks for an account. */
  readonly newUserRoles = ['BASIC_USER', 'NAS_USER', 'ADMIN'];

  // NAS paths
  nasPaths: NasPath[] = [];
  newNasName = '';
  newNasPath = '';
  nasPicker = false;
  private pickedNasName = '';
  newNasDesc = '';
  nasMsg = '';

  themes = [
    { id: 'default', color: '#648cff' },
    { id: 'ocean',   color: '#52c9c2' },
    { id: 'forest',  color: '#d5ae67' },
    { id: 'sunset',  color: '#f08168' },
    { id: 'dark',    color: '#b28be8' }
  ];
  currentTheme = 'default';
  showThemePicker = false;

  // ── Limpieza ───────────────────────────────────────────────────────────────
  cleanupLoading: Record<string, boolean> = {};
  cleanupMsg:     Record<string, string>  = {};
  cleanupInfo:    Record<string, boolean> = {};
  cleanupDays:    Record<string, number>  = { history: 90, audit: 90 };

  androidRelease: AndroidRelease | null = null;
  androidVersionName = '';
  androidVersionCode = '';
  androidMinVersion = 'Android 8.0+';
  androidReleaseNotes = '';
  androidApkFile: File | null = null;
  androidUploading = false;
  androidUploadProgress = 0;
  androidMsg = '';

  constructor(
    private readonly http: HttpClient,
    readonly translate: TranslateService,
    private readonly nasService: NasService,
    private readonly apiBase: ApiBaseService,
    private readonly authService: AuthService,
    private readonly androidReleaseService: AndroidReleaseService
  ) {
    translate.setDefaultLang('gl');
    const savedLang = localStorage.getItem('language');
    if (savedLang) translate.use(savedLang);

    const savedTheme = localStorage.getItem('admin_theme');
    if (savedTheme) {
      this.currentTheme = savedTheme;
    }
  }

  get sectionTitle(): string { return TAB_TITLES[this.activeTab]; }

  /** The section stays in the address, so reloading the page does not go back to the summary. */
  openTab(tab: AdminTab): void {
    this.activeTab = tab;
    history.replaceState(history.state, '', tab === 'overview' ? location.pathname : `${location.pathname}?tab=${tab}`);
    switch (tab) {
      case 'authHero': this.loadAuthHeroImages(); break;
      case 'users': this.loadPendingUsers(); this.loadActiveUsers(); this.loadInactiveUsers(); break;
      case 'nas': this.loadNasPaths(); break;
      case 'logs': this.cargarLogs(); break;
      case 'history': this.cargarHistorial(); break;
      case 'chat': this.loadChatGroups(); break;
      case 'audit': this.loadAuditLogs(0); break;
      case 'app': this.loadAndroidRelease(); break;
      case 'sistema': this.onSistemaTab(); break;
    }
  }

  ngOnInit(): void {
    const requested = new URLSearchParams(location.search).get('tab');
    if (requested && Object.keys(TAB_TITLES).includes(requested) && requested !== 'overview') this.openTab(requested as AdminTab);
    this.loadDashboard();
    this.dashboardRefreshInterval = setInterval(() => this.loadDashboard(), 30_000);
    this.http.get<AdminConfig>(`${this.BASE}/api/admin/config`).subscribe({
      next: data => this.config = {
        ...this.config,
        ...data,
        authHeroImages: data.authHeroImages || this.defaultAuthHeroImages.join('\n')
      },
      error: () => this.mensaje = '❌ ' + this.translate.instant('ADMIN.FORM_LOAD_ERROR')
    });
    // Sólo carga config en init — el resto se carga al abrir cada tab
    this.intervalId = setInterval(() => {
      if (this.activeTab === 'logs') this.cargarLogs();
      if (this.activeTab === 'history') this.cargarHistorial();
    }, 10_000);
  }

  ngOnDestroy(): void {
    if (this.intervalId) { clearInterval(this.intervalId); this.intervalId = null; }
    if (this.dashboardRefreshInterval) { clearInterval(this.dashboardRefreshInterval); this.dashboardRefreshInterval = null; }
  }

  changeLanguage(lang: string) {
    this.translate.use(lang);
    localStorage.setItem('language', lang);
  }

  loadDashboard(): void {
    if (this.dashboardLoading) return;
    this.dashboardLoading = true;
    this.dashboardError = false;
    this.http.get<AdminDashboardDto>(`${this.BASE}/api/admin/dashboard`).subscribe({
      next: data => {
        this.dashboard = data;
        this.dashboardUpdatedAt = new Date();
        this.dashboardLoading = false;
      },
      error: () => {
        this.dashboardError = true;
        this.dashboardLoading = false;
      }
    });
  }

  dashboardBarHeight(count: number): number {
    const max = Math.max(1, ...(this.dashboard?.downloadsByDay || []).map(day => day.count));
    return Math.min(100, Math.max(count > 0 ? 8 : 2, Math.round(count * 100 / max)));
  }

  dashboardDayLabel(day: string): string {
    const [year, month, date] = day.split('-').map(Number);
    return new Date(year, month - 1, date).toLocaleDateString(undefined, { weekday: 'short' });
  }

  formatDashboardBytes(bytes: number): string {
    if (!bytes || bytes < 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / Math.pow(1024, unitIndex)).toFixed(unitIndex > 1 ? 1 : 0)} ${units[unitIndex]}`;
  }

  get dashboardVolumePercent(): number {
    if (!this.dashboard?.volumeTotalBytes) return 0;
    return Math.min(100, Math.max(0, (this.dashboard.volumeTotalBytes - this.dashboard.volumeUsableBytes) * 100 / this.dashboard.volumeTotalBytes));
  }

  toggleThemePicker() {
    this.showThemePicker = !this.showThemePicker;
  }

  applyTheme(themeId: string) {
    this.currentTheme = themeId;
    localStorage.setItem('admin_theme', themeId);
  }

  guardarCambios(): void {
    this.cargando = true;
    this.http.post(`${this.BASE}/api/admin/config`, this.config).subscribe({
      next: () => { this.mensaje = this.translate.instant('ADMIN.FORM_SAVE_SUCCESS'); this.cargando = false; },
      error: () => { this.mensaje = this.translate.instant('ADMIN.FORM_SAVE_ERROR'); this.cargando = false; }
    });
  }

  authHeroPreviewImages(): string[] {
    return this.getAuthHeroSlots();
  }

  getAuthHeroSlots(): string[] {
    const selected = this.getAuthHeroImageList();
    const base = selected.length ? selected : this.defaultAuthHeroImages;
    return Array.from({ length: 6 }, (_, index) => base[index] || '');
  }

  resetAuthHeroImages(): void {
    this.config.authHeroImages = this.defaultAuthHeroImages.join('\n');
    this.selectedAuthHeroSlot = 0;
  }

  loadAuthHeroImages(): void {
    this.authHeroImageLoading = true;
    this.http.get<{ images: string[] }>(`${this.BASE}/api/admin/config/avatar-images`).subscribe({
      next: response => {
        this.availableAuthHeroImages = this.uniqueAuthHeroImages([
          ...this.getAuthHeroSlots(),
          ...this.defaultAuthHeroImages,
          ...(response?.images || [])
        ]);
        this.authHeroImageLoading = false;
      },
      error: () => {
        this.availableAuthHeroImages = this.uniqueAuthHeroImages([
          ...this.getAuthHeroSlots(),
          ...this.defaultAuthHeroImages
        ]);
        this.authHeroImageLoading = false;
      }
    });
  }

  getAuthHeroImageList(): string[] {
    return (this.config.authHeroImages || '')
      .split(/\r?\n|\r|,/)
      .map(url => url.trim());
  }

  isAuthHeroImageSelected(image: string): boolean {
    return this.getAuthHeroSlots()[this.selectedAuthHeroSlot] === image;
  }

  selectAuthHeroSlot(index: number): void {
    this.selectedAuthHeroSlot = Math.max(0, Math.min(5, index));
  }

  setAuthHeroSlot(image: string): void {
    const slots = this.getAuthHeroSlots();
    slots[this.selectedAuthHeroSlot] = image;
    this.config.authHeroImages = slots.join('\n');
  }

  private uniqueAuthHeroImages(images: string[]): string[] {
    return Array.from(new Set(images.filter(Boolean)));
  }

  loadAndroidRelease(): void {
    this.androidMsg = '';
    this.androidReleaseService.getRelease().subscribe({
      next: release => {
        this.androidRelease = release;
        this.androidVersionName = release.versionName || this.androidVersionName;
        this.androidVersionCode = release.versionCode || this.androidVersionCode;
        this.androidMinVersion = release.minAndroidVersion || this.androidMinVersion || 'Android 8.0+';
        this.androidReleaseNotes = release.releaseNotes || this.androidReleaseNotes;
      },
      error: () => this.androidMsg = '❌ ' + this.translate.instant('ADMIN.APP_LOAD_ERROR')
    });
  }

  onAndroidApkSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    this.androidApkFile = file;
    if (file && !file.name.toLowerCase().endsWith('.apk')) {
      this.androidMsg = '❌ ' + this.translate.instant('ADMIN.APP_APK_ONLY');
      this.androidApkFile = null;
      input.value = '';
      return;
    }
    this.androidMsg = file ? this.translate.instant('ADMIN.APP_FILE_READY', { name: file.name }) : '';
  }

  uploadAndroidApk(): void {
    if (!this.androidApkFile) {
      this.androidMsg = '❌ ' + this.translate.instant('ADMIN.APP_SELECT_FILE');
      return;
    }
    const formData = new FormData();
    formData.append('file', this.androidApkFile);
    formData.append('versionName', this.androidVersionName || '');
    formData.append('versionCode', this.androidVersionCode || '');
    formData.append('minAndroidVersion', this.androidMinVersion || '');
    formData.append('releaseNotes', this.androidReleaseNotes || '');

    this.androidUploading = true;
    this.androidUploadProgress = 0;
    this.androidMsg = this.translate.instant('ADMIN.APP_UPLOADING');
    this.androidReleaseService.uploadRelease(formData).subscribe({
      next: event => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.androidUploadProgress = Math.round((event.loaded / event.total) * 100);
        }
        if (event.type === HttpEventType.Response) {
          this.androidRelease = event.body || null;
          this.androidUploading = false;
          this.androidUploadProgress = 100;
          this.androidApkFile = null;
          this.androidMsg = '✅ ' + this.translate.instant('ADMIN.APP_UPLOAD_SUCCESS');
        }
      },
      error: err => {
        this.androidUploading = false;
        this.androidMsg = '❌ ' + (err.error?.error || this.translate.instant('ADMIN.APP_UPLOAD_ERROR'));
      }
    });
  }

  deleteAndroidRelease(): void {
    if (!confirm(this.translate.instant('ADMIN.APP_DELETE_CONFIRM'))) return;
    this.androidReleaseService.deleteRelease().subscribe({
      next: () => {
        this.androidRelease = null;
        this.androidMsg = '✅ ' + this.translate.instant('ADMIN.APP_DELETE_SUCCESS');
        this.loadAndroidRelease();
      },
      error: () => this.androidMsg = '❌ ' + this.translate.instant('ADMIN.APP_DELETE_ERROR')
    });
  }

  actualizarYtDlp(): void {
    this.mensaje = this.translate.instant('ADMIN.YTDLP_UPDATING');
    this.cargando = true;
    this.http.post(`${this.BASE}/api/admin/update-yt-dlp`, null, { responseType: 'text' }).subscribe({
      next: (r) => { this.mensaje = '📦 ' + r; this.cargando = false; },
      error: (err) => { this.mensaje = '❌ ' + String(err?.error || 'Error').replace(/^❌\s*/, ''); this.cargando = false; }
    });
  }

  cargarLogs(): void {
    const params = new HttpParams().set('lines', '100').set('filter', this.filtroLog || '');
    this.http.get<string[]>(`${this.BASE}/api/admin/logs`, { params }).subscribe({
      next: data => {
        this.logs = data || [];
        setTimeout(() => {
          if (this.logContainer?.nativeElement) {
            const el = this.logContainer.nativeElement;
            el.scrollTop = el.scrollHeight;
          }
        }, 50);
      },
      error: () => this.logs = ['❌ ' + this.translate.instant('ADMIN.LOG_LOAD_ERROR')]
    });
  }

  cargarHistorial(): void {
    this.http.get<DownloadHistoryDto[]>(`${this.BASE}/api/admin/historial`).subscribe({
      next: data => {
        const list = Array.isArray(data) ? data : [];
        this.historial = list.map(d => ({
          titulo: d.title, tipo: d.type, plataforma: d.platform,
          usuario: d.username || '', fecha: d.createdAt
        }));
      },
      error: () => this.historial = [{ titulo: '❌ Error', tipo: '', plataforma: '', usuario: '', fecha: '' }]
    });
  }

  limpiarTemporales(): void {
    this.http.get(`${this.BASE}/api/admin/limpiarTemp`, { responseType: 'text' }).subscribe({
      next: (r) => { this.mensajeLimpieza = r; this.cargarHistorial(); },
      error: () => this.mensajeLimpieza = this.translate.instant('ADMIN.TEMP_CLEAN_ERROR')
    });
  }

  vaciarHistorial(): void {
    this.http.delete(`${this.BASE}/api/admin/historial/vaciar`, { responseType: 'text' }).subscribe({
      next: (r) => { this.mensajeVaciarHistorial = r; this.cargarHistorial(); },
      error: () => this.mensajeVaciarHistorial = this.translate.instant('ADMIN.HISTORY_CLEAR_ERROR')
    });
  }

  limpiarLog(): void {
    this.http.post(`${this.BASE}/api/admin/logs/clear`, null, { responseType: 'text' }).subscribe({
      next: (msg) => { this.mensajeLogLimpio = msg; this.cargarLogs(); },
      error: () => this.mensajeLogLimpio = this.translate.instant('ADMIN.LOG_CLEAR_ERROR')
    });
  }

  comprobarApis(): void {
    const endpoints: Record<string, string> = {
      youtube: `${this.BASE}/api/admin/test-api/youtube`,
      spotify: `${this.BASE}/api/admin/test-api/spotify`,
      tiktok: `${this.BASE}/api/admin/test-api/tiktok`,
      facebook: `${this.BASE}/api/admin/test-api/facebook`,
      instagram: `${this.BASE}/api/admin/test-api/instagram`
    };
    for (const [clave, url] of Object.entries(endpoints)) {
      this.http.get<any>(url).subscribe({
        next: (r) => {
          const statusKey = r?.status === 'ok' ? 'API_OK' : 'API_ERROR';
          this.apiEstados[clave] = this.translate.instant(statusKey, { platform: r?.platform || clave });
        },
        error: () => this.apiEstados[clave] = this.translate.instant('API_ERROR', { platform: clave })
      });
    }
  }

  // ── Gestión de usuarios ────────────────────────────────────────────────────

  loadPendingUsers(): void {
    this.http.get<UserDto[]>(`${this.BASE}/api/admin/users/pending`).subscribe({
      next: data => this.pendingUsers = data,
      error: () => {}
    });
  }

  loadActiveUsers(): void {
    this.http.get<UserDto[]>(`${this.BASE}/api/admin/users/active`).subscribe({
      next: data => this.activeUsers = data,
      error: () => {}
    });
  }

  loadInactiveUsers(): void {
    this.http.get<UserDto[]>(`${this.BASE}/api/admin/users`).subscribe({
      next: users => this.inactiveUsers = users.filter(user => user.status === 'REJECTED'),
      error: () => {}
    });
  }

  reactivateUser(user: UserDto): void {
    this.http.put(`${this.BASE}/api/admin/users/${user.id}`, { role: user.role, status: 'ACTIVE' }).subscribe({
      next: () => {
        this.userMsg = this.translate.instant('ADMIN.USER_REACTIVATED', { username: user.username });
        this.loadPendingUsers();
        this.loadActiveUsers();
        this.loadInactiveUsers();
      },
      error: () => this.userMsg = '❌ ' + this.translate.instant('ADMIN.USER_REACTIVATE_ERROR')
    });
  }

  approveUser(user: UserDto, role: string): void {
    if (role === 'ADMIN' && !confirm(this.translate.instant('ADMIN.CONFIRM_ADMIN', { username: user.username }))) return;
    this.http.put(`${this.BASE}/api/admin/users/${user.id}`, { role, status: 'ACTIVE' }).subscribe({
      next: () => {
        this.userMsg = this.translate.instant('ADMIN.USER_APPROVED', { username: user.username, role });
        this.loadPendingUsers();
        this.loadActiveUsers();
        this.loadDashboard();
      },
      error: () => this.userMsg = '❌ ' + this.translate.instant('ADMIN.USER_APPROVE_ERROR')
    });
  }

  rejectUser(user: UserDto): void {
    this.http.put(`${this.BASE}/api/admin/users/${user.id}`, { status: 'REJECTED' }).subscribe({
      next: () => {
        this.userMsg = this.translate.instant('ADMIN.USER_REJECTED', { username: user.username });
        this.loadPendingUsers();
        this.loadInactiveUsers();
      },
      error: () => this.userMsg = '❌ ' + this.translate.instant('ADMIN.USER_REJECT_ERROR')
    });
  }

  changeRole(user: UserDto, role: string): void {
    this.http.put(`${this.BASE}/api/admin/users/${user.id}`, { role }).subscribe({
      next: () => {
        this.userMsg = this.translate.instant('ADMIN.ROLE_CHANGED', { username: user.username, role });
        user.role = role;
        const current = this.authService.getCurrentUser();
        if (current?.username === user.username) {
          this.authService.updateStoredUser({ role: role as 'ADMIN' | 'NAS_USER' | 'BASIC_USER' });
        }
      },
      error: () => this.userMsg = '❌ ' + this.translate.instant('ADMIN.USER_ROLE_ERROR')
    });
  }

  revokeUser(user: UserDto): void {
    if (!confirm(`¿Revocar acceso de ${user.username}?`)) return;
    this.http.post(`${this.BASE}/api/admin/users/${user.id}/revoke`, null).subscribe({
      next: () => {
        this.userMsg = this.translate.instant('ADMIN.USER_REVOKED', { username: user.username });
        this.loadActiveUsers();
        this.loadInactiveUsers();
      },
      error: () => this.userMsg = '❌ ' + this.translate.instant('ADMIN.USER_REVOKE_ERROR')
    });
  }

  deleteUser(user: UserDto): void {
    if (!confirm(`¿Eliminar usuario ${user.username}?`)) return;
    this.http.delete(`${this.BASE}/api/admin/users/${user.id}`).subscribe({
      next: () => {
        this.userMsg = this.translate.instant('ADMIN.USER_DELETED_SUCCESS', { username: user.username });
        this.loadPendingUsers();
        this.loadActiveUsers();
        this.loadInactiveUsers();
      },
      error: () => this.userMsg = '❌ ' + this.translate.instant('ADMIN.USER_DELETE_ERROR')
    });
  }

  // ── NAS Paths ──────────────────────────────────────────────────────────────

  loadNasPaths(): void {
    this.nasService.getPaths().subscribe({
      next: paths => this.nasPaths = paths,
      error: () => {}
    });
  }

  onNasFolder(folder: PickedFolder): void {
    this.newNasPath = folder.path;
    if (!this.newNasName || this.newNasName === this.pickedNasName) this.newNasName = this.pickedNasName = folder.name;
  }

  addNasPath(): void {
    if (!this.newNasName) {
      this.nasMsg = '❌ El nombre es obligatorio';
      return;
    }
    this.nasService.createPath({
      name: this.newNasName,
      path: this.newNasPath || '.',
      description: this.newNasDesc
    }).subscribe({
      next: () => {
        this.nasMsg = this.translate.instant('ADMIN.NAS_PATH_ADDED');
        this.newNasName = '';
        this.newNasPath = '';
        this.newNasDesc = '';
        this.nasPicker = false;
        this.loadNasPaths();
      },
      error: (err) => this.nasMsg = '❌ ' + (err.error?.error || this.translate.instant('ADMIN.NAS_ERROR_ADD'))
    });
  }

  removeNasPath(id: number): void {
    if (!confirm('¿Eliminar esta ruta NAS?')) return;
    this.nasService.deletePath(id).subscribe({
      next: () => { this.nasMsg = this.translate.instant('ADMIN.NAS_PATH_DELETED'); this.loadNasPaths(); },
      error: () => this.nasMsg = '❌ ' + this.translate.instant('ADMIN.NAS_ERROR_DELETE')
    });
  }

  // ── Moderación de chat ────────────────────────────────────────────────────

  chatGroups: AdminChatGroup[] = [];
  chatGroupSearch = '';
  chatMsg = '';

  loadChatGroups(): void {
    this.http.get<AdminChatGroup[]>(`${this.BASE}/api/admin/chat/groups`).subscribe({
      next: data => this.chatGroups = [...data].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      error: () => this.chatMsg = '❌ ' + this.translate.instant('ADMIN.CHAT_ERROR_LOAD')
    });
  }

  deleteChatGroup(group: AdminChatGroup, event: Event): void {
    event.stopPropagation();
    if (group.type === 'ANNOUNCEMENT') return;
    if (!confirm(this.translate.instant('ADMIN.CHAT_CONFIRM_DELETE_GROUP', { name: group.name }))) return;
    this.http.delete(`${this.BASE}/api/admin/chat/groups/${group.id}`).subscribe({
      next: () => {
        this.chatMsg = '✅ ' + this.translate.instant('ADMIN.CHAT_GROUP_DELETED', { name: group.name });
        this.loadChatGroups();
      },
      error: () => this.chatMsg = '❌ ' + this.translate.instant('ADMIN.CHAT_ERROR_DELETE_GROUP')
    });
  }

  clearChatGroupMessages(group: AdminChatGroup): void {
    if (!confirm(this.translate.instant('ADMIN.CHAT_CONFIRM_CLEAR_GROUP', { name: group.name }))) return;
    this.http.delete(`${this.BASE}/api/admin/chat/groups/${group.id}/messages`).subscribe({
      next: () => {
        group.messageCount = 0;
        this.chatMsg = '✅ ' + this.translate.instant('ADMIN.CHAT_GROUP_CLEARED', { name: group.name });
      },
      error: () => this.chatMsg = '❌ ' + this.translate.instant('ADMIN.CHAT_ERROR_CLEAR_GROUP')
    });
  }

  getGroupTypeBadge(type: string): string {
    if (type === 'PRIVATE') return '👤';
    if (type === 'ANNOUNCEMENT') return '📢';
    return '👥';
  }

  get filteredChatGroups(): AdminChatGroup[] {
    if (!this.chatGroupSearch.trim()) return this.chatGroups;
    const q = this.chatGroupSearch.toLowerCase();
    return this.chatGroups.filter(g =>
      g.name.toLowerCase().includes(q) ||
      g.type.toLowerCase().includes(q) ||
      (g.createdByUsername ?? '').toLowerCase().includes(q)
    );
  }

  // ── Audit Log ─────────────────────────────────────────────────────────────

  auditLogs: any[] = [];
  auditPage = 0;
  auditTotalPages = 0;
  auditTotalElements = 0;
  auditSearch = '';
  auditLoading = false;
  auditClearing = false;
  auditMessage = '';
  auditMessageError = false;
  readonly AUDIT_PAGE_SIZE = 50;

  loadAuditLogs(page = 0): void {
    this.auditLoading = true;
    this.auditMessage = '';
    let url = `${this.BASE}/api/admin/audit?page=${page}&size=${this.AUDIT_PAGE_SIZE}`;
    if (this.auditSearch.trim()) url += `&search=${encodeURIComponent(this.auditSearch.trim())}`;
    this.http.get<any>(url).subscribe({
      next: data => {
        this.auditLogs = data.content || [];
        this.auditPage = data.number ?? 0;
        this.auditTotalPages = data.totalPages ?? 0;
        this.auditTotalElements = data.totalElements ?? 0;
        this.auditLoading = false;
      },
      error: () => { this.auditLoading = false; }
    });
  }

  clearAuditLogs(): void {
    const confirmed = window.confirm(this.translate.instant('ADMIN.AUDIT_CLEAR_CONFIRM'));
    if (!confirmed) return;

    this.auditClearing = true;
    this.auditMessage = '';
    this.http.delete<{ deleted: number }>(`${this.BASE}/api/admin/audit`).subscribe({
      next: response => {
        const deleted = response?.deleted ?? 0;
        this.auditLogs = [];
        this.auditPage = 0;
        this.auditTotalPages = 0;
        this.auditTotalElements = 0;
        this.auditSearch = '';
        this.auditMessageError = false;
        this.auditMessage = this.translate.instant('ADMIN.AUDIT_CLEAR_SUCCESS', { count: deleted });
        this.auditClearing = false;
      },
      error: () => {
        this.auditMessageError = true;
        this.auditMessage = this.translate.instant('ADMIN.AUDIT_CLEAR_ERROR');
        this.auditClearing = false;
      }
    });
  }

  auditNextPage(): void {
    if (this.auditPage < this.auditTotalPages - 1) this.loadAuditLogs(this.auditPage + 1);
  }

  auditPrevPage(): void {
    if (this.auditPage > 0) this.loadAuditLogs(this.auditPage - 1);
  }

  onAuditSearchChange(): void {
    this.loadAuditLogs(0);
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  getFullAvatarUrl(url: string | null): string {
    if (!url) return '';
    return url.startsWith('http') ? url : `${this.BASE}${url}`;
  }

  formatLastSeen(dateStr?: string): string {
    if (!dateStr) return '—';
    const date = new Date(dateStr);
    const diff = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diff < 60) return this.translate.instant('ADMIN.LAST_SEEN_MOMENT');
    if (diff < 3600) return this.translate.instant('ADMIN.LAST_SEEN_MIN', { count: Math.floor(diff / 60) });
    if (diff < 86400) return this.translate.instant('ADMIN.LAST_SEEN_HOUR', { count: Math.floor(diff / 3600) });
    return date.toLocaleDateString(this.translate.currentLang === 'es' ? 'es-ES' : (this.translate.currentLang === 'gl' ? 'gl-ES' : 'en-GB'), 
      { day: '2-digit', month: 'short', year: '2-digit' });
  }

  getIconPath(plataforma: string): string {
    const rutas: Record<string, string> = {
      YouTube: '/assets/youtube-icon-logo-719479.png',
      Twitter: '/assets/twitter-icon.png',
      Facebook: '/assets/fb sin fondo.png',
      Instagram: '/assets/instagram-icon.png',
      Spotify: '/assets/Spotify.png',
      TikTok: '/assets/tiktok_logo.png'
    };
    return rutas[plataforma] || '';
  }

  trackByHistorial(_index: number, item: DownloadHistoryVm) {
    return `${item.titulo}-${item.fecha}`;
  }

  // ══ TAB: SISTEMA ═════════════════════════════════════════════════════════════

  // ── Maintenance ───────────────────────────────────────────────────────────────
  maintenance: MaintenanceStatus = { active: false, message: '' };
  maintenanceNewMessage = '';
  maintenanceLoading = false;
  maintenanceMsg = '';

  loadMaintenance(): void {
    this.http.get<MaintenanceStatus>(`${this.BASE}/api/admin/maintenance`).subscribe({
      next: data => {
        this.maintenance = data;
        this.maintenanceNewMessage = data.message;
      },
      error: () => {}
    });
  }

  toggleMaintenance(): void {
    this.maintenanceLoading = true;
    this.maintenanceMsg = '';
    const newActive = !this.maintenance.active;
    this.http.put<MaintenanceStatus>(`${this.BASE}/api/admin/maintenance`, {
      active: newActive,
      message: this.maintenanceNewMessage || this.maintenance.message
    }).subscribe({
      next: data => {
        this.maintenance = data;
        this.maintenanceNewMessage = data.message;
        this.maintenanceLoading = false;
        this.maintenanceMsg = newActive
          ? this.translate.instant('ADMIN.MAINTENANCE_TOGGLE_ON')
          : this.translate.instant('ADMIN.MAINTENANCE_TOGGLE_OFF');
      },
      error: () => {
        this.maintenanceLoading = false;
        this.maintenanceMsg = this.translate.instant('ADMIN.MAINTENANCE_TOGGLE_ERROR');
      }
    });
  }

  saveMaintenance(): void {
    this.maintenanceLoading = true;
    this.maintenanceMsg = '';
    this.http.put<MaintenanceStatus>(`${this.BASE}/api/admin/maintenance`, {
      active: this.maintenance.active,
      message: this.maintenanceNewMessage
    }).subscribe({
      next: data => {
        this.maintenance = data;
        this.maintenanceLoading = false;
        this.maintenanceMsg = this.translate.instant('ADMIN.MAINTENANCE_SAVE_SUCCESS');
      },
      error: () => {
        this.maintenanceLoading = false;
        this.maintenanceMsg = this.translate.instant('ADMIN.MAINTENANCE_SAVE_ERROR');
      }
    });
  }

  // ── Backup ────────────────────────────────────────────────────────────────────
  backups: BackupDto[] = [];
  backupLoading = false;
  backupMsg = '';
  backupConfig = { retention: 10 };
  confirmRestoreBackup: BackupDto | null = null;
  confirmDeleteBackup: BackupDto | null = null;

  loadBackups(): void {
    this.backupLoading = true;
    this.http.get<BackupDto[]>(`${this.BASE}/api/admin/backup`).subscribe({
      next: data => { this.backups = data; this.backupLoading = false; },
      error: () => { this.backupLoading = false; this.backupMsg = this.translate.instant('ADMIN.BACKUP_LOAD_ERROR'); }
    });
  }

  loadBackupConfig(): void {
    this.http.get<any>(`${this.BASE}/api/admin/backup/config`).subscribe({
      next: data => this.backupConfig = data,
      error: () => {}
    });
  }

  createBackup(type: 'QUICK' | 'COMPLETE_APP' | 'COMPLETE_TOTAL' = 'QUICK'): void {
    this.backupLoading = true;
    this.backupMsg = this.translate.instant('ADMIN.BACKUP_CREATING');
    this.http.post<BackupDto>(`${this.BASE}/api/admin/backup`, { type }).subscribe({
      next: data => {
        this.backupLoading = false;
        this.backupMsg = this.translate.instant('ADMIN.BACKUP_CREATED', { name: data.name, size: data.sizeFormatted });
        this.loadBackups();
      },
      error: (err) => {
        this.backupLoading = false;
        this.backupMsg = '❌ ' + (err?.error?.error || this.translate.instant('ADMIN.BACKUP_CREATE_ERROR'));
      }
    });
  }

  getBackupTypeLabel(type?: string): string {
    return this.translate.instant(`ADMIN.BACKUP_TYPE_${type || 'LEGACY_DATABASE'}`);
  }

  confirmRestore(backup: BackupDto): void {
    this.confirmRestoreBackup = backup;
  }

  restoreBackup(): void {
    if (!this.confirmRestoreBackup) return;
    const filename = this.confirmRestoreBackup.name;
    this.confirmRestoreBackup = null;
    this.backupLoading = true;
    this.backupMsg = '⏳ Restaurando base de datos...';

    this.http.post<any>(`${this.BASE}/api/admin/backup/restore`, { filename }).subscribe({
      next: (res) => {
        this.backupLoading = false;
        this.backupMsg = res.message || this.translate.instant('ADMIN.BACKUP_RESTORED');
        this.loadBackups();
      },
      error: (err) => {
        this.backupLoading = false;
        this.backupMsg = '❌ ' + (err?.error?.error || this.translate.instant('ADMIN.BACKUP_RESTORE_ERROR'));
      }
    });
  }

  confirmDelete(backup: BackupDto): void {
    this.confirmDeleteBackup = backup;
  }

  deleteBackup(): void {
    if (!this.confirmDeleteBackup) return;
    const filename = this.confirmDeleteBackup.name;
    this.confirmDeleteBackup = null;
    this.http.delete<any>(`${this.BASE}/api/admin/backup/${encodeURIComponent(filename)}`).subscribe({
      next: () => {
        this.backupMsg = this.translate.instant('ADMIN.BACKUP_DELETED', { filename });
        this.loadBackups();
      },
      error: () => this.backupMsg = '❌ ' + this.translate.instant('ADMIN.BACKUP_DELETE_ERROR')
    });
  }

  saveBackupConfig(): void {
    this.http.put<any>(`${this.BASE}/api/admin/backup/config`, this.backupConfig).subscribe({
      next: () => this.backupMsg = this.translate.instant('ADMIN.BACKUP_CONFIG_SUCCESS'),
      error: () => this.backupMsg = this.translate.instant('ADMIN.BACKUP_CONFIG_ERROR')
    });
  }

  // ── System info & Update ──────────────────────────────────────────────────────
  systemInfo: SystemInfoDto | null = null;
  updateCheck: UpdateCheckDto | null = null;
  systemLoading = false;
  systemMsg = '';
  prepareUpdateMsg = '';
  prepareUpdateLoading = false;
  warnMaintenanceLoading = false;
  prepareUpdateHasError = false;

  loadSystemInfo(): void {
    this.systemLoading = true;
    this.http.get<SystemInfoDto>(`${this.BASE}/api/admin/system/info`).subscribe({
      next: data => { this.systemInfo = data; this.systemLoading = false; },
      error: () => { this.systemLoading = false; }
    });
  }

  checkUpdate(): void {
    this.systemLoading = true;
    this.updateCheck = null;
    this.systemMsg = this.translate.instant('ADMIN.UPDATE_SEARCHING_LONG');
    this.http.get<UpdateCheckDto>(`${this.BASE}/api/admin/system/check-update`).subscribe({
      next: data => {
        this.updateCheck = data;
        this.systemLoading = false;
        if (!data.checkConfigured) {
          this.systemMsg = this.translate.instant('ADMIN.UPDATE_NOT_CONFIGURED');
        } else if (data.error) {
          this.systemMsg = '❌ ' + this.translate.instant('ADMIN.UPDATE_ERROR', { error: data.error });
        } else if (data.updateAvailable) {
          this.systemMsg = this.translate.instant('ADMIN.UPDATE_AVAILABLE', { version: data.latestVersion });
        } else {
          this.systemMsg = this.translate.instant('ADMIN.UPDATE_UP_TO_DATE_VER', { version: data.currentVersion });
        }
      },
      error: () => {
        this.systemLoading = false;
        this.systemMsg = '❌ ' + this.translate.instant('ADMIN.UPDATE_CONNECT_ERROR');
      }
    });
  }

  warnMaintenance(): void {
    if (this.warnMaintenanceLoading || this.prepareUpdateLoading) return;
    this.warnMaintenanceLoading = true;
    this.prepareUpdateHasError = false;
    this.prepareUpdateMsg = '';
    this.http.post<any>(`${this.BASE}/api/admin/system/warn-maintenance`, {}).subscribe({
      next: () => {
        this.warnMaintenanceLoading = false;
        this.prepareUpdateMsg = this.translate.instant('ADMIN.MAINTENANCE_NOTICE_SENT');
      },
      error: () => {
        this.warnMaintenanceLoading = false;
        this.prepareUpdateHasError = true;
        this.prepareUpdateMsg = '❌ ' + this.translate.instant('ADMIN.WARN_MAINTENANCE_ERROR');
      }
    });
  }

  prepareUpdate(): void {
    if (this.prepareUpdateLoading || this.warnMaintenanceLoading) return;
    this.prepareUpdateHasError = false;
    this.prepareUpdateLoading = true;
    this.prepareUpdateMsg = this.translate.instant('ADMIN.UPDATE_PREPARING_LONG');
    this.http.post<any>(`${this.BASE}/api/admin/system/prepare-update`, {
      message: 'La aplicación se está actualizando. Vuelve en unos minutos.'
    }).subscribe({
      next: (res) => {
        this.prepareUpdateLoading = false;
        this.prepareUpdateHasError = res.success === false;
        this.prepareUpdateMsg = res.message;
        this.loadMaintenance();
        this.loadBackups();
      },
      error: (err) => {
        this.prepareUpdateLoading = false;
        this.prepareUpdateHasError = true;
        this.prepareUpdateMsg = '❌ ' + (err?.error?.error || err?.error?.message || this.translate.instant('ADMIN.UPDATE_PREPARING_ERROR'));
        this.loadMaintenance();
        this.loadBackups();
      }
    });
  }

  formatUptime(seconds: number): string {
    if (!seconds) return '—';
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m ${seconds % 60}s`;
  }

  onSistemaTab(): void {
    this.loadMaintenance();
    this.loadBackups();
    this.loadBackupConfig();
    this.loadSystemInfo();
  }

  // ── Limpieza ────────────────────────────────────────────────────────────────

  toggleCleanupInfo(key: string): void {
    this.cleanupInfo[key] = !this.cleanupInfo[key];
  }

  runCleanup(key: string, params?: Record<string, string>): void {
    this.cleanupLoading[key] = true;
    this.cleanupMsg[key] = '';
    let url = `${this.BASE}/api/admin/cleanup/${key}`;
    if (params) {
      const q = new URLSearchParams(params).toString();
      url += '?' + q;
    }
    this.http.post<any>(url, {}).subscribe({
      next: (res) => {
        this.cleanupLoading[key] = false;
        if (res.artistImageCacheCleared !== undefined) {
          this.cleanupMsg[key] = `✅ Imágenes: ${res.artistImageCacheCleared} entradas, directorios: ${res.directoryListingCacheCleared} entradas vaciadas de memoria.`;
        } else if (res.historyRemoved !== undefined) {
          this.cleanupMsg[key] = `✅ Historial: ${res.historyRemoved} de ${res.historyTotal} entradas eliminadas. Favoritos: ${res.favoritesRemoved} de ${res.favoritesTotal} eliminados.`;
        } else if (res.removed !== undefined) {
          let msg = `✅ ${res.removed} registro${res.removed !== 1 ? 's' : ''} eliminado${res.removed !== 1 ? 's' : ''}` +
            (res.total !== undefined ? ` de ${res.total}` : '') + '.';
          if (res.imagesRemoved !== undefined) {
            msg += ` ${res.imagesRemoved} ${res.imagesRemoved !== 1 ? 'imágenes' : 'imagen'} de artista borrada${res.imagesRemoved !== 1 ? 's' : ''} del servidor.`;
          }
          this.cleanupMsg[key] = msg;
        } else {
          this.cleanupMsg[key] = '✅ Completado.';
        }
      },
      error: () => {
        this.cleanupLoading[key] = false;
        this.cleanupMsg[key] = '❌ Error al ejecutar la limpieza.';
      }
    });
  }
}
