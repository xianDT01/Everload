import { Component } from '@angular/core';
import { ModernAppearanceService, ModernAppearance } from '../../modern-appearance.service';
import { THEMES } from '../../modern-themes';
import { ModernStateService } from '../../modern-state.service';

@Component({
  selector: 'app-modern-appearance',
  templateUrl: './modern-appearance.component.html',
  styleUrls: ['./modern-appearance.component.css'],
})
export class ModernAppearanceComponent {
  readonly themes = THEMES;
  readonly skins: ModernAppearance['skin'][] = ['original', 'compact', 'studio', 'ambient'];
  readonly sizes: ModernAppearance['covers'][] = ['small', 'default', 'large'];
  constructor(public appearance: ModernAppearanceService, public state: ModernStateService) {}
}
