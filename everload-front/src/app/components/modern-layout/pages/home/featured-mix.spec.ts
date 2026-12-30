import { FeaturedSong, featuredKey, featuredMix, rememberFeatured, seenFeatured } from './featured-mix';

describe('featured mix', () => {
  const songs = (from: string, count: number, extra: object = {}): FeaturedSong[] => Array.from({ length: count }, (_, i) =>
    ({ pathId: 1, track: { path: `${from}${i}`, title: `${from}${i}`, album: `${from} ${i}`, artist: `${from}${i}`, ...extra } as any }));

  beforeEach(() => localStorage.removeItem('modern_home_featured_seen'));
  afterEach(() => localStorage.removeItem('modern_home_featured_seen'));

  it('takes turns between the sources and starts with the first one', () => {
    const mix = featuredMix([songs('own', 5), songs('lib', 50), songs('new', 5)], []);
    expect(mix.length).toBe(20);
    expect(mix.slice(0, 6).map(song => song.track.path.slice(0, 3))).toEqual(['own', 'lib', 'new', 'own', 'lib', 'new']);
    expect(new Set(mix.map(featuredKey)).size).toBe(20);
  });

  it('leaves for the end what was shown lately, oldest first', () => {
    const all = songs('s', 5);
    [all[3], all[1], all[3]].forEach(rememberFeatured);
    expect(seenFeatured()).toEqual([all[1], all[3]].map(featuredKey));
    expect(featuredMix([all]).slice(3)).toEqual([all[1], all[3]]);
  });

  it('does not insist on one artist nor on songs that cannot be shown', () => {
    expect(featuredMix([songs('s', 9, { artist: 'Same' })], []).length).toBe(2);
    expect(featuredMix([songs('s', 3, { path: '' }), songs('y', 2).map(song => ({ ...song, pathId: -2 })), []], [])).toEqual([]);
    expect(featuredMix([], [])).toEqual([]);
  });

  it('survives a damaged memory', () => {
    localStorage.setItem('modern_home_featured_seen', '{');
    expect(seenFeatured()).toEqual([]);
    localStorage.setItem('modern_home_featured_seen', '{}');
    expect(seenFeatured()).toEqual([]);
  });
});
