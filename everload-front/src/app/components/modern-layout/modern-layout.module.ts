import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { FormsModule } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { TranslateModule } from '@ngx-translate/core';

import { ModernLayoutComponent } from './modern-layout.component';
import { ModernSidebarComponent } from './sidebar/modern-sidebar.component';
import { ModernBottombarComponent } from './bottombar/modern-bottombar.component';
import { ModernHomeComponent } from './pages/home/modern-home.component';
import { HomeListsComponent } from './pages/home/home-lists.component';
import { ModernLibraryComponent } from './pages/library/modern-library.component';
import { ModernLibraryGridComponent } from './pages/library/modern-library-grid.component';
import { ModernAlbumsComponent } from './pages/albums/modern-albums.component';
import { ModernArtistsComponent } from './pages/artists/modern-artists.component';
import { PlaylistCoverComponent } from './pages/playlists/playlist-cover.component';
import { ModernPlaylistsComponent } from './pages/playlists/modern-playlists.component';
import { ModernFavoritesComponent } from './pages/favorites/modern-favorites.component';
import { ModernActivityComponent } from './pages/activity/modern-activity.component';
import { ModernSearchComponent } from './pages/search/modern-search.component';
import { ModernDownloadsComponent } from './pages/downloads/modern-downloads.component';
import { ModernYtMusicComponent } from './pages/ytmusic/modern-ytmusic.component';
import { YtDetailComponent } from './pages/ytmusic/yt-detail.component';
import { YtShelfComponent } from './pages/ytmusic/yt-shelf.component';
import { YtTracksComponent } from './pages/ytmusic/yt-tracks.component';
import { YtImageDirective } from './pages/ytmusic/yt-image.directive';
import { YtLabelPipe } from './pages/ytmusic/yt-catalog.service';
import { ModernSettingsComponent } from './pages/settings/modern-settings.component';
import { ModernAppearanceComponent } from './pages/settings/modern-appearance.component';
import { ModernThemeEditorComponent } from './pages/settings/modern-theme-editor.component';
import { ModernEqualizerComponent } from './equalizer/modern-equalizer.component';
import { ModernMiniPlayerComponent } from './mini-player/modern-mini-player.component';
import { ModernQueueComponent } from './queue/modern-queue.component';
import { ModernNowPlayingComponent } from './now-playing/modern-now-playing.component';
import { ModernNowPlayingExtrasComponent } from './now-playing/modern-now-playing-extras.component';
import { ModernFullscreenComponent } from './fullscreen/modern-fullscreen.component';
import { ModernNoticesComponent } from './notices/modern-notices.component';
import { ModernSleepTimerComponent } from './sleep-timer/modern-sleep-timer.component';
import { ModernLyricControlsComponent } from './lyric-controls/modern-lyric-controls.component';
import { ModernTrackMenuComponent } from './track-menu/modern-track-menu.component';
import { ModernTrackMenuDirective } from './track-menu/modern-track-menu.directive';
import { ModernCoverComponent } from './modern-cover.component';
import { ModernRevealDirective } from './modern-reveal.directive';
import { ModernDiscoverComponent } from './pages/discover/modern-discover.component';
import { ModernRoomsComponent } from './pages/rooms/modern-rooms.component';
import { QuickFindComponent } from './quick-find/quick-find.component';
import { PlaylistMixComponent } from './pages/playlists/playlist-mix.component';
import { AutoMixService } from '../../services/auto-mix.service';
import { RoomBadgeComponent } from './pages/rooms/room-badge.component';

const routes: Routes = [
  {
    path: '',
    component: ModernLayoutComponent,
    children: [
      { path: 'flow',      redirectTo: 'discover', pathMatch: 'full' },
      { path: 'discover', component: ModernDiscoverComponent },
      { path: 'everwave',  redirectTo: 'flow', pathMatch: 'full' },
      { path: '',          component: ModernHomeComponent },
      { path: 'library',   component: ModernLibraryComponent },
      { path: 'library/care', loadComponent: () => import('./pages/care/library-care.component').then(m => m.LibraryCareComponent) },
      { path: 'recap',     loadComponent: () => import('./pages/recap/modern-recap.component').then(m => m.ModernRecapComponent) },
      { path: 'albums',    component: ModernAlbumsComponent },
      { path: 'artists',   component: ModernArtistsComponent },
      { path: 'playlists', component: ModernPlaylistsComponent },
      { path: 'favorites', component: ModernFavoritesComponent },
      { path: 'activity',  component: ModernActivityComponent },
      { path: 'search',    component: ModernSearchComponent },
      { path: 'ytmusic',   component: ModernYtMusicComponent },
      { path: 'downloads', component: ModernDownloadsComponent },
      { path: 'rooms',     component: ModernRoomsComponent },
      { path: 'settings',  component: ModernSettingsComponent },
    ]
  }
];

@NgModule({
  declarations: [
    ModernLayoutComponent,
    ModernSidebarComponent,
    ModernBottombarComponent,
    ModernHomeComponent,
    HomeListsComponent,
    ModernDiscoverComponent,
    ModernLibraryComponent,
    ModernAlbumsComponent,
    ModernArtistsComponent,
    ModernPlaylistsComponent,
    PlaylistCoverComponent,
    ModernFavoritesComponent,
    ModernActivityComponent,
    ModernSearchComponent,
    ModernYtMusicComponent,
    YtDetailComponent,
    YtShelfComponent,
    YtTracksComponent,
    ModernDownloadsComponent,
    ModernSettingsComponent,
    ModernAppearanceComponent,
    ModernThemeEditorComponent,
    ModernEqualizerComponent,
    ModernMiniPlayerComponent,
    ModernQueueComponent,
    ModernNowPlayingComponent,
    ModernNowPlayingExtrasComponent,
    ModernFullscreenComponent,
    ModernSleepTimerComponent,
    ModernLyricControlsComponent,
    ModernTrackMenuComponent,
    ModernNoticesComponent,
  ],
  imports: [
    PlaylistMixComponent,
    ModernCoverComponent,
    YtImageDirective,
    YtLabelPipe,
    ModernRevealDirective,
    ModernTrackMenuDirective,
    ModernLibraryGridComponent,
    RoomBadgeComponent,
    QuickFindComponent,
    MatIconModule,
    CommonModule,
    FormsModule,
    TranslateModule,
    ScrollingModule,
    RouterModule.forChild(routes),
  ]
})
export class ModernLayoutModule {
  /** It has to listen to the player from the beginning, whatever page is open. */
  constructor(_mix: AutoMixService) {}
}
