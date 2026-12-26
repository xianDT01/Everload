import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { AuthService, AuthResponse } from '../../services/auth.service';
import { ChatService } from '../../services/chat.service';
import { MusicService, MusicMetadataDto } from '../../services/music.service';

@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.css']
})
export class HomeComponent implements OnInit, OnDestroy {

  @ViewChild('avatarInput') avatarInput!: ElementRef<HTMLInputElement>;

  menuOpen = false;
  currentUser: AuthResponse | null = null;
  avatarUrl: string | null = null;
  avatarError = '';
  avatarLoading = false;

  unreadCount = 0;
  randomTracks: MusicMetadataDto[] = [];

  private readonly subs: Subscription[] = [];

  constructor(
    private readonly translate: TranslateService,
    public authService: AuthService,
    private readonly router: Router,
    public chatService: ChatService,
    public musicService: MusicService
  ) {
    // Language is configured by APP_INITIALIZER in app.module.ts.
    // Do NOT call setDefaultLang() here — it would override the initializer
    // and trigger an extra HTTP fetch that can fail with a stale SW cache.

    this.authService.currentUser$.subscribe(user => {
      this.currentUser = user;
      this.avatarUrl = this.authService.getAvatarUrl();
    });
  }

  ngOnInit(): void {
    this.subs.push(
      this.chatService.unreadCount$.subscribe(count => {
        this.unreadCount = count;
      })
    );
    if (this.hasNasAccess) {
      this.musicService.getRandomTracks(3).subscribe({
        next: tracks => this.randomTracks = tracks,
        error: () => {} // silent — home page shows fine without it
      });
    }
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
  }

  get isAdmin(): boolean { return this.authService.isAdmin(); }
  get hasNasAccess(): boolean { return this.authService.hasNasAccess(); }

  toggleMenu(): void { this.menuOpen = !this.menuOpen; }
  closeMenu(): void { this.menuOpen = false; }

  @HostListener('document:keydown.escape')
  onEscape(): void { this.closeMenu(); }

  changeLanguage(lang: string) {
    this.translate.use(lang);
    localStorage.setItem('language', lang);
  }

  openWindowsMode(): void {
    if (!this.canOpenWindowsMode()) {
      window.alert(this.translate.instant('HOME.WINDOWS_MODE_UNAVAILABLE'));
      return;
    }
    this.musicService.nowPlayingPanelOpen = true;
  }

  private canOpenWindowsMode(): boolean {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
    const viewportTooSmall = window.innerWidth < 980;
    const mobileUserAgent = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    return !viewportTooSmall && !mobileUserAgent;
  }

  logout(): void {
    this.authService.logout();
    this.router.navigate(['/login']);
  }

  // ── Avatar ────────────────────────────────────────────────────────────────

  openAvatarPicker(): void {
    this.avatarInput.nativeElement.click();
  }

  onAvatarFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      this.avatarError = this.translate.instant('HOME.AVATAR_ERROR_TYPE');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      this.avatarError = this.translate.instant('HOME.AVATAR_ERROR_SIZE');
      return;
    }

    this.avatarError = '';
    this.avatarLoading = true;
    this.authService.uploadAvatar(file).subscribe({
      next: () => { this.avatarLoading = false; },
      error: (err) => {
        this.avatarLoading = false;
        this.avatarError = err.error?.error || this.translate.instant('HOME.AVATAR_ERROR_UPLOAD');
      }
    });
    input.value = '';
  }

  removeAvatar(): void {
    if (!confirm(this.translate.instant('HOME.AVATAR_REMOVE_CONFIRM'))) return;
    this.avatarLoading = true;
    this.authService.removeAvatar().subscribe({
      next: () => { this.avatarLoading = false; },
      error: () => { this.avatarLoading = false; }
    });
  }

  onCoverLoaded(event: Event): void {
    (event.target as HTMLImageElement).classList.add('loaded');
  }

  onCoverError(event: Event): void {
    (event.target as HTMLImageElement).style.display = 'none';
  }

  getRoleBadgeClass(): string {
    const role = this.currentUser?.role;
    if (role === 'ADMIN') return 'badge-admin';
    if (role === 'NAS_USER') return 'badge-nas';
    return 'badge-basic';
  }
}
