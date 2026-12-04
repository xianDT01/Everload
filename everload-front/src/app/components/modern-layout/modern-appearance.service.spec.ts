import { DEFAULT_APPEARANCE, ModernAppearanceService } from './modern-appearance.service';

describe('ModernAppearanceService', () => {
  const keys = ['modern_appearance_v1', 'modern_theme', 'mpl_bar_position', 'mpl_reduce_animations'];
  let saved: (string | null)[];
  beforeEach(() => { saved = keys.map(key => localStorage.getItem(key)); keys.forEach(key => localStorage.removeItem(key)); });
  afterEach(() => keys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]!)));

  it('keeps the original layout by default', () => {
    expect(new ModernAppearanceService().value).toEqual(DEFAULT_APPEARANCE);
  });
  it('migrates the existing bar and animation preferences', () => {
    localStorage.setItem('mpl_bar_position', 'top');
    localStorage.setItem('mpl_reduce_animations', 'true');
    expect(new ModernAppearanceService().value).toEqual({ ...DEFAULT_APPEARANCE, bar: 'top', reducedMotion: true });
  });
  it('persists changes and restores all layout preferences on a new visit', () => {
    const service = new ModernAppearanceService();
    service.update({ skin: 'studio', queueSide: 'left', queueWidth: 380, bar: 'top', covers: 'large', reducedMotion: true });
    expect(new ModernAppearanceService().value).toEqual(service.value);
    expect(localStorage.getItem('mpl_bar_position')).toBe('top');
  });
  it('notifies observers immediately', () => {
    const service = new ModernAppearanceService();
    const observer = jasmine.createSpy();
    const subscription = service.changes$.subscribe(observer);
    service.update({ skin: 'compact' });
    expect(observer).toHaveBeenCalledWith({ ...DEFAULT_APPEARANCE, skin: 'compact' });
    subscription.unsubscribe();
  });
  it('applies and persists the warm ambient preset without changing unrelated preferences', () => {
    const service = new ModernAppearanceService();
    service.update({ reducedMotion: true, bar: 'top', queueSide: 'left' });
    service.selectSkin('ambient');
    expect(service.value).toEqual({ ...DEFAULT_APPEARANCE, skin: 'ambient', background: 'ambient',
      queueWidth: 260, covers: 'small', reducedMotion: true });
    expect(localStorage.getItem('modern_theme')).toBe('ambient-amber');
    expect(new ModernAppearanceService().value).toEqual(service.value);
    service.reset(); expect(service.value.background).toBe('solid');
  });
  it('validates backdrop modes and clamps their intensity', () => {
    const service = new ModernAppearanceService();
    service.update({ background: 'artwork', backgroundIntensity: 200 });
    expect(service.value.backgroundIntensity).toBe(80);
    service.update({ backgroundIntensity: -1 }); expect(service.value.backgroundIntensity).toBe(0);
    service.update({ backgroundIntensity: NaN }); expect(service.value.backgroundIntensity).toBe(55);
    service.update({ background: 'invalid' as any }); expect(service.value.background).toBe('solid');
  });
  for (const raw of ['{invalid', 'null', '[]', '42', '{"skin":"unknown","queueWidth":"380","reducedMotion":"true"}']) {
    it(`safely handles malformed preferences: ${raw}`, () => {
      localStorage.setItem('modern_appearance_v1', raw);
      expect(new ModernAppearanceService().value).toEqual(DEFAULT_APPEARANCE);
    });
  }
  it('clamps panel widths and rejects non-finite values', () => {
    const service = new ModernAppearanceService();
    service.update({ queueWidth: 9999 }); expect(service.value.queueWidth).toBe(420);
    service.update({ queueWidth: -1 }); expect(service.value.queueWidth).toBe(240);
    service.update({ queueWidth: NaN }); expect(service.value.queueWidth).toBe(280);
  });
  it('resets only appearance, not audio settings', () => {
    const service = new ModernAppearanceService();
    const volume = localStorage.getItem('mpl_volume');
    service.update({ skin: 'compact', bar: 'top' });
    service.setTheme('nord'); service.reset();
    expect(service.value).toEqual(DEFAULT_APPEARANCE);
    expect(localStorage.getItem('modern_theme')).toBe('gruvbox-classic');
    expect(localStorage.getItem('mpl_volume')).toBe(volume);
    expect(new ModernAppearanceService().value).toEqual(DEFAULT_APPEARANCE);
  });
  it('validates color themes without allowing arbitrary class names', () => {
    const service = new ModernAppearanceService();
    service.setTheme('nord'); expect(localStorage.getItem('modern_theme')).toBe('nord');
    service.setTheme('invalid theme'); expect(localStorage.getItem('modern_theme')).toBe('gruvbox-classic');
  });
  it('remains usable when browser storage is unavailable', () => {
    const get = spyOn(Storage.prototype, 'getItem').and.throwError('blocked');
    const set = spyOn(Storage.prototype, 'setItem').and.throwError('blocked');
    const service = new ModernAppearanceService();
    expect(() => service.update({ bar: 'top' })).not.toThrow();
    expect(service.value.bar).toBe('top');
    get.and.callThrough(); set.and.callThrough();
  });
});
