import { Component } from '@angular/core';
import { ModernAppearanceService, ModernAppearance, SKINS } from '../../modern-appearance.service';
import { ModernStateService } from '../../modern-state.service';

@Component({
  selector: 'app-modern-appearance',
  templateUrl: './modern-appearance.component.html',
  styleUrls: ['./modern-appearance.component.css'],
})
export class ModernAppearanceComponent {
  readonly skins = SKINS;
  readonly sizes: ModernAppearance['covers'][] = ['small', 'default', 'large'];
  constructor(public appearance: ModernAppearanceService, public state: ModernStateService) {}
}
