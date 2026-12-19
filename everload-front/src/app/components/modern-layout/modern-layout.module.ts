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
import { ModernLibraryComponent } from './pages/library/modern-library.component';
import { ModernAlbumsComponent } from './pages/albums/modern-albums.component';
import { ModernArtistsComponent } from './pages/artists/modern-artists.component';
import { ModernPlaylistsComponent } from './pages/playlists/modern-playlists.component';
import { ModernFavoritesComponent } from './pages/favorites/modern-favorites.component';
import { ModernActivityComponent } from './pages/activity/modern-activity.component';
import { ModernSearchComponent } from './pages/search/modern-search.component';
import { ModernDownloadsComponent } from './pages/downloads/modern-downloads.component';
import { ModernYtMusicComponent } from './pages/ytmusic/modern-ytmusic.component';
import { ModernSettingsComponent } from './pages/settings/modern-settings.component';
import { ModernAppearanceComponent } from './pages/settings/modern-appearance.component';
import { ModernQueueComponent } from './queue/modern-queue.component';
import { ModernFullscreenComponent } from './fullscreen/modern-fullscreen.component';
import { ModernCoverComponent } from './modern-cover.component';
import { ModernRevealDirective } from './modern-reveal.directive';
import { ModernDiscoverComponent } from './pages/discover/modern-discover.component';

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
      { path: 'albums',    component: ModernAlbumsComponent },
      { path: 'artists',   component: ModernArtistsComponent },
      { path: 'playlists', component: ModernPlaylistsComponent },
      { path: 'favorites', component: ModernFavoritesComponent },
      { path: 'activity',  component: ModernActivityComponent },
      { path: 'search',    component: ModernSearchComponent },
      { path: 'ytmusic',   component: ModernYtMusicComponent },
      { path: 'downloads', component: ModernDownloadsComponent },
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
    ModernDiscoverComponent,
    ModernLibraryComponent,
    ModernAlbumsComponent,
    ModernArtistsComponent,
    ModernPlaylistsComponent,
    ModernFavoritesComponent,
    ModernActivityComponent,
    ModernSearchComponent,
    ModernYtMusicComponent,
    ModernDownloadsComponent,
    ModernSettingsComponent,
    ModernAppearanceComponent,
    ModernQueueComponent,
    ModernFullscreenComponent,
  ],
  imports: [
    ModernCoverComponent,
    ModernRevealDirective,
    MatIconModule,
    CommonModule,
    FormsModule,
    TranslateModule,
    ScrollingModule,
    RouterModule.forChild(routes),
  ]
})
export class ModernLayoutModule {}
