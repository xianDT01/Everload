import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { AuthService } from './services/auth.service';
import { ChatService } from './services/chat.service';
import { MusicService } from './services/music.service';
import { NotificationService } from './services/notification.service';
import { MaintenanceService, MaintenanceState } from './services/maintenance.service';
import { PwaUpdateService } from './services/pwa-update.service';
import { ApiBaseService } from './services/api-base.service';
import { playNoticeSound, wantsNotice } from './services/notice-preferences';
import { RoomCallsService } from './services/room-calls.service';
import { PlayerPreferencesService, floatingPlayerMode, FloatingPlayerMode } from './services/player-preferences.service';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css']
})
export class AppComponent implements OnInit, OnDestroy {
  title = 'everload-front';
  get playerMode(): FloatingPlayerMode { return floatingPlayerMode(this.currentUrl, this.playerPreferences.style$.value); }
  get hasPlayerHeader(): boolean { return /^\/(chat|profile)(?:[?#/]|$)/.test(this.currentUrl); }
  maintenanceState: MaintenanceState = { active: false, message: '' };
  currentUrl = window.location.pathname;
  installAvailable = false;

  get isModernRoute(): boolean {
    return this.currentUrl.startsWith('/modern');
  }

  /** Pages of their own, without the player nor the desktop. */
  get isSetupRoute(): boolean { return this.currentUrl.startsWith('/setup') || this.currentUrl.startsWith('/party/'); }

  private authSub?: Subscription;
  private alertSub?: Subscription;
  private maintenanceSub?: Subscription;
  private playerOpenSub?: Subscription;
  private heartbeatRef: any = null;
  private installPrompt: InstallPromptEvent | null = null;

  constructor(
    public authService: AuthService,
    private readonly chatService: ChatService,
    public musicService: MusicService,
    private readonly notificationService: NotificationService,
    public maintenanceService: MaintenanceService,
    private readonly pwaUpdate: PwaUpdateService,
    private readonly apiBase: ApiBaseService,
    private readonly http: HttpClient,
    private readonly router: Router,
    public playerPreferences: PlayerPreferencesService,
    private readonly roomCalls: RoomCallsService
  ) {
    this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        const url = event.urlAfterRedirects || event.url;
        this.currentUrl = url;
      }
    });
  }

  ngOnInit(): void {
    this.playerOpenSub = this.musicService.playerOpenRequested$.subscribe(() => {
      if (!this.isModernRoute) this.musicService.nowPlayingPanelOpen = true;
    });
    window.addEventListener('beforeinstallprompt', this.onBeforeInstallPrompt);
    window.addEventListener('appinstalled', this.onAppInstalled);

    // Apply the user's chosen font (if any) before anything renders
    const font = localStorage.getItem('mpl_font');
    if (font && font !== 'inter') {
      document.documentElement.classList.add(`font-${font}`);
    }

    // Initialize PWA update checks
    this.pwaUpdate.init();

    // Check maintenance state on startup
    this.maintenanceService.checkInitial();
    this.maintenanceSub = this.maintenanceService.maintenance$.subscribe(state => {
      this.maintenanceState = state;
    });

    // Subscribe to auth state: start/stop global chat polling
    this.authSub = this.authService.currentUser$.subscribe(user => {
      if (user) {
        // En Android (Capacitor) ir siempre al reproductor moderno
        if (this.apiBase.isNativePlatform() && this.router.url === '/') {
          this.router.navigate(['/modern']);
        }

        this.chatService.startGlobalPolling();
        this.startHeartbeat();
        this.roomCalls.start();

        // Subscribe to new message alerts for toast notifications (global)
        this.alertSub?.unsubscribe();
        this.alertSub = this.chatService.newMessageAlert$.subscribe(alert => {
          if (this.chatService.desktopNotices?.() || !wantsNotice('chat')) return;
          if (wantsNotice('sound')) playNoticeSound();
          // For private chats show "sender_name" as title; for groups show "group: sender"
          const title = alert.isPrivate
            ? alert.senderName
            : alert.groupName;
          const message = alert.isPrivate
            ? alert.content
            : (alert.senderName ? `${alert.senderName}: ${alert.content}` : alert.content);

          // Resolve relative avatar URL to absolute
          let avatarUrl: string | undefined;
          if (alert.senderAvatarUrl) {
            avatarUrl = alert.senderAvatarUrl.startsWith('http')
              ? alert.senderAvatarUrl
              : this.apiBase.withBackend(alert.senderAvatarUrl);
          }

          this.notificationService.showToast('info', title, message, 6000, avatarUrl, alert.groupId);
        });
      } else {
        // User logged out: stop global polling and clear notifications
        this.chatService.stopGlobalPolling();
        this.stopHeartbeat();
        this.roomCalls.stop();
        this.alertSub?.unsubscribe();
      }
    });
  }

  ngOnDestroy(): void {
    window.removeEventListener('beforeinstallprompt', this.onBeforeInstallPrompt);
    window.removeEventListener('appinstalled', this.onAppInstalled);
    this.authSub?.unsubscribe();
    this.alertSub?.unsubscribe();
    this.maintenanceSub?.unsubscribe();
    this.playerOpenSub?.unsubscribe();
    this.stopHeartbeat();
  }

  async installApp(): Promise<void> {
    if (!this.installPrompt) return;

    const prompt = this.installPrompt;
    this.installPrompt = null;
    this.installAvailable = false;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === 'dismissed') {
      localStorage.setItem('everload-install-dismissed', '1');
    }
  }

  dismissInstall(): void {
    this.installPrompt = null;
    this.installAvailable = false;
    localStorage.setItem('everload-install-dismissed', '1');
  }

  private readonly onBeforeInstallPrompt = (event: Event): void => {
    event.preventDefault();
    if (localStorage.getItem('everload-install-dismissed') === '1' || this.isStandalone()) return;
    this.installPrompt = event as InstallPromptEvent;
    this.installAvailable = true;
  };

  private readonly onAppInstalled = (): void => {
    this.installPrompt = null;
    this.installAvailable = false;
    localStorage.removeItem('everload-install-dismissed');
  };

  private isStandalone(): boolean {
    return window.matchMedia('(display-mode: standalone)').matches
      || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  }

  @HostListener('window:beforeunload')
  onBeforeUnload(): void {
    const token = this.authService.getToken();
    const base = this.apiBase.backendUrl;
    if (token) {
      // keepalive ensures the request completes even after the page starts unloading
      fetch(this.apiBase.withBackend(`${base}/api/presence/offline`), {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        keepalive: true
      }).catch(() => {});
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.sendHeartbeat(); // immediate
    this.heartbeatRef = setInterval(() => this.sendHeartbeat(), 30_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatRef) {
      clearInterval(this.heartbeatRef);
      this.heartbeatRef = null;
    }
  }

  private sendHeartbeat(): void {
    this.http.post<{ username: string; role: string } | null>(`${this.chatService.BASE}/api/presence/heartbeat`, {})
      .subscribe({
        next: account => {
          if (account) this.authService.synchronizeAccountRole(account.username, account.role);
        },
        error: () => {}
      });
  }
}
