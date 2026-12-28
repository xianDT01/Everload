import { PlaylistCoverComponent } from './playlist-cover.component';

describe('PlaylistCoverComponent', () => {
  const show = (tracks: any, name = 'Mix 2 · Modo Verano') => {
    const cover = new PlaylistCoverComponent({ getCoverUrlWithCache: (...args: unknown[]) => args.join('|') } as any, { pathId: 3 } as any);
    Object.assign(cover, { tracks, name });
    cover.ngOnChanges();
    return cover;
  };
  const song = (trackPath: string, album = '', extra = {}) => ({ trackPath, album, ...extra });

  it('shows one song of each record', () => {
    const cover = show([song('a', 'Disco'), song('b', ' disco '), song('c', '', { nasPathId: 8 }), song('d', 'Otro', { source: 'ytmusic' }), song('e')]);
    expect(cover.shown).toEqual(['3|a|nas', '8|c|nas', '3|d|ytmusic']);
    expect([cover.main, cover.byUrl(0, 'x')]).toEqual(['3|a|nas', 'x']);
  });

  it('replaces missing artwork until only the initials are left', () => {
    const cover = show(['a', 'b', 'c', 'd'].map(name => song(name)));
    cover.failed('3|b|nas');
    expect(cover.shown).toEqual(['3|a|nas', '3|c|nas', '3|d|nas']);
    ['a', 'c', 'd'].forEach(name => cover.failed(`3|${name}|nas`));
    expect([cover.shown, cover.main, cover.initials] as unknown[]).toEqual([[], '', 'M2']);
  });

  it('does not look at the whole of a long list', () => {
    const cover = show(Array.from({ length: 40 }, (_, i) => song(`${i}`)));
    for (let i = 0; i < 12; i++) cover.failed(`3|${i}|nas`);
    expect(cover.shown).toEqual([]);
  });

  it('gives each name its own colour', () => {
    expect(show(null, 'Sesiones').hue).not.toBe(show(null, 'Mix 1').hue);
    expect([show(undefined, '···').initials, show([], undefined).initials]).toEqual(['♪', 'M2']);
  });
});
