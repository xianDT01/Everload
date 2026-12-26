import { DEFAULT_SIDEBAR_ORDER, ModernSettingsComponent } from './modern-settings.component';

const KEYS = ['mpl_back_behavior', 'mpl_crossfade_seconds', 'mpl_sort_order', 'mpl_sidebar_order', 'mpl_volume', 'mpl_artist_view',
  'mpl_vol_scroll_step', 'mpl_artist_photo_source', 'language', 'mpl_channel_mode', 'mpl_font'];

describe('ModernSettingsComponent values', () => {
  let music: any;
  let translate: any;
  let saved: (string | null)[];
  const create = () => { const c = new ModernSettingsComponent(music, translate); c.ngOnInit(); return c; };

  beforeEach(() => {
    saved = KEYS.map(k => localStorage.getItem(k));
    KEYS.forEach(k => localStorage.removeItem(k));
    music = { mainPlayer: jasmine.createSpyObj('p', ['setVolume', 'setChannelMode']) };
    translate = { use: jasmine.createSpy() };
  });
  afterEach(() => {
    KEYS.forEach((k, i) => saved[i] === null ? localStorage.removeItem(k) : localStorage.setItem(k, saved[i]!));
    document.documentElement.classList.remove('font-poppins');
  });

  it('keeps every choice for the next visit', () => {
    const c = create();
    c.setBackBehavior('always-prev'); c.setCrossfade(4); c.setSortOrder('album'); c.setVolume(0.4); c.setArtistView('albums');
    c.setVolumeScrollStep(10); c.setArtistPhotoSource('album_cover'); c.setLanguage('gl'); c.setChannelMode('mono'); c.setFont('poppins');
    expect(document.documentElement.classList).toContain('font-poppins');
    expect(music.mainPlayer.setVolume).toHaveBeenCalledWith(0.4);
    expect(translate.use).toHaveBeenCalledWith('gl');
    const again = create();
    expect([again.backBehavior, again.crossfade, again.sortOrder, again.volume, again.artistView, again.volumeScrollStep, again.artistPhotoSource,
      again.language, again.channelMode, again.font] as any[]).toEqual(['always-prev', 4, 'album', 0.4, 'albums', 10, 'album_cover', 'gl', 'mono', 'poppins']);
    expect(music.backBehavior).toBe('always-prev');
    expect(music.crossfadeDuration).toBe(4);
    expect(music.mainPlayer.setChannelMode).toHaveBeenCalledWith('mono');
    again.setFont('inter');
    expect(document.documentElement.classList).not.toContain('font-poppins');
  });

  it('ignores damaged values', () => {
    localStorage.setItem('mpl_volume', 'x'); localStorage.setItem('mpl_vol_scroll_step', '0'); localStorage.setItem('mpl_sidebar_order', '{');
    const c = create();
    expect(c.volume).toBe(1);
    expect(c.volumeScrollStep).toBe(5);
    expect(c.sidebarOrder).toEqual(DEFAULT_SIDEBAR_ORDER);
  });

  it('reorders the sidebar and tells the rest of the page', () => {
    const c = create();
    const orders: string[][] = [];
    const listen = (e: Event) => orders.push([...(e as CustomEvent).detail]);
    document.addEventListener('mpl-sidebar-order', listen);
    c.moveItem(0, -1);
    c.moveItem(0, 1);
    expect(c.sidebarOrder.slice(0, 2)).toEqual([DEFAULT_SIDEBAR_ORDER[1], DEFAULT_SIDEBAR_ORDER[0]]);
    expect(orders.length).toBe(1);
    localStorage.setItem('mpl_sidebar_order', JSON.stringify(['settings', 'gone']));
    expect(create().sidebarOrder.slice(0, 2)).toEqual(['settings', DEFAULT_SIDEBAR_ORDER[0]]);
    c.resetSidebarOrder();
    expect(orders[orders.length - 1]).toEqual(DEFAULT_SIDEBAR_ORDER);
    document.removeEventListener('mpl-sidebar-order', listen);
    expect(c.channelModeLabelKey('left')).toBe('MUSIC.MODERN_CHANNEL_LEFT');
    expect(c.sidebarLabelKey('home')).toBe('MUSIC.MODERN_SIDEBAR_HOME');
  });
});
