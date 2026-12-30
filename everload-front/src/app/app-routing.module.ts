import { NgModule } from '@angular/core';
import { RouterModule, Routes, PreloadAllModules } from '@angular/router';

import { HomeComponent } from './components/home/home.component';
import { LoginComponent } from './components/login/login.component';
import { RegisterComponent } from './components/register/register.component';
import { PendingApprovalComponent } from './components/pending-approval/pending-approval.component';

import { AuthGuard } from './guards/auth.guard';
import { AdminGuard } from './guards/admin.guard';
import { FirstRunGuard } from './guards/first-run.guard';

const routes: Routes = [
  { path: 'setup', loadComponent: () => import('./components/setup/setup.component').then(m => m.SetupComponent) },
  // ── Public ────────────────────────────────────────────────────────────────
  { path: 'login',            component: LoginComponent, canActivate: [FirstRunGuard] },
  { path: 'register',         component: RegisterComponent, canActivate: [FirstRunGuard] },
  { path: 'pending-approval', component: PendingApprovalComponent },

  // ── Phones at a party, without an account ─────────────────────────────────
  { path: 'party/:code', loadComponent: () => import('./components/party/party.component').then(m => m.PartyComponent) },

  // ── The Android app, for phones that are not signed in yet ────────────────
  { path: 'android-app', loadComponent: () => import('./components/android-app/android-app.component').then(m => m.AndroidAppComponent) },

  // ── Home (always-loaded, shown first after login) ─────────────────────────
  { path: '', component: HomeComponent, canActivate: [FirstRunGuard, AuthGuard] },

  // ── Downloads (lazy) ──────────────────────────────────────────────────────
  {
    path: 'radio',
    canActivate: [AuthGuard],
    loadChildren: () =>
      import('./components/radio/radio.module').then(m => m.RadioModule),
  },

  {
    path: '',
    canActivate: [AuthGuard],
    loadChildren: () =>
      import('./components/downloads/downloads.module').then(m => m.DownloadsModule),
  },

  // ── Chat (lazy) ───────────────────────────────────────────────────────────
  {
    path: 'chat',
    canActivate: [AuthGuard],
    loadChildren: () =>
      import('./components/chat/chat.module').then(m => m.ChatModule),
  },

  // ── NAS Music (lazy) ──────────────────────────────────────────────────────
  {
    path: 'nas-music',
    canActivate: [AuthGuard],
    loadChildren: () =>
      import('./components/nas-music/nas-music.module').then(m => m.NasMusicModule),
  },

  // ── Audio Tools (lazy) ────────────────────────────────────────────────────
  {
    path: 'audio-tools',
    canActivate: [AuthGuard],
    loadChildren: () =>
      import('./components/audio-tools/audio-tools.module').then(m => m.AudioToolsModule),
  },

  // ── User / About (lazy) ───────────────────────────────────────────────────
  {
    path: '',
    canActivate: [AuthGuard],
    loadChildren: () =>
      import('./components/user/user.module').then(m => m.UserModule),
  },

  // ── Admin (lazy, admin-only) ───────────────────────────────────────────────
  {
    path: 'admin-config',
    canActivate: [AdminGuard],
    loadChildren: () =>
      import('./components/admin-config/admin.module').then(m => m.AdminModule),
  },

  // ── Modern layout (lazy) ──────────────────────────────────────────────────
  {
    path: 'modern',
    canActivate: [AuthGuard],
    loadChildren: () =>
      import('./components/modern-layout/modern-layout.module').then(m => m.ModernLayoutModule),
  },

  // ── Fallback ──────────────────────────────────────────────────────────────
  { path: '**', redirectTo: '' },
];

@NgModule({
  imports: [RouterModule.forRoot(routes, { preloadingStrategy: PreloadAllModules })],
  exports: [RouterModule],
})
export class AppRoutingModule {}
