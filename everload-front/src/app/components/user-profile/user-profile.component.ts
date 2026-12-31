import { Component, OnInit, OnDestroy, ViewChild, ElementRef } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../services/auth.service';
import { ApiBaseService } from '../../services/api-base.service';
import { TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { FloatingPlayerStyle, PlayerPreferencesService } from '../../services/player-preferences.service';
import { MusicService, PlayerState } from '../../services/music.service';
import { isQuiet, NoticePreferences, playNoticeSound, readNotices, saveNotices } from '../../services/notice-preferences';
import { CHAT_COLORS, chatColor } from '../chat/chat-look';
import { readDevice } from './device-name';

type Section = 'cuenta' | 'aspecto' | 'reproduccion' | 'notificaciones' | 'privacidad' | 'seguridad';
interface AccountSession { id: number; device: string | null; createdAt: string; lastUsedAt: string; current: boolean; }

interface ProfileData {
  id: number;
  username: string;
  email: string;
  role: string;
  status: string;
  avatarUrl?: string;
  showLastSeen?: boolean;
  lastSeen?: string;
  createdAt?: string;
  floatingPlayerStyle?: FloatingPlayerStyle | null;
}

interface UpdateProfileResponse {
  user: ProfileData;
  newToken: string;
}

@Component({
  selector: 'app-user-profile',
  templateUrl: './user-profile.component.html',
  styleUrls: ['./user-profile.component.css']
})
export class UserProfileComponent implements OnInit, OnDestroy {

  @ViewChild('avatarInput') avatarInput!: ElementRef<HTMLInputElement>;

  private get BASE(): string {
    return this.apiBase.backendUrl;
  }

  profile: ProfileData | null = null;

  // Edición de datos
  editUsername = '';
  editEmail = '';
  profileMsg = '';
  profileError = '';
  savingProfile = false;

  // Cambio de contraseña
  currentPassword = '';
  newPassword = '';
  confirmPassword = '';
  passwordMsg = '';
  passwordError = '';
  savingPassword = false;

  showLastSeen = true;
  savingPrivacy = false;

  // Avatar
  avatarLoading = false;
  avatarError = '';

  readonly SECTIONS: { id: Section; icon: string; label: string }[] = [
    { id: 'cuenta', icon: 'person_outline', label: 'PROFILE.ACCOUNT' },
    { id: 'aspecto', icon: 'palette', label: 'PROFILE.APPEARANCE' },
    { id: 'reproduccion', icon: 'music_note', label: 'PROFILE.PLAYBACK' },
    { id: 'notificaciones', icon: 'notifications_none', label: 'PROFILE.NOTICES' },
    { id: 'privacidad', icon: 'lock_outline', label: 'PROFILE.PRIVACY' },
    { id: 'seguridad', icon: 'verified_user', label: 'PROFILE.SECURITY' }
  ];
  readonly LANGUAGES = [{ code: 'es', label: 'Español' }, { code: 'gl', label: 'Galego' }, { code: 'en', label: 'English' }];
  readonly COLORS = CHAT_COLORS;
  readonly NOTICES: { key: 'chat' | 'rooms' | 'sound' | 'quiet'; label: string }[] = [
    { key: 'chat', label: 'PROFILE.NOTICE_CHAT' }, { key: 'rooms', label: 'PROFILE.NOTICE_ROOMS' },
    { key: 'sound', label: 'PROFILE.NOTICE_SOUND' }, { key: 'quiet', label: 'PROFILE.QUIET' }
  ];

  activeSection: Section = 'cuenta';
  editing = false;
  language = localStorage.getItem('language') || 'es';
  color = chatColor(localStorage.getItem('chat_theme'));
  notices: NoticePreferences = readNotices();
  sessions: AccountSession[] | null = null;
  sessionsError = false;
  closing = false;
  playerStyle: FloatingPlayerStyle = 'island';
  savingPlayback = false;
  playbackError = '';
  privacyError = '';
  state: PlayerState | null = null;
  coverFailed = false;
  private readonly subscriptions = new Subscription();

  constructor(
    private readonly http: HttpClient,
    public authService: AuthService,
    private readonly apiBase: ApiBaseService,
    private readonly translate: TranslateService,
    public playerPreferences: PlayerPreferencesService,
    public musicService: MusicService
  ) {}

  ngOnInit(): void {
    this.loadProfile();
    this.loadSessions();
    this.subscriptions.add(this.musicService.mainPlayer.state$.subscribe(state => {
      if (state.currentTrack?.path !== this.state?.currentTrack?.path || state.pathId !== this.state?.pathId) this.coverFailed = false;
      this.state = state;
    }));
  }

  ngOnDestroy(): void { this.subscriptions.unsubscribe(); }

  loadProfile(): void {
    this.subscriptions.add(this.http.get<ProfileData>(`${this.BASE}/api/user/profile`).subscribe({
      next: data => {
        this.profile = data;
        this.editUsername = data.username;
        this.editEmail = data.email;
        this.showLastSeen = data.showLastSeen !== false; // default true
        this.playerPreferences.accept(data.floatingPlayerStyle);
        this.playerStyle = this.playerPreferences.style$.value || 'island';
      },
      error: () => this.profileError = this.translate.instant('PROFILE.ERROR_LOAD')
    }));
  }

  /** Iniciales para el avatar cuando no hay foto. */
  get initials(): string {
    const name = (this.profile?.username || '').trim();
    if (!name) return '?';
    const parts = name.split(/[\s_.-]+/).filter(Boolean);
    const chars = parts.length >= 2 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
    return chars.toUpperCase();
  }

  open(section: Section): void {
    this.activeSection = section;
    this.editing = false;
  }

  get roleLabel(): string {
    const roles: Record<string, string> = { ADMIN: 'PROFILE.ROLE_ADMIN', NAS_USER: 'PROFILE.ROLE_NAS' };
    return roles[this.profile?.role ?? ''] ?? 'PROFILE.ROLE_BASIC';
  }

  get since(): string {
    const date = new Date(this.profile?.createdAt ?? '');
    return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(this.language, { month: 'long', year: 'numeric' }).format(date);
  }

  edit(): void {
    this.editing = !this.editing;
    this.editUsername = this.profile?.username ?? '';
    this.editEmail = this.profile?.email ?? '';
    this.profileMsg = this.profileError = '';
  }

  setLanguage(code: string): void {
    this.language = code;
    localStorage.setItem('language', code);
    this.translate.use(code);
  }

  setColor(id: string): void {
    this.color = chatColor(id);
    localStorage.setItem('chat_theme', id);
  }

  toggleNotice(key: keyof NoticePreferences, on: boolean): void { this.setNotice({ [key]: on }); }

  setNotice(change: Partial<NoticePreferences>): void {
    this.notices = { ...this.notices, ...change };
    saveNotices(this.notices);
    if (change.sound && !isQuiet(this.notices)) playNoticeSound();
  }

  loadSessions(): void {
    this.subscriptions.add(this.http.get<AccountSession[]>(`${this.BASE}/api/user/profile/sessions`).subscribe({
      next: list => { this.sessions = [...list].sort((a, b) => Number(b.current) - Number(a.current)); },
      error: () => { this.sessions = []; this.sessionsError = true; }
    }));
  }

  get hasOthers(): boolean { return !!this.sessions?.some(one => !one.current); }

  /** One of them, or all except this one. */
  closeSession(one?: AccountSession): void {
    if (this.closing) return;
    this.closing = true;
    this.sessionsError = false;
    this.http.delete(`${this.BASE}/api/user/profile/sessions${one ? '/' + one.id : ''}`).subscribe({
      next: () => { this.sessions = this.sessions?.filter(other => one ? other !== one : other.current) ?? null; this.closing = false; },
      error: () => { this.sessionsError = true; this.closing = false; this.loadSessions(); }
    });
  }

  deviceName(one: AccountSession): string {
    const device = readDevice(one.device);
    if (device.app) return this.translate.instant('PROFILE.DEVICE_APP');
    if (device.browser && device.system) return this.translate.instant('PROFILE.DEVICE_ON', device);
    return device.browser || device.system || this.translate.instant('PROFILE.DEVICE_UNKNOWN');
  }

  deviceIcon(one: AccountSession): string { return readDevice(one.device).phone ? 'smartphone' : 'desktop_windows'; }

  lastUsed(one: AccountSession): string {
    const minutes = Math.floor((Date.now() - new Date(one.lastUsedAt).getTime()) / 60_000);
    // The server writes it down every five minutes.
    if (one.current || !(minutes >= 6)) return this.translate.instant('PROFILE.JUST_NOW');
    const ago = new Intl.RelativeTimeFormat(this.language, { numeric: 'always' });
    if (minutes < 60) return ago.format(-minutes, 'minute');
    return minutes < 1440 ? ago.format(-Math.floor(minutes / 60), 'hour') : ago.format(-Math.floor(minutes / 1440), 'day');
  }

  /** It is saved when choosing it; if that fails, the one from before comes back. */
  choosePlayer(style: FloatingPlayerStyle): void {
    if (this.savingPlayback || !this.profile) return;
    this.playerStyle = style;
    this.savingPlayback = true;
    this.playbackError = '';
    this.subscriptions.add(this.playerPreferences.save(style).subscribe({
      next: response => {
        if (this.profile) this.profile.floatingPlayerStyle = response.user.floatingPlayerStyle as FloatingPlayerStyle;
        this.savingPlayback = false;
      },
      error: () => {
        this.playerStyle = this.playerPreferences.style$.value || 'island';
        this.playbackError = this.translate.instant('PROFILE.PLAYBACK_ERROR');
        this.savingPlayback = false;
      }
    }));
  }

  get coverUrl(): string | null {
    const track = this.state?.currentTrack;
    if (!track || this.coverFailed || !this.musicService.hasCoverToShow(track)) return null;
    return this.musicService.getCoverUrlWithCache(this.state?.pathId ?? 0, track.path);
  }

  get trackTitle(): string { return this.state?.currentTrack?.title || this.state?.currentTrack?.name || 'Everload'; }
  get trackArtist(): string { return this.state?.currentTrack?.artist || this.translate.instant(this.state?.currentTrack ? 'MUSIC.UNKNOWN_ARTIST' : 'PROFILE.NO_PLAYBACK'); }
  get avatarUrl(): string | null {
    const url = this.profile?.avatarUrl;
    if (!url) return null;
    return url.startsWith('http') ? url : `${this.BASE}${url}`;
  }

  saveProfile(): void {
    if (!this.editUsername.trim() || !this.editEmail.trim()) {
      this.profileError = this.translate.instant('PROFILE.ERROR_USERNAME_EMAIL_REQUIRED');
      return;
    }
    this.savingProfile = true;
    this.profileMsg = '';
    this.profileError = '';

    this.http.put<UpdateProfileResponse>(`${this.BASE}/api/user/profile`, {
      username: this.editUsername.trim(),
      email: this.editEmail.trim()
    }).subscribe({
      next: res => {
        this.profile = { ...this.profile!, username: res.user.username, email: res.user.email };
        this.profileMsg = this.translate.instant('PROFILE.UPDATED');
        this.savingProfile = false;

        // Update stored user and refresh JWT so subsequent requests work with the new username
        this.authService.updateStoredUser({ username: res.user.username, email: res.user.email });
        this.authService.updateToken(res.newToken);
      },
      error: () => {
        this.profileError = this.translate.instant('PROFILE.ERROR_UPDATE');
        this.savingProfile = false;
      }
    });
  }

  changePassword(): void {
    this.passwordMsg = '';
    this.passwordError = '';

    if (!this.currentPassword || !this.newPassword || !this.confirmPassword) {
      this.passwordError = this.translate.instant('PROFILE.ERROR_ALL_FIELDS_REQUIRED');
      return;
    }
    if (this.newPassword !== this.confirmPassword) {
      this.passwordError = this.translate.instant('PROFILE.ERROR_PASSWORDS_MISMATCH');
      return;
    }
    if (this.newPassword.length < 6) {
      this.passwordError = this.translate.instant('PROFILE.ERROR_PASSWORD_MIN_LENGTH');
      return;
    }

    this.savingPassword = true;
    this.http.put<{ message: string }>(`${this.BASE}/api/user/profile/password`, {
      currentPassword: this.currentPassword,
      newPassword: this.newPassword
    }).subscribe({
      next: () => {
        this.passwordMsg = this.translate.instant('PROFILE.PASSWORD_UPDATED');
        this.currentPassword = '';
        this.newPassword = '';
        this.confirmPassword = '';
        this.savingPassword = false;
      },
      error: () => {
        this.passwordError = this.translate.instant('PROFILE.ERROR_PASSWORD_UPDATE');
        this.savingPassword = false;
      }
    });
  }

  openAvatarPicker(): void {
    this.avatarInput.nativeElement.click();
  }

  onAvatarFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.avatarError = '';
    this.avatarLoading = true;

    this.authService.uploadAvatar(file).subscribe({
      next: res => {
        if (this.profile) this.profile.avatarUrl = res.avatarUrl;
        this.avatarLoading = false;
        input.value = '';
      },
      error: () => {
        this.avatarError = this.translate.instant('PROFILE.ERROR_AVATAR_UPLOAD');
        this.avatarLoading = false;
        input.value = '';
      }
    });
  }

  removeAvatar(): void {
    this.avatarLoading = true;
    this.authService.removeAvatar().subscribe({
      next: () => {
        if (this.profile) this.profile.avatarUrl = undefined;
        this.avatarLoading = false;
      },
      error: () => {
        this.avatarError = this.translate.instant('PROFILE.ERROR_AVATAR_REMOVE');
        this.avatarLoading = false;
      }
    });
  }

  setLastSeen(show: boolean): void {
    if (this.savingPrivacy || !this.profile) return;
    this.showLastSeen = show;
    this.savingPrivacy = true;
    this.privacyError = '';
    this.http.put(`${this.BASE}/api/user/profile`, { showLastSeen: show }).subscribe({
      next: () => {
        if (this.profile) this.profile.showLastSeen = show;
        this.savingPrivacy = false;
      },
      error: () => {
        this.showLastSeen = !show;
        this.privacyError = this.translate.instant('PROFILE.ERROR_PRIVACY_UPDATE');
        this.savingPrivacy = false;
      }
    });
  }
}
