import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { MusicService } from '../../services/music.service';
import { ModernAppearanceService } from './modern-appearance.service';
import { ModernLayoutComponent } from './modern-layout.component';
import { ModernStateService } from './modern-state.service';
import { RoomsService } from '../../services/rooms.service';

describe('Modern shared motion styles', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ModernLayoutComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {provide: RoomsService, useValue: {resume: () => undefined}},
        {provide: MusicService, useValue: {playerOpenRequested$:of()}},
        {provide: ModernStateService, useValue: {showQueue$:of(false),showNowPlaying$:of(false),showFullscreen$:of(false)}},
        {provide: ModernAppearanceService, useValue: {
          themes: [], value: {bar:'bottom',skin:'original',queueSide:'right',covers:'default',background:'solid',backgroundIntensity:55,queueWidth:280,reducedMotion:false},
          changes$:of({skin:'original'}),theme$:of('gruvbox-classic')
        }}
      ]
    }).compileComponents();
  });

  it('reaches controls inside child components after Angular CSS encapsulation', () => {
    const fixture = TestBed.createComponent(ModernLayoutComponent);
    fixture.detectChanges();
    const child = document.createElement('section');
    child.innerHTML = '<button>Play</button><a href="#">Library</a><div class="mh-listen-card">Album</div>';
    fixture.nativeElement.querySelector('.ml-main').appendChild(child);
    for (const control of Array.from(child.children)) {
      expect(getComputedStyle(control).transitionProperty).toContain('scale');
    }
    fixture.destroy();
  });

  it('disables the shared transitions for the application reduced-motion preference', () => {
    const fixture = TestBed.createComponent(ModernLayoutComponent);
    fixture.detectChanges();
    const shell = fixture.nativeElement.querySelector('.ml-shell');
    shell.classList.add('ml-reduced-motion');
    const button = document.createElement('button');shell.appendChild(button);
    expect(getComputedStyle(button).transitionDuration).toBe('0s');
    expect(getComputedStyle(button).scale).toBe('none');
    fixture.destroy();
  });
});
