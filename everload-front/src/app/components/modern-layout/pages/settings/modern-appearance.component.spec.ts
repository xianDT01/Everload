import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { ModernAppearanceComponent } from './modern-appearance.component';
import { ModernAppearanceService } from '../../modern-appearance.service';
import { ModernStateService } from '../../modern-state.service';
import { of } from 'rxjs';

describe('Modern appearance settings controls', () => {
  let fixture: ComponentFixture<ModernAppearanceComponent>;
  let service: ModernAppearanceService;
  const keys = ['modern_appearance_v1', 'modern_theme', 'mpl_bar_position', 'mpl_reduce_animations'];
  let saved: (string | null)[];
  beforeEach(async () => {
    saved = keys.map(key => localStorage.getItem(key));
    await TestBed.configureTestingModule({ declarations: [ModernAppearanceComponent],
      imports: [CommonModule, FormsModule, MatIconModule, TranslateModule.forRoot()],
      providers: [{ provide: ModernStateService, useValue: { showQueue$: of(false), toggleQueue: jasmine.createSpy() } }]
    }).compileComponents();
    service = TestBed.inject(ModernAppearanceService);
    spyOn(service, 'update').and.callThrough();
    spyOn(service, 'reset');
    fixture = TestBed.createComponent(ModernAppearanceComponent); fixture.detectChanges();
  });
  afterEach(() => keys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]!)));
  it('offers four independent skins and updates the selected radio', () => {
    const radios = fixture.nativeElement.querySelectorAll('input[type=radio]');
    expect(radios.length).toBe(4);
    radios[1].click(); fixture.detectChanges();
    expect(service.update).toHaveBeenCalledWith({ skin: 'compact' });
    expect(radios[1].checked).toBeTrue();
  });
  it('applies the complete ambient preset from its preview', () => {
    fixture.nativeElement.querySelectorAll('input[type=radio]')[3].click(); fixture.detectChanges();
    expect(service.value.skin).toBe('ambient');
    expect(service.value.background).toBe('ambient');
    expect(service.value.queueSide).toBe('right');
    expect(service.value.bar).toBe('bottom');
  });
  it('updates panel width with a slider', () => {
    const slider = fixture.nativeElement.querySelector('input[type=range]');
    slider.value = '360'; slider.dispatchEvent(new Event('input')); fixture.detectChanges();
    expect(service.update).toHaveBeenCalledWith({ queueWidth: 360 });
    expect(fixture.nativeElement.querySelector('output').textContent).toContain('360');
  });
  it('provides an accessible reset control and reduced-motion checkbox', () => {
    fixture.nativeElement.querySelector('.reset').click(); expect(service.reset).toHaveBeenCalled();
    const checkbox = fixture.nativeElement.querySelector('input[type=checkbox]');
    checkbox.checked = true; checkbox.dispatchEvent(new Event('change'));
    expect(service.update).toHaveBeenCalledWith({ reducedMotion: true });
  });
});
