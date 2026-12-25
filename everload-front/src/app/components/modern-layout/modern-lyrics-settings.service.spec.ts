import { ModernLyricsSettingsService } from './modern-lyrics-settings.service';

describe('ModernLyricsSettingsService', () => {
  const keys = ['modern_lyrics_size', 'modern_lyrics_offsets'];
  let saved: (string | null)[];
  beforeEach(() => { saved = keys.map(key => localStorage.getItem(key)); keys.forEach(key => localStorage.removeItem(key)); });
  afterEach(() => keys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]!)));

  it('remembers the size and each song timing', () => {
    const settings = new ModernLyricsSettingsService();
    settings.resize(1);
    settings.nudge('a', 0.1); settings.nudge('a', 0.1); settings.nudge('a', 0.1);
    settings.nudge('b', -0.1);
    const restored = new ModernLyricsSettingsService();
    expect(restored.scale).toBe(1.25);
    expect([restored.offset('a'), restored.offset('b'), restored.offset('c')]).toEqual([0.3, -0.1, 0]);
    restored.setOffset('a', 0);
    expect(new ModernLyricsSettingsService().offset('a')).toBe(0);
  });

  it('stays within limits and ignores broken data', () => {
    localStorage.setItem('modern_lyrics_size', 'huge');
    localStorage.setItem('modern_lyrics_offsets', '{oops');
    const settings = new ModernLyricsSettingsService();
    expect(settings.scale).toBe(1);
    for (let i = 0; i < 9; i++) settings.resize(-1);
    expect(settings.canShrink).toBeFalse();
    settings.setOffset('a', 99);
    expect(settings.offset('a')).toBe(30);
  });
});
