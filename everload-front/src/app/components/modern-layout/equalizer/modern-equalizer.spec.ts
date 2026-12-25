import { CommonModule } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { MusicService } from '../../../services/music.service';
import { eqResponse } from '../../../services/audio-studio';
import { ModernEqualizerComponent } from './modern-equalizer.component';
import { EQ_PRESETS, ModernEqualizerService, toPro } from './modern-equalizer.service';

describe('Modern equalizer', () => {
  const keys = ['modern_eq_v1', 'mpl_eq_bands'];
  let saved: (string | null)[];
  let player: any;
  const create = () => new ModernEqualizerService({ mainPlayer: player } as any);
  const last = () => player.setStudio.calls.mostRecent().args;

  beforeEach(() => {
    saved = keys.map(key => localStorage.getItem(key));
    keys.forEach(key => localStorage.removeItem(key));
    player = { setStudio: jasmine.createSpy(), supportsAudioEffects: true, state: { playing: false } };
  });
  afterEach(() => keys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]!)));

  it('keeps the curve somebody already had, at the same volume', () => {
    localStorage.setItem('mpl_eq_bands', '[6,4,1,-1,-2]');
    const eq = create();
    eq.apply();
    expect(last()).toEqual([[6, 4, 1, -1, -2], 0, 'none']);
  });

  it('lowers the preamp for boosts, and sends a flat curve when switched off', () => {
    const eq = create();
    eq.setBand(0, 40);
    expect(eq.bands[0]).toBe(12);
    expect(last()[1]).toBeLessThan(-11);
    eq.setEnabled(false);
    expect(last()).toEqual([[0, 0, 0, 0, 0], 0, 'none']);
    expect(create().state.enabled).toBeFalse();
  });

  it('makes every preset sound alike with 5 and with 12 bands', () => {
    for (const { labelKey, bands } of EQ_PRESETS) {
      for (const frequency of [40, 60, 120, 250, 500, 1000, 2000, 4000, 10000]) {
        expect(Math.abs(eqResponse(toPro(bands), frequency) - eqResponse(bands, frequency))).withContext(labelKey + ' ' + frequency).toBeLessThan(1.6);
      }
    }
  });

  it('starts the 12 bands from the 5-band curve and keeps both', () => {
    const eq = create();
    eq.setBands([6, 0, 0, 0, -6]);
    eq.setMode('pro');
    expect(eq.bands.length).toBe(12);
    expect(eq.bands).toEqual(toPro([6, 0, 0, 0, -6]));
    expect(eq.bands[0]).toBeGreaterThan(1);
    eq.setBand(0, 3);
    eq.setMode('simple');
    expect(eq.bands).toEqual([6, 0, 0, 0, -6]);
    eq.setMode('pro');
    expect(eq.bands[0]).toBe(3);
  });

  it('saves own presets, replaces the same name and removes them', () => {
    const eq = create();
    eq.usePreset([5, 2, 0, 2, 5]);
    expect(eq.save('  ')).toBeFalse();
    expect(eq.save('Coche')).toBeTrue();
    eq.setMode('pro');
    eq.usePreset([5, 2, 0, 2, 5]);
    expect(eq.isActive([5, 2, 0, 2, 5])).toBeTrue();
    expect(eq.save('coche')).toBeTrue();
    expect(create().state.saved).toEqual([{ name: 'coche', bands: toPro([5, 2, 0, 2, 5]) }]);
    eq.remove('coche');
    expect(eq.state.saved).toEqual([]);
  });

  it('switches the effect off when leaving Modern but remembers it', () => {
    const eq = create();
    eq.setEffect('reverb');
    eq.leave();
    expect(last()[2]).toBe('none');
    expect(create().state.effect).toBe('reverb');
  });

  it('survives damaged settings', () => {
    localStorage.setItem('modern_eq_v1', '{"simple":[1,"x"],"effect":"boom","saved":[null,{"name":"a","bands":[1]}]}');
    expect(create().state).toEqual(jasmine.objectContaining({ simple: [0, 0, 0, 0, 0], effect: 'none', saved: [] }));
  });

  describe('chart', () => {
    async function render(part: 'all' | 'curve' | 'effects' = 'all') {
      await TestBed.configureTestingModule({
        declarations: [ModernEqualizerComponent], imports: [CommonModule, TranslateModule.forRoot()],
        providers: [{ provide: MusicService, useValue: { mainPlayer: player } }]
      }).compileComponents();
      const fixture = TestBed.createComponent(ModernEqualizerComponent);
      fixture.componentInstance.part = part;
      fixture.nativeElement.style.width = '420px';
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      return fixture;
    }

    it('drags the nearest band and moves it with the keyboard', async () => {
      const fixture = await render();
      const eq = TestBed.inject(ModernEqualizerService);
      const chart = fixture.nativeElement.querySelector('.meq-chart') as HTMLElement;
      const box = chart.getBoundingClientRect();
      const component = fixture.componentInstance;
      component.grab(new PointerEvent('pointerdown', { clientX: box.left + component.x(1000) / 100 * box.width + 6, clientY: box.top + component.y(6) / 100 * box.height, pointerId: 1 }));
      expect(eq.bands).toEqual([0, 0, 6, 0, 0]);
      component.drop();
      component.drag(new PointerEvent('pointermove', { clientY: box.top }));
      expect(eq.bands[2]).toBe(6);
      fixture.detectChanges();
      const dot = fixture.nativeElement.querySelectorAll('.meq-dot')[2] as HTMLElement;
      dot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
      fixture.detectChanges();
      expect(dot.getAttribute('aria-valuenow')).toBe('6.5');
      fixture.nativeElement.remove();
    });

    it('switches to the classic sliders, which move the same bands', async () => {
      const fixture = await render('curve');
      const eq = TestBed.inject(ModernEqualizerService);
      const root: HTMLElement = fixture.nativeElement;
      (root.querySelectorAll('.meq-views button')[1] as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(root.querySelector('.meq-chart')).toBeNull();
      const sliders = root.querySelectorAll<HTMLInputElement>('.meq-sliders input');
      sliders[1].value = '-4'; sliders[1].dispatchEvent(new Event('input'));
      expect(eq.bands).toEqual([0, -4, 0, 0, 0]);
      expect(create().state.view).toBe('sliders');
      root.remove();
    });

    it('explains that YouTube songs are not affected', async () => {
      player.supportsAudioEffects = false;
      const fixture = await render('effects');
      expect(fixture.nativeElement.querySelector('.meq-note')).not.toBeNull();
      expect(fixture.nativeElement.querySelectorAll('.meq-effects button').length).toBe(8);
      expect(fixture.nativeElement.querySelector('.meq-chart')).toBeNull();
      fixture.nativeElement.remove();
    });
  });
});
