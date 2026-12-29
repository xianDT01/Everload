import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { MusicService } from '../../services/music.service';
import { NasService } from '../../services/nas.service';
import { albumsOf, artistsOf, DesktopLibrary, fold, songTitle, storedSong } from './desktop-library';
import { FoobarComponent } from './foobar.component';
import { MacMusicComponent } from './mac-music.component';
import { song } from './now-playing-harness.spec';
import { PlayerMenuComponent } from './player-menu.component';
import { XpCalculatorComponent } from './xp-calculator.component';
import { XpMediaPlayerComponent } from './xp-media-player.component';

const track = (artist: string, album: string, name: string, duration = 60) => song(`${artist}/${album}/${name}.wav`, { title: name.replace(/^\d+ /, ''), artist, album, duration });
const tracks = () => [track('Zócalo', 'Plaza', '02 Domingo', 30), track('Zócalo', 'Plaza', '01 Adoquines', 90), track('ágata', 'Cristal', '01 Cuarzo'), song('suelta.wav')];

function world() {
  const state$ = new BehaviorSubject<any>({ currentTrack: null, playing: false, currentTime: 0, duration: 0, volume: 1, pathId: null, playbackRate: 1 });
  const queue$ = new BehaviorSubject<any>({ tracks: [], index: -1 });
  const main = { state$, get state() { return state$.value; }, channelMode: 'stereo', ...jasmine.createSpyObj('player', { togglePlay: undefined, pause: undefined, seek: undefined, setPlaybackRate: undefined, resumeAudioContext: Promise.resolve(), getFrequencyData: null, getTimeDomainData: null }) };
  const music: any = {
    mainPlayer: main, favoriteChanges$: new Subject(), queue$, get queueSnapshot() { return queue$.value; }, shuffle$: of(false), repeat$: of('none'), shuffle: false, repeat: 'none',
    ...jasmine.createSpyObj('music', {
      getFullLibraryOverview: of({ tracks: tracks() }), getRecentTracks: of([]), getAutoPlaylists: of([]), getPlaylists: of([{ id: 7, name: 'Coche', tracks: [{ trackPath: 'ágata/Cristal/01 Cuarzo.wav', nasPathId: 1 }, { trackPath: 'fuera.wav', title: 'Fuera', nasPathId: 1, available: false }] }]),
      setQueue: undefined, enqueue: undefined, playQueueIndex: undefined, toggleShuffle: undefined, toggleRepeat: undefined, playPrevMain: undefined, playNextMain: undefined, createPlaylist: of({}), addTrackToPlaylist: of({}),
      getPlaybackCoverUrl: '', getCoverUrlWithCache: ''
    })
  };
  const nas = jasmine.createSpyObj('nas', { getPaths: of([{ id: 1 }]) });
  const user = { username: 'ana' }, auth = { getCurrentUser: () => user };
  const panel: any = {
    isFullscreen: false, canManageNas: true, playerSkin: 'wmp', skinOptions: [{ id: 'wmp', name: 'Windows Media Player' }, { id: 'macos', name: 'macOS Music' }], likedItems: [], lyricsLines: [], lyricsPlain: '', lyricsLoading: false, currentLyricIndex: -1, currentVolumePercent: 80, isLiked: () => false,
    ...jasmine.createSpyObj('panel', ['toggleLike', 'loadLyricsForTrack', 'setSkin', 'toggleFullscreen', 'closePlayerWindow', 'minimizeWindow', 'togglePlayerMaximize', 'beginWindowDrag', 'openExplorerWindow', 'showSongFolder', 'openEqualizer', 'openMusicManager', 'openWinampSkins', 'openControlPanel', 'toggleDesktopMute', 'setDesktopVolume', 'nudgeDesktopVolume'])
  };
  TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()], providers: [{ provide: MusicService, useValue: music }, { provide: NasService, useValue: nas }, { provide: AuthService, useValue: auth }] });
  const player = <T extends { panel: any }>(type: new (...all: any[]) => T) => { const made = TestBed.createComponent(type); made.componentInstance.panel = panel; made.detectChanges(); return made; };
  return { state$, queue$, main, music, nas, user, panel, player, library: TestBed.inject(DesktopLibrary) };
}
const names = (songs: any[]) => songs.map(songTitle);
const KEYS = ['wmpStage', 'macDark', 'calcGroups'].map(name => 'everload.windows.' + name);
const forget = () => KEYS.forEach(key => localStorage.removeItem(key));

describe('Library of the desktop players', () => {
  it('puts albums and artists together whatever their capitals and accents', () => {
    const albums = albumsOf(tracks()), [first] = artistsOf([...tracks(), track('Agata', 'Otro', 'x')]);
    expect(albums.map(album => [album.name, album.artist, names(album.songs)])).toEqual([['Cristal', 'ágata', ['Cuarzo']], ['Plaza', 'Zócalo', ['Adoquines', 'Domingo']]]);
    expect([first.name, first.songs.length]).toEqual(['ágata', 2]);
    expect(fold('Canción ÑU')).toBe('cancion nu');
  });
  it('names a compilation after nobody unless one artist has at least half', () => {
    const guests = ['A', 'B', 'C'].map((artist, index) => song(`Varios/${index}.mp3`, { artist, album: 'Mezcla' }));
    expect(albumsOf(guests)[0].artist).toBe('');
    expect(albumsOf([...guests, song('Varios/4.mp3', { artist: 'A', album: 'Mezcla' })])[0].artist).toBe('A');
  });
  it('reads every folder once, keeps the ones that answer and tries again after a failure', () => {
    const w = world();
    w.nas.getPaths.and.returnValue(of([{ id: 1 }, { id: 2 }, { id: 3, readable: false }]));
    w.music.getFullLibraryOverview.and.callFake((id: number) => id === 1 ? throwError(() => 'off') : of({ tracks: [song('b.mp3')] }));
    w.library.load();
    expect([w.library.loading, w.library.failed, w.library.songs.map(item => item.nasPathId)]).toEqual([false, true, [2]]);
    w.music.getFullLibraryOverview.and.returnValue(of({ tracks: [song('b.mp3')] }));
    w.library.load();
    expect([w.library.failed, w.library.songs.length]).toEqual([false, 2]);
    w.music.getFullLibraryOverview.calls.reset(); w.library.load();
    expect(w.music.getFullLibraryOverview).not.toHaveBeenCalled();
    w.user.username = 'luis'; w.library.load();
    expect(w.music.getFullLibraryOverview).withContext('somebody else').toHaveBeenCalledTimes(2);
  });
  it('orders the latest by date, also when the day goes first', () => {
    const w = world();
    w.music.getRecentTracks.and.returnValue(of([song('old', { lastModified: '30/01/2025 10:00' }), song('new', { lastModified: '02/12/2026 09:00' })]));
    w.library.load();
    expect(w.library.recent.map(item => item.path)).toEqual(['new', 'old']);
  });
  it('completes what a list remembers with the song of the library', () => {
    const w = world(); w.library.load();
    const [known, gone] = w.library.resolve(w.library.playlists[0].tracks);
    expect([known.title, known.duration, gone.title, gone.available]).toEqual(['Cuarzo', 60, 'Fuera', false]);
    expect(storedSong({ trackPath: 'x/y.mp3' }).name).toBe('y.mp3');
  });
});

describe('Players of the desktop', () => {
  let w: ReturnType<typeof world>;
  beforeEach(() => { forget(); w = world(); }); afterEach(forget);

  it('orders, searches and plays the list without what is missing', () => {
    const player = w.player(XpMediaPlayerComponent).componentInstance;
    player.go('songs');
    expect(names(player.rows)).toEqual(['Adoquines', 'Cuarzo', 'Domingo', 'suelta']);
    player.order('duration'); player.order('duration');
    expect([names(player.rows)[0], player.arrow('duration')]).toEqual(['Adoquines', '▼']);
    player.find('zocalo plaza dom');
    expect(names(player.rows)).toEqual(['Domingo']);
    player.go('playlist', '7'); player.play(1);
    expect(w.music.setQueue).not.toHaveBeenCalled();
    player.play(0);
    expect(w.music.setQueue).toHaveBeenCalledOnceWith(1, [jasmine.objectContaining({ title: 'Cuarzo' })], 0);
  });
  it('follows the keys in the list and leaves the text boxes alone', () => {
    const player = w.player(XpMediaPlayerComponent).componentInstance; player.go('songs');
    const key = (name: string, target = document.createElement('div')) => player.keys({ key: name, target, preventDefault: () => {}, stopPropagation: () => {} } as any);
    key('End'); expect(player.picked).toBe(3);
    key('ArrowDown'); key('ArrowUp'); expect(player.picked).toBe(2);
    key('Home', document.createElement('input') as any); expect(player.picked).toBe(2);
    key('Enter'); expect(w.music.setQueue.calls.mostRecent().args[2]).toBe(2);
  });
  it('offers for each song what can be done with it', () => {
    const fixture = w.player(XpMediaPlayerComponent), player = fixture.componentInstance; player.go('songs');
    player.songMenu(new MouseEvent('contextmenu', { clientX: 20, clientY: 20 }), player.rows[1], 1); fixture.detectChanges();
    const entry = (label: string) => player.menu!.items.find(item => item.label === label)!;
    entry('XPM.PLAY_NEXT').run!(); expect(w.music.enqueue).toHaveBeenCalledWith(player.rows[1], 1, 'next');
    entry('XPM.LIST_ADD').items![0].run!(); expect(w.music.addTrackToPlaylist).toHaveBeenCalledWith(7, player.rows[1], 1);
    entry('XPM.FOLDER').run!(); expect(w.panel.showSongFolder).toHaveBeenCalled();
  });
  it('Media Player has every feature, remembers the visualization and asks for the lyrics of each song', () => {
    const fixture = w.player(XpMediaPlayerComponent), player = fixture.componentInstance;
    for (const { kind } of player.features) { player.go(kind); fixture.detectChanges(); expect(player.feature).toBe(kind); }
    player.go('now'); player.show('lyrics'); w.state$.next({ ...w.state$.value, currentTrack: tracks()[0] }); fixture.detectChanges();
    expect(w.panel.loadLyricsForTrack).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(KEYS[0])).toBe('lyrics');
    player.turn(1); expect(player.stage).toBe(player.stages[0]);
    const before = player.branches.length, artists = player.branches.find(branch => branch.opens === 'artists')!;
    player.fold(artists); expect(player.branches.length).toBe(before + 2);
    player.skin = 'macos'; player.apply(); expect(w.panel.setSkin).toHaveBeenCalledOnceWith('macos');
    for (const name of player.menus) { player.bar(name, { type: 'click', currentTarget: fixture.nativeElement, preventDefault: () => {}, stopPropagation: () => {} } as any); fixture.detectChanges(); expect(player.menu!.items.length).withContext(name).toBeGreaterThan(0); player.menu = null; }
  });
  it('opens its menus with nothing playing and changes the skin from the chooser', () => {
    const media = w.player(XpMediaPlayerComponent), page: HTMLElement = media.nativeElement;
    for (const button of Array.from(page.querySelectorAll<HTMLElement>('.menubar button'))) { button.click(); media.detectChanges(); expect(page.querySelector('app-player-menu')).withContext(button.textContent!).not.toBeNull(); }
    page.querySelectorAll<HTMLElement>('.features button')[3].click(); media.detectChanges();
    expect(page.querySelector<HTMLButtonElement>('.sample .use')!.disabled).toBeTrue();
    page.querySelectorAll<HTMLElement>('.skins li button')[1].click(); media.detectChanges();
    expect(page.querySelector('.photo img:not([hidden])')!.getAttribute('src')).toContain('macos.webp');
    page.querySelector<HTMLElement>('.sample .use')!.click(); page.querySelector<HTMLElement>('.photo')!.click();
    expect(w.panel.setSkin.calls.allArgs()).toEqual([['macos'], ['macos']]);
    const mac = w.player(MacMusicComponent); mac.nativeElement.querySelectorAll('.extras button')[2].click(); mac.detectChanges();
    expect(mac.nativeElement.querySelector('app-player-menu')).not.toBeNull();
  });
  it('closes a menu by pressing anywhere else, or its own button again', () => {
    w.state$.next({ ...w.state$.value, currentTrack: tracks()[0] });
    const mac = w.player(MacMusicComponent), page: HTMLElement = mac.nativeElement, menu = () => !!page.querySelector('app-player-menu');
    const press = (target: HTMLElement) => { target.dispatchEvent(new Event('pointerdown', { bubbles: true })); target.click(); mac.detectChanges(); };
    const frame = document.createElement('div'); frame.addEventListener('click', event => event.stopPropagation()); document.body.append(frame); frame.append(page);
    for (const button of [page.querySelector<HTMLElement>('.more')!, page.querySelectorAll<HTMLElement>('.extras button')[2]]) {
      press(button); expect(menu()).toBeTrue();
      press(page.querySelector<HTMLElement>('main') ?? page); expect(menu()).withContext('elsewhere in the window').toBeFalse();
      press(button); press(button); expect(menu()).withContext('the same button').toBeFalse();
      press(button); press(document.body); expect(menu()).withContext('outside the window').toBeFalse();
    }
    frame.remove();
  });
  it('Mac music goes through artists and albums and comes back', () => {
    const fixture = w.player(MacMusicComponent), player = fixture.componentInstance;
    player.go('artists'); fixture.detectChanges();
    expect([player.artist?.name, player.artistAlbums.length]).toEqual(['ágata', 1]);
    player.openAlbum(w.library.albums[1]); fixture.detectChanges();
    expect([player.album?.name, names(player.rows)]).toEqual(['Plaza', ['Adoquines', 'Domingo']]);
    player.return(); expect(player.isAt('artists')).toBeTrue();
    player.return(); expect([player.isAt('home'), player.canReturn]).toEqual([true, false]);
    player.find('cuar'); expect([player.isAt('songs'), names(player.rows)]).toEqual([true, ['Cuarzo']]);
    player.open('lyrics'); expect(w.panel.loadLyricsForTrack).toHaveBeenCalled();
    player.tone(); fixture.detectChanges(); expect([localStorage.getItem(KEYS[1]), fixture.nativeElement.classList.contains('dark')]).toEqual(['1', true]);
  });
  it('foobar groups by album, opens its list in a tab and stops grouping in a column order', () => {
    const fixture = w.player(FoobarComponent), player = fixture.componentInstance;
    player.go('songs'); fixture.detectChanges();
    expect(player.lines.map(line => line.group ?? songTitle(line.song))).toEqual(['ágata - Cristal', 'Cuarzo', 'Zócalo - Plaza', 'Adoquines', 'Domingo', '—', 'suelta']);
    player.order('title'); expect(player.lines.every(line => line.song)).toBeTrue();
    const artist = player.nodes.find(node => node.label === 'Zócalo')!;
    player.unfold(artist, new Event('click')); expect(player.nodes.some(node => node.label === 'Plaza')).toBeTrue();
    player.view(artist); expect([player.tabs.some(tab => tab.id === artist.id), player.rows.length]).toEqual([true, 2]);
    player.filter = 'crist'; player.grow(); expect(player.nodes.filter(node => node.level === 1).map(node => node.label)).toEqual(['ágata']);
    player.setOrder('shuffle'); expect(w.music.toggleShuffle).toHaveBeenCalledTimes(1);
  });
});

describe('Menus and calculator of Windows XP', () => {
  it('walks a menu with the keys, opens what is inside and closes before running', () => {
    TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()] });
    const fixture = TestBed.createComponent(PlayerMenuComponent), menu = fixture.componentInstance, done: string[] = [];
    menu.items = [{ label: 'a', off: true }, { label: 'b', run: () => done.push('b') }, {}, { label: 'c', items: [{ label: 'd', run: () => done.push('d') }] }];
    menu.closed.subscribe(() => done.push('closed'));
    document.body.append(fixture.nativeElement); fixture.detectChanges();
    const text = () => document.activeElement?.querySelector('span')?.textContent, key = (name: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
    expect(text()).toBe('b'); key('ArrowDown'); expect(text()).toBe('c'); key('ArrowDown'); expect(text()).toBe('b');
    menu.choose(menu.items[1]); expect(done).toEqual(['closed', 'b']);
    menu.choose(menu.items[3]); fixture.detectChanges();
    (fixture.nativeElement.querySelector('app-player-menu button') as HTMLElement).click();
    expect(done.slice(2)).toEqual(['closed', 'd']);
    key('Escape'); expect(done.pop()).toBe('closed');
    fixture.nativeElement.remove();
  });

  describe('calculator', () => {
    let calculator: XpCalculatorComponent;
    beforeEach(() => { forget(); TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()] }); const fixture = TestBed.createComponent(XpCalculatorComponent); fixture.detectChanges(); calculator = fixture.componentInstance; });
    afterEach(forget);
    const type = (...keys: string[]) => { calculator.press('Escape'); keys.flatMap(key => /^[\d+\-*/=,]+$/.test(key) ? [...key] : [key]).forEach(key => calculator.press(key)); return calculator.shown; };

    it('works in the order it is typed and repeats with equals', () => {
      expect(type('12+3*2=')).toBe('30,'); expect(type('5+3==')).toBe('11,'); expect(type('5+=')).toBe('10,'); expect(type('9+-4=')).toBe('5,');
      expect(type('0,1+0,2=')).toBe('0,3'); expect(type(',5,5')).toBe('0,55');
    });
    it('does percentages, roots, inverses and signs', () => {
      expect(type('200+10', '%', '=')).toBe('220,'); expect(type('200+10', '%', '5')).toBe('5,'); expect(type('9', 'sqrt')).toBe('3,'); expect(type('5+9', 'sqrt', '*2=')).toBe('16,'); expect(type('4', '1/x', '±')).toBe('-0,25');
      expect(type('12', '±', 'Backspace', 'Backspace')).toBe('0,');
    });
    it('stops at an impossible sum until it is cleared', () => {
      type('7/0='); expect(calculator.failed).toBeTrue();
      calculator.press('5'); expect(calculator.failed).toBeTrue();
      calculator.press('Delete'); expect([calculator.failed, calculator.shown]).toEqual([false, '0,']);
    });
    it('keeps a number in the memory and groups the digits', () => {
      type('5', 'MS', '3', 'M+', '2+', 'MR', '='); expect(calculator.shown).toBe('10,');
      calculator.press('MC'); expect(calculator.memory).toBe(0);
      calculator.groups = true; expect(type('1234567,5')).toBe('1.234.567,5');
    });
    it('listens to the keyboard, copies and pastes', async () => {
      const key = (name: string, extra = {}) => { const event = new KeyboardEvent('keydown', { key: name, cancelable: true, ...extra }); calculator.typed(event); return event.defaultPrevented; };
      expect(['1', '.', '5', '*', '2', 'Enter'].every(name => key(name))).toBeTrue(); expect([calculator.shown, key('q')]).toEqual(['3,', false]);
      const written = spyOn(navigator.clipboard, 'writeText').and.resolveTo(); spyOn(navigator.clipboard, 'readText').and.resolveTo('1.234,5');
      calculator.copy(); expect(written).toHaveBeenCalledOnceWith('3');
      type('1+'); await calculator.paste(); calculator.press('*'); expect(calculator.shown).toBe('1235,5');
    });
  });
});
