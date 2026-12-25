import { NgModule, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRouteSnapshot, Router, RouterModule, Routes } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClientModule } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';

import { NasMusicComponent } from './nas-music.component';
import { DeckModeComponent } from './deck-mode/deck-mode.component';

/** Only the DJ console lives here now; old library links go to the Modern player. */
export const deckOnly = (route: ActivatedRouteSnapshot) =>
  route.queryParamMap.get('mode') === 'deck' || inject(Router).parseUrl('/modern');

const routes: Routes = [
  { path: '', component: NasMusicComponent, canActivate: [deckOnly] },
];

@NgModule({
  declarations: [
    NasMusicComponent,
    DeckModeComponent,
  ],
  imports: [
    CommonModule,
    FormsModule,
    HttpClientModule,
    TranslateModule,
    RouterModule.forChild(routes),
  ],
})
export class NasMusicModule {}
