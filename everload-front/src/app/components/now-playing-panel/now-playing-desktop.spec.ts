import { HttpEventType, HttpHeaders, HttpResponse } from '@angular/common/http';
import { fakeAsync, tick } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { clearDesktopStorage, desktopHarness, DesktopHarness, song } from './now-playing-harness.spec';
import { readXpValue } from './xp-desktop-settings';

const failure = (error?: string) => throwError(() => ({ error: { error }, message: 'red' }));
const mouse = (values: object = {}) => ({
  button: 0, clientX: 0, clientY: 0, preventDefault: () => {}, stopPropagation: () => {}, target: document.createElement('i'), ...values
}) as any;

describe('Windows desktop', () => {
  let h: DesktopHarness;
  beforeEach(() => {
    jasmine.clock().install();
    clearDesktopStorage();
    spyOnProperty(window, 'innerWidth', 'get').and.returnValue(1440);
    spyOnProperty(window, 'innerHeight', 'get').and.returnValue(900);
    spyOn(window, 'requestAnimationFrame').and.returnValue(3);
    h = desktopHarness();
    h.desktop.ngOnInit();
  });
  afterEach(() => { h.desktop.ngOnDestroy(); jasmine.clock().uninstall(); clearDesktopStorage(); });

  const icons = ['explorer', 'music', 'manager', 'player', 'calculator', 'notepad', 'equalizer', 'snake', 'messenger', 'youtube', 'browser', 'minesweeper', 'paint', 'recycle', 'rooms', 'bpm'] as const;

  it('opens every program from its icon and brings it to the front', () => {
    for (const icon of icons) {
      h.desktop.runDesktopIcon(icon, mouse());
      expect(h.desktop.activeDesktopWindow).withContext(icon).toBe(icon === 'music' ? 'explorer' : icon);
    }
    h.desktop.runDesktopIcon('wallpaper', mouse());
    expect(h.desktop.wallpaperSettingsOpen).toBeTrue();
    h.desktop.runDesktopIcon('settings', mouse());
    expect(h.desktop.settingsOpen).toBeTrue();
    expect(h.desktop.wallpaperSettingsOpen).toBeFalse();
  });

  it('marks an icon with one click and opens it with two, or with Enter', () => {
    h.desktop.clickDesktopIcon('calculator', mouse({ detail: 1 }));
    expect([h.desktop.calculatorOpen, h.desktop.isDesktopIconSelected('calculator')]).toEqual([false, true]);
    h.desktop.runDesktopIcon('calculator', mouse({ detail: 2 }));
    expect(h.desktop.calculatorOpen).toBeTrue();
    h.desktop.clickDesktopIcon('notepad', mouse({ detail: 0 }));
    expect(h.desktop.notepadOpen).withContext('from the keyboard').toBeTrue();
  });

  it('has its own menu for icons, desktop and taskbar', () => {
    h.desktop.openIconMenu('paint', mouse());
    expect([h.desktop.ctxMenuOpen, h.desktop.ctxMenuIcon, h.desktop.isDesktopIconSelected('paint')]).toEqual([true, 'paint', true]);
    h.desktop.hideDesktopIcon('paint'); h.desktop.hideDesktopIcon('paint');
    expect(h.desktop.desktopSettings.hiddenIcons).toEqual(['paint']);
    expect(h.desktop.desktopIconStyle('paint')['display']).toBe('none');
    expect(JSON.parse(readXpValue('panel-test', 'everload.windows.preferences')!).hiddenIcons).toEqual(['paint']);
    h.desktop.openTaskbarMenu(mouse({ target: document.createElement('div') }));
    expect([h.desktop.ctxMenuTaskbar, h.desktop.ctxMenuIcon]).toEqual([true, null]);
    h.desktop.closeCtxMenu();
    const chip = document.createElement('button'); chip.className = 'np-task-chip';
    h.desktop.openTaskbarMenu(mouse({ target: chip }));
    expect(h.desktop.ctxMenuOpen).toBeFalse();
    h.desktop.toggleStartMenu(); h.desktop.openCtxMenu(mouse());
    expect([h.desktop.desktopStartOpen, h.desktop.ctxMenuTaskbar]).toEqual([false, false]);
    h.desktop.desktopStartOpen = true;
    h.desktop.onDesktopWindowActivate({ type: 'pointerdown', target: document.createElement('div') } as any);
    expect([h.desktop.desktopStartOpen, h.desktop.ctxMenuOpen]).withContext('pressing elsewhere').toEqual([false, false]);
  });

  it('arranges the icons by name without two in the same place', () => {
    const bin = { ...h.desktop.desktopIconPositions['recycle'] };
    h.desktop.arrangeDesktopIcons(); h.desktop.refreshDesktop();
    const places = Object.values(h.desktop.desktopIconPositions).map(place => place.x + ',' + place.y);
    expect(new Set(places).size).toBe(places.length);
    expect(h.desktop.desktopIconPositions['bpm']).toEqual({ x: 18, y: 24 });
    expect(h.desktop.desktopIconPositions['recycle']).toEqual(bin);
  });

  it('follows the folder of the song that sounds and the title of the Explorer', () => {
    h.player$.next({ currentTrack: song('jazz/x.mp3'), pathId: 1 });
    h.desktop.minimizeWindow('explorer'); h.desktop.openCurrentTrackFolder();
    expect([h.desktop.explorerStart, h.desktop.explorerMinimized, h.desktop.explorerPlaying]).toEqual([{ pathId: 1, sub: 'jazz' }, false, '1:jazz/x.mp3']);
    h.desktop.explorerOutputs.moved({ pathId: 1, sub: 'jazz', title: 'jazz', icon: 'folder' });
    expect([h.desktop.explorerPathId, h.desktop.explorerSubPath, h.desktop.windowFace('explorer').name]).toEqual([1, 'jazz', 'jazz']);
    h.desktop.explorerOutputs.trashed(); h.desktop.explorerOutputs.bin(); expect(h.desktop.recycleOpen).toBeTrue();
    h.desktop.recycleOutputs.restored(); expect(h.desktop.explorerRevision).toBe(1);
    h.desktop.explorerOutputs.closed(); expect([h.desktop.desktopExplorerOpen, h.desktop.explorerStart]).toEqual([false, null]);
    h.desktop.runDesktopIcon('xp', mouse()); expect([h.desktop.desktopExplorerOpen, h.desktop.explorerStart]).toEqual([true, { pathId: null, sub: '' }]);
    h.desktop.minimizeWindow('player'); h.desktop.showPlayer(); expect(h.desktop.playerMinimized).toBeFalse();
  });

  const programs = ['explorer', 'manager', 'messenger', 'youtube', 'browser', 'minesweeper', 'calculator', 'notepad', 'equalizer', 'snake', 'paint', 'recycle', 'rooms', 'bpm'] as const;

  for (const target of programs) {
    it(`handles the ${target} window from the taskbar and its menu`, () => {
      if (target === 'explorer') h.desktop.closeExplorerWindow();
      h.desktop.toggleTaskWindow(target);
      expect(h.desktop.activeDesktopWindow).withContext('opened').toBe(target);
      h.desktop.toggleTaskWindow(target);
      expect(h.desktop.activeDesktopWindow).withContext('minimized').toBe('player');
      h.desktop.toggleTaskWindow(target);
      expect(h.desktop.activeDesktopWindow).withContext('back').toBe(target);

      const position = { x: 40, y: 50 }, size = h.desktop.clampWindowSize(target, 640, 480);
      h.desktop.setWindowPosition(target, position);
      h.desktop.setWindowSize(target, size);
      h.desktop.openWindowMenu(target, 5000, 5000);
      expect(h.desktop.windowMenu!.x).toBe(1440 - 214);
      h.desktop.runWindowMenuAction('maximize');
      expect(h.desktop.isWindowMaximized(target)).toBe(h.desktop.canMaximizeWindow(target));
      if (h.desktop.canMaximizeWindow(target)) {
        expect(h.desktop.getWindowPosition(target)).toEqual({ x: 0, y: 0 });
        expect(h.desktop.getWindowSize(target).width).toBe(1440);
        h.desktop.openWindowMenu(target, 0, 0);
        h.desktop.runWindowMenuAction('restore');
      }
      expect(h.desktop.getWindowPosition(target)).toEqual(position);
      expect(h.desktop.getWindowSize(target)).toEqual(size);
      h.desktop.openWindowMenu(target, 0, 0);
      h.desktop.runWindowMenuAction('minimize');
      expect(h.desktop.activeDesktopWindow).toBe('player');
      h.desktop.openWindowMenu(target, 0, 0);
      h.desktop.runWindowMenuAction('close');
      expect(h.desktop.activeDesktopWindow).toBe('player');
      expect(h.desktop.windowFace(target).name).toBeTruthy();
    });
  }

  it('keeps the mixer open on Escape while it plays', () => {
    h.desktop.openBpm();
    const close = spyOn(h.desktop, 'close');
    h.desktop.bpmOutputs.playingChange(true);
    h.desktop.onEscape();
    expect(close).not.toHaveBeenCalled();
    h.desktop.bpmOutputs.playingChange(false);
    h.desktop.onEscape();
    expect(close).withContext('Escape does not turn the desktop off').not.toHaveBeenCalled();
  });

  it('shows the desktop, brings the windows back and arranges them', () => {
    for (const target of ['calculator', 'notepad', 'paint', 'browser'] as const) h.desktop.toggleTaskWindow(target);
    h.desktop.showDesktop();
    expect([h.desktop.playerMinimized, h.desktop.calculatorMinimized, h.desktop.explorerMinimized]).toEqual([true, true, true]);
    h.desktop.showDesktop();
    expect([h.desktop.playerMinimized, h.desktop.calculatorMinimized, h.desktop.explorerMinimized]).toEqual([false, false, false]);
    for (const mode of ['tile', 'cascade'] as const) {
      h.desktop.arrangeDesktopWindows(mode);
      const places = (['explorer', 'calculator', 'notepad', 'paint', 'browser'] as const).map(target => JSON.stringify(h.desktop.getWindowPosition(target)));
      expect(new Set(places).size).withContext(mode).toBe(5);
    }
    h.desktop.closePlayerWindow();
    expect(h.desktop.playerMinimized).toBeTrue();
  });

  it('moves and resizes a window with the mouse without leaving the screen', () => {
    h.desktop.beginWindowDrag(mouse({ button: 2 }), 'explorer');
    expect(h.inside.dragState).toBeNull();
    h.desktop.setWindowPosition('explorer', { x: 100, y: 100 });
    h.desktop.beginWindowDrag(mouse({ clientX: 110, clientY: 105 }), 'explorer');
    h.desktop.onDocumentMouseMove(mouse({ clientX: 310, clientY: 205 }));
    expect(h.desktop.getWindowPosition('explorer')).toEqual({ x: 300, y: 200 });
    h.desktop.onDocumentMouseUp();
    h.desktop.setWindowSize('explorer', { width: 560, height: 420 });
    h.desktop.beginWindowResize(mouse({ clientX: 0, clientY: 0 }), 'explorer', 'left', 'top');
    h.desktop.onDocumentMouseMove(mouse({ clientX: -50, clientY: -40 }));
    expect(h.desktop.getWindowSize('explorer')).toEqual({ width: 610, height: 460 });
    expect(h.desktop.getWindowPosition('explorer')).toEqual({ x: 250, y: 160 });
    h.desktop.onDocumentMouseUp();
    h.desktop.toggleExplorerMaximize();
    h.desktop.beginWindowResize(mouse(), 'explorer', 'right', 'bottom');
    expect(h.inside.resizeState).toBeNull();
  });

  it('keeps every window on screen when the browser shrinks', () => {
    for (const target of ['explorer', 'manager', 'messenger', 'youtube', 'browser', 'minesweeper'] as const) h.desktop.setWindowPosition(target, { x: 5000, y: 5000 });
    h.desktop.onWindowResize();
    for (const target of ['explorer', 'manager', 'messenger', 'youtube', 'browser', 'minesweeper'] as const) {
      expect(h.desktop.getWindowPosition(target).x).withContext(target).toBeLessThan(1440);
    }
    h.desktop.toggleExplorerMaximize(); h.desktop.toggleMessengerMaximize(); h.desktop.toggleYoutubeMaximize(); h.desktop.toggleBrowserMaximize();
    h.desktop.onWindowResize();
    expect(h.desktop.explorerWindowSize.width).toBe(1440);
    for (const style of [h.desktop.explorerWindowStyle, h.desktop.messengerWindowStyle, h.desktop.youtubeWindowStyle, h.desktop.browserWindowStyle]) expect(style['width']).toBe('1440px');
    expect(h.desktop.musicManagerWindowStyle['left']).toContain('px');
    expect(h.desktop.minesweeperWindowStyle['left']).toContain('px');
    expect(h.desktop.desktopPanelStyle['transform']).toBe('none');
  });

  it('selects icons with a rectangle and drags them to a free cell', () => {
    h.desktop.beginDesktopSelection(mouse({ clientX: 0, clientY: 0 }));
    h.desktop.onDocumentMouseMove(mouse({ clientX: 100, clientY: 130 }));
    expect(h.desktop.desktopSelectionStyle()['width']).toBe('100px');
    h.desktop.onDocumentMouseUp();
    expect([...h.desktop.desktopSelectedIcons].sort()).toEqual(['explorer', 'music']);
    h.desktop.onDesktopWallpaperClick(mouse());
    expect(h.desktop.desktopSelectedIcons.size).withContext('the click that ends the selection keeps it').toBe(2);

    const icon = document.createElement('button');
    icon.className = 'np-desktop-icon'; icon.dataset['icon'] = 'explorer';
    const origin = { ...h.desktop.desktopIconPositions['explorer'] };
    h.desktop.beginDesktopIconPointer(mouse({ target: icon, clientX: 0, clientY: 0 }));
    h.desktop.onDocumentMouseMove(mouse({ clientX: 700, clientY: 0 }));
    h.desktop.onDocumentMouseUp();
    expect(h.desktop.desktopIconPositions['explorer']).toEqual({ x: origin.x + 700, y: origin.y });
    expect(h.desktop.desktopIconStyle('explorer')['left']).toBe(`${origin.x + 700}px`);
    h.desktop.closeExplorerWindow();
    h.desktop.runDesktopIcon('explorer', mouse());
    expect(h.desktop.desktopExplorerOpen).withContext('dropping is not opening').toBeFalse();
    h.desktop.beginDesktopIconPointer(mouse({ target: icon, ctrlKey: true }));
    expect(h.desktop.isDesktopIconSelected('explorer')).toBeFalse();
    jasmine.clock().tick(1);
    h.desktop.onDesktopWallpaperClick(mouse());
    expect(h.desktop.desktopSelectedIcons.size).toBe(0);
  });

  it('resizes the taskbar, the start menu and Winamp, and remembers it', () => {
    const drag = (kind: 'taskbar' | 'start-menu' | 'winamp', x: number, y: number) => {
      h.desktop.beginChromeResize(mouse(), kind);
      h.desktop.onDocumentMouseMove(mouse({ clientX: x, clientY: y }));
      h.desktop.onDocumentMouseUp();
    };
    drag('taskbar', 0, -500);
    expect(h.desktop.desktopTaskbarHeight).toBe(58);
    drag('start-menu', 50, -40);
    expect(h.desktop.desktopStartMenuSize).toEqual({ width: 520, height: 540 });
    expect(h.desktop.desktopStartMenuStyle['bottom']).toBe('58px');
    h.desktop.setSkin('winamp');
    drag('winamp', -275 * 0.4, 0);
    expect(h.desktop.winampScale).toBeCloseTo(1.25, 1);
    h.desktop.desktopTaskbarHeight = 32;
    h.inside.loadDesktopSizing();
    expect(h.desktop.desktopTaskbarHeight).toBe(58);
  });

  it('cycles through the skins and shades Winamp', () => {
    const seen = h.desktop.skinOptions.map(() => { h.desktop.cycleSkin(); return h.desktop.currentSkinName + h.desktop.currentSkinIcon; });
    expect(new Set(seen).size).toBe(5);
    h.desktop.setSkin('winamp-legacy');
    const tall = h.desktop.getWindowSize('player').height;
    h.desktop.toggleWaShade();
    expect(h.desktop.getWindowSize('player').height).toBeLessThan(tall);
    h.desktop.toggleWaWindow('eq'); h.desktop.toggleWaWindow('playlist');
    expect([h.desktop.waEqVisible, h.desktop.waPlVisible]).toEqual([false, false]);
    h.desktop.setWinampScale(1);
    expect(h.desktop.effectiveWinampScale).toBe(1);
  });

  it('previews the settings, cancels them and saves them', () => {
    h.desktop.openControlPanel();
    const value = structuredClone(h.desktop.settingsValue!);
    h.desktop.controlPanelOutputs.preview({ ...value, skin: 'winamp', wallpaper: 'forest' });
    expect(h.desktop.desktopWallpaperClass).toBe('np-wallpaper-forest');
    h.desktop.controlPanelOutputs.cancelled();
    expect([h.desktop.selectedWallpaper, h.desktop.playerSkin, h.desktop.settingsOpen]).toEqual(['xp', 'wmp', false]);
    h.desktop.openControlPanel();
    h.desktop.controlPanelOutputs.applied({ value: { ...value, wallpaper: 'sunset' }, close: true });
    expect(h.desktop.settingsOpen).toBeFalse();
    h.inside.loadDesktopPreferences();
    expect(h.desktop.selectedWallpaper).toBe('sunset');
    const full = spyOn(Storage.prototype, 'setItem').and.throwError('full');
    h.desktop.openControlPanel();
    h.desktop.applyDesktopSettings({ value, close: true });
    expect([h.desktop.settingsError, h.desktop.settingsOpen]).toEqual([true, true]);
    full.and.callThrough();
  });

  it('changes the wallpaper and rejects what is not a small picture', () => {
    const pick = (file?: any) => h.desktop.onWallpaperUpload({ target: { files: file ? [file] : [], value: 'x' } } as any);
    h.desktop.selectWallpaper('custom');
    expect(h.desktop.selectedWallpaper).toBe('xp');
    h.desktop.selectWallpaper('midnight');
    pick(); pick({ type: 'text/plain' });
    expect(h.desktop.wallpaperUploadError).toContain('imagen');
    pick({ type: 'image/png', size: 9e6 });
    expect(h.desktop.wallpaperUploadError).toContain('grande');
    h.desktop.paintOutputs.wallpaper('data:image/png;base64,AA');
    expect(h.desktop.desktopWallpaperStyle['backgroundImage']).toContain('data:image/png');
    h.desktop.resetWallpaper();
    expect(h.desktop.desktopWallpaperStyle).toEqual({});
    h.desktop.closeWallpaperSettings();
    expect(h.desktop.wallpaperUploadError).toBe('');
  });

  it('shows the month, the user and the tray', () => {
    h.desktop.toggleTrayPopup('calendar');
    expect(h.desktop.desktopTrayPopup).toBe('calendar');
    h.desktop.toggleTrayPopup('calendar');
    expect(h.desktop.desktopTrayPopup).toBeNull();
    h.desktop.shiftCalendarMonth(3);
    expect(h.desktop.calendarDays.some(day => day.today && day.currentMonth)).toBeFalse();
    h.desktop.goToToday();
    expect(h.desktop.calendarDays.filter(day => day.today).length).toBe(1);
    expect(h.desktop.calendarDays.length).toBe(42);
    expect([h.desktop.calendarMonthLabel, h.desktop.currentDateLabel].every(Boolean)).toBeTrue();
    expect([h.desktop.desktopUserName, h.desktop.desktopUserInitial, h.desktop.desktopUserRole, h.desktop.desktopAvatarUrl]).toEqual(['panel-test', 'P', 'Administrador', 'avatar.png']);
    h.desktop.toggleStartMenu();
    expect(h.desktop.desktopStartOpen).toBeTrue();
    h.desktop.logoffDesktop();
    expect(h.auth.logout).toHaveBeenCalled();
  });

  it('opens the menus of the programs and lets one be open at a time', () => {
    const button = document.createElement('button'), press = (app: any, name: string) => h.desktop.openAppMenu(app, name, mouse({ currentTarget: button, type: 'click' }));
    const run = (label: string) => { const entry = h.desktop.appMenu!.items.find(item => item.label === label); expect(entry).withContext(label).toBeDefined(); entry!.run!(); };
    for (const [app, names] of Object.entries(h.desktop.appMenus)) for (const name of names) {
      press(app, name);
      expect([h.desktop.appMenu?.name, !!h.desktop.appMenu?.items.length]).toEqual([app + ':' + name, true]);
    }
    h.desktop.appMenu = null; press('notepad', 'VIEW'); press('notepad', 'VIEW');
    expect(h.desktop.appMenu).withContext('pressing it again').toBeNull();
    const list = h.desktop.notepadList;
    press('notepad', 'VIEW'); run('WINDOWS.NOTEPAD_LIST');
    expect(h.desktop.notepadList).toBe(!list);
    press('manager', 'VIEW'); run('WINDOWS.MANAGER_STATS');
    expect([h.desktop.musicManagerOpen, h.desktop.musicManagerTab]).toEqual([true, 'stats']);
    press('winamp', 'MAIN');
    h.desktop.onDesktopWindowActivate({ type: 'pointerdown', target: document.createElement('div') } as any);
    expect(h.desktop.appMenu).withContext('pressing elsewhere').toBeNull();
  });

  it('makes the player and Music Manager as big as the screen and back', () => {
    h.desktop.openMusicManager();
    const before = { ...h.desktop.musicManagerWindowSize };
    h.desktop.toggleManagerMaximize();
    expect([h.desktop.musicManagerMaximized, h.desktop.musicManagerWindowSize.width]).toEqual([true, 1440]);
    h.desktop.toggleManagerMaximize();
    expect([h.desktop.musicManagerMaximized, h.desktop.musicManagerWindowSize]).toEqual([false, before]);
    h.desktop.togglePlayerMaximize();
    expect([h.desktop.playerMaximized, h.desktop.desktopPanelSize.width]).toEqual([true, 1440]);
    h.desktop.togglePlayerMaximize();
    expect(h.desktop.playerMaximized).toBeFalse();
    expect(h.desktop.desktopPanelSize.width).toBeLessThan(1440);
  });

  it('waits for the page of the browser, not for the empty frame', () => {
    const frame = document.createElement('iframe');
    h.desktop.navigateBrowser('wikipedia.org');
    h.desktop.onBrowserFrameLoad(frame);
    expect(h.desktop.browserLoading).toBeTrue();
    frame.setAttribute('src', 'about:blank'); h.desktop.onBrowserFrameLoad(frame);
    expect(h.desktop.browserLoading).toBeFalse();
  });

  it('plays minesweeper to a win and to a loss', () => {
    const { desktop } = h;
    const corner = desktop.minesBoard[0][0];
    desktop.revealMineCell(corner);
    expect(corner.mine).withContext('the first click is safe').toBeFalse();
    expect(desktop.minesBoard.flat().filter(cell => cell.mine).length).toBe(10);
    jasmine.clock().tick(2000);
    expect(desktop.minesElapsed).toBe(2);
    for (const cell of desktop.minesBoard.flat()) if (!cell.mine) desktop.revealMineCell(cell);
    expect([desktop.minesStatus, desktop.minesFace, desktop.minesFlagsLeft]).toEqual(['won', '😎', 0] as any);
    desktop.resetMinesweeper();
    expect(desktop.minesFace).toBe('🙂');
    desktop.revealMineCell(desktop.minesBoard[4][4]);
    const mine = desktop.minesBoard.flat().find(cell => cell.mine)!;
    desktop.toggleMineFlag(mouse(), mine);
    expect(desktop.minesFlagsLeft).toBe(9);
    desktop.revealMineCell(mine);
    expect(desktop.minesStatus).withContext('a flag protects').toBe('playing');
    desktop.toggleMineFlag(mouse(), mine);
    desktop.revealMineCell(mine);
    expect([desktop.minesStatus, desktop.minesFace]).toEqual(['lost', '😵']);
    desktop.toggleMineFlag(mouse(), corner);
    expect(desktop.minesFlagsLeft).toBe(10);
  });

  it('keeps the notes of each user and sends deleted ones to the bin', () => {
    const { desktop } = h;
    desktop.openNotepad();
    desktop.notepadText = 'hola';
    desktop.onNotepadInput(); desktop.onNotepadInput();
    jasmine.clock().tick(400);
    expect(desktop.notepadSaveStatus).toContain('SAVED');
    desktop.createNotepadFile();
    expect(desktop.notepadFiles.length).toBe(2);
    spyOn(window, 'prompt').and.returnValues('', 'lista');
    desktop.renameNotepadFile(); desktop.renameNotepadFile();
    expect(desktop.notepadFileName).toBe('lista.txt');
    const first = desktop.notepadFiles[0];
    desktop.selectNotepadFile(first.id);
    desktop.selectNotepadFile('nope');
    expect(desktop.notepadText).toBe('hola');
    h.user$.next({ username: 'otra', role: 'NAS_USER' });
    expect(desktop.notepadText).toBe('');
    expect(desktop.desktopUserRole).toBe('Usuario NAS');
    h.user$.next({ username: 'panel-test', role: 'ADMIN' });
    expect(desktop.notepadText).toBe('hola');
    desktop.deleteNotepadFile(first, mouse());
    expect([desktop.notepadFiles.length, desktop.recycleCount]).toEqual([1, 1]);
    desktop.deleteNotepadFile(desktop.notepadFiles[0]);
    expect(desktop.notepadFiles.length).withContext('one always remains').toBe(1);
    desktop.recycleOutputs.note({ id: 'n', name: desktop.notepadFiles[0].name, content: 'vuelve', deletedAt: 0 });
    expect(desktop.notepadText).toBe('vuelve');
    expect(desktop.notepadFileName).toContain('(2)');
    expect(desktop.byNotepadFile(0, desktop.notepadFiles[0])).toBe(desktop.notepadFiles[0].id);
    expect(desktop.notepadDiskLabel).toBe('panel-test (C:)');
    desktop.closeNotepad();
    expect(desktop.notepadOpen).toBeFalse();
  });

  it('starts clean when the stored notes and favourites are broken', () => {
    localStorage.setItem('everload.windows.disk.panel-test.notepad', '{');
    localStorage.setItem('everload.windows.browserFavorites.panel-test', '{');
    h.inside.loadNotepad(); h.inside.loadBrowserFavorites();
    expect(h.desktop.notepadFiles.length).toBe(1);
    expect(h.desktop.browserFavorites.length).toBe(3);
  });

  it('browses with history and favourites', () => {
    const { desktop } = h;
    desktop.openBrowser();
    expect(desktop.browserFrameUrl as any).toBe('https://example.com');
    desktop.navigateBrowser('wikipedia.org'); desktop.navigateBrowser('gatos y perros');
    expect(desktop.browserCurrentUrl).toBe('https://www.google.com/search?q=gatos%20y%20perros');
    desktop.browserForward(); desktop.browserBack();
    expect(desktop.browserCurrentUrl).toBe('https://wikipedia.org');
    desktop.browserBack(); desktop.browserBack(); desktop.browserForward();
    expect(desktop.browserCurrentUrl).toBe('https://wikipedia.org');
    desktop.browserRefresh(); desktop.onBrowserFrameLoad();
    expect(desktop.browserLoading).toBeFalse();
    desktop.addBrowserFavorite(); desktop.addBrowserFavorite();
    expect(desktop.browserFavorites.length).toBe(4);
    expect(desktop.isBrowserFavorite()).toBeTrue();
    desktop.removeBrowserFavorite(mouse(), desktop.browserFavorites[3]);
    expect(desktop.isBrowserFavorite()).toBeFalse();
    const open = spyOn(window, 'open');
    desktop.openBrowserExternal();
    expect(open).toHaveBeenCalledOnceWith('https://wikipedia.org', '_blank', 'noopener,noreferrer');
    desktop.browserHome();
    expect(desktop.browserAddress).toBe('https://example.com');
    desktop.browserAddress = ''; desktop.submitBrowserAddress();
    expect(desktop.browserCurrentUrl).toBe('https://example.com');
    desktop.navigateBrowser('javascript:alert(1)');
    expect(desktop.browserCurrentUrl).withContext('never runs a script').toMatch(/^https:/);
  });

  it('downloads from YouTube with progress, errors and cancelling', () => {
    const { desktop } = h;
    const save = spyOn<any>(desktop, 'triggerBlobDownload');
    desktop.startYoutubeDownload();
    expect(desktop.youtubeError).toContain('BAD_LINK');
    const events = new Subject<any>();
    h.http.get.and.returnValue(events);
    desktop.youtubeUrl = 'https://youtu.be/abcdefghijk';
    expect(desktop.youtubeThumbUrl).toContain('abcdefghijk');
    desktop.startYoutubeDownload();
    expect(h.http.get.calls.mostRecent().args[0]).toBe('http://back/api/downloadMusic');
    events.next({ type: HttpEventType.DownloadProgress, loaded: 1, total: 4 });
    expect(desktop.youtubeDownloads[0].progress).toBe(25);
    events.next({ type: HttpEventType.DownloadProgress, loaded: 1 });
    expect(desktop.youtubeDownloads[0].progress).toBe(31);
    events.next(new HttpResponse({ body: new Blob(), headers: new HttpHeaders({ 'content-disposition': "attachment; filename*=UTF-8''a%20b.mp3" }) }));
    expect(save).toHaveBeenCalledWith(jasmine.any(Blob), 'a b.mp3');
    expect(desktop.youtubeDownloading).toBeFalse();
    desktop.youtubeDownloadType = 'video';
    desktop.startYoutubeDownload(); desktop.cancelYoutubeDownload(); desktop.cancelYoutubeDownload();
    expect(desktop.youtubeDownloads[0].status).toBe('cancelled');
    h.http.get.and.returnValue(failure());
    desktop.startYoutubeDownload();
    expect(desktop.youtubeDownloads[0].status).toBe('failed');
  });

  it('saves the audio in the chosen folder and follows it to the end', fakeAsync(() => {
    const { desktop, music } = h, rock = { pathId: 2, sub: 'rock' };
    desktop.saveYoutubeAudioToNas(rock);
    expect(desktop.youtubeError).toContain('BAD_LINK');
    desktop.youtubeUrl = 'abcdefghijk';
    desktop.saveYoutubeAudioToNas({ pathId: null, sub: '' });
    expect(music.ytDlpQueue).not.toHaveBeenCalled();
    music.ytDlpQueue.and.returnValue(of({ jobId: 'j1' }));
    music.ytDlpJobStatus.and.returnValue(of({ status: 'RUNNING', progress: 40 }));
    desktop.savePlaceOutputs.save(rock); desktop.savePlaceOutputs.save(rock);
    expect(music.ytDlpQueue).toHaveBeenCalledWith('abcdefghijk', 'abcdefghijk', 2, 'rock', 'mp3');
    expect(desktop.youtubeDownloads.length).withContext('the same job only once').toBe(1);
    tick(1000);
    expect(desktop.youtubeDownloads[0].progress).toBe(40);
    desktop.cancelYoutubeDownload();
    expect(desktop.youtubeDownloads[0].status).withContext('cancelling is for the other downloads').toBe('downloading');
    music.ytDlpJobStatus.and.returnValue(failure());
    tick(2000);
    expect(desktop.youtubeDownloads[0].status).withContext('a cut in the network').toBe('downloading');
    const before = desktop.explorerRevision;
    music.ytDlpJobStatus.and.returnValue(of({ status: 'DONE', resultFilename: 'Uno.mp3' }));
    tick(2000);
    expect(desktop.youtubeDownloads[0]).toEqual(jasmine.objectContaining({ status: 'completed', progress: 100, filename: 'Uno.mp3' }));
    expect(desktop.explorerRevision).toBe(before + 1);
    music.ytDlpQueue.and.returnValue(of({ jobId: 'j2' }));
    music.ytDlpJobStatus.and.returnValue(throwError(() => ({ status: 404 })));
    desktop.saveYoutubeAudioToNas(rock); tick(1000);
    expect([desktop.youtubeDownloads[0].status, desktop.youtubeError]).toEqual(['failed', 'WINDOWS.YOUTUBE_XP_NAS_ERROR']);
    music.ytDlpQueue.and.returnValue(failure()); desktop.youtubeError = '';
    desktop.saveYoutubeAudioToNas(rock);
    expect(desktop.youtubeError).toContain('NAS_ERROR');
  }));

  it('tells about new songs, messages, buzzes and friends', () => {
    const { desktop } = h;
    const push = spyOn(desktop.balloons, 'push');
    h.player$.next({ currentTrack: song('1'), pathId: 1 });
    expect(push).withContext('not for the song already playing on arrival').not.toHaveBeenCalled();
    h.player$.next({ currentTrack: song('2', { title: 'Dos', artist: 'Ana' }), pathId: 1 });
    expect(push.calls.mostRecent().args[0].body).toBe('Dos — Ana');
    const group = { id: 8, name: 'Banda', type: 'GROUP' } as any;
    h.groups$.next([group, { id: 9, name: 'x', type: 'PRIVATE', privatePartnerUsername: 'beto' }]);
    h.alerts$.next({ content: 'hola', groupId: 8, groupName: 'Banda', senderName: 'beto', isPrivate: false });
    expect(push.calls.mostRecent().args[0].title).toBe('beto · Banda');
    push.calls.reset();
    desktop.openMessengerConversation(group);
    h.alerts$.next({ content: 'hola', groupId: 8 });
    expect(push).withContext('not when that chat is in front').not.toHaveBeenCalled();
    desktop.toggleConversationTask(desktop.messengerConversations[0]);
    h.alerts$.next({ content: 'Zumbido', groupId: 8 });
    expect(desktop.messengerConversations[0].buzzing).toBeTrue();
    jasmine.clock().tick(700);
    expect(desktop.messengerConversations[0].buzzing).toBeFalse();
    h.alerts$.next({ content: 'Zumbido', groupId: 77 });
    expect([desktop.messengerOpen, desktop.messengerBuzzing]).toEqual([true, true]);
    h.music.nowPlayingPanelOpen = false; h.sound.calls.reset();
    h.alerts$.next({ content: 'hola', groupId: 8 });
    expect(h.sound).not.toHaveBeenCalled();
  });

  it('shows in a balloon what happens to a song and lets it be undone', () => {
    const { desktop, notices } = h, current = () => desktop.balloons.current;
    expect(notices.onDesktop()).toBeTrue();
    h.inside.likedItems = [{ trackPath: 'a', nasPathId: 1 }];
    h.music.favoriteChanges$.next({ trackPath: 'a', nasPathId: 1, isFavorite: false, title: 'A' });
    expect([current()!.kind, current()!.title, h.inside.likedItems]).toEqual(['notice', 'NOTICE.UNLIKED {"count":1}', []]);
    desktop.onBalloon({ action: 'hold', item: current()! }); jasmine.clock().tick(20000);
    expect(current()).not.toBeNull();
    desktop.onBalloon({ action: 'release', item: current()! }); jasmine.clock().tick(6000);
    expect(current()).toBeNull();
    h.music.favoriteChanges$.next({ trackPath: 'a', nasPathId: 1, isFavorite: false });
    desktop.onBalloon({ action: 'next', item: current()! });
    expect(h.music.toggleFavorite).toHaveBeenCalledTimes(1);
    h.music.favoriteChanges$.next({ trackPath: 'a', nasPathId: 1, isFavorite: true });
    expect(h.inside.likedItems.length).toBe(1);
    desktop.onBalloon({ action: 'open', item: current()! });
    expect(current()).toBeNull();
    const retry = jasmine.createSpy(); notices.show({ kind: 'error', title: 'x', retry });
    desktop.onBalloon({ action: 'next', item: current()! });
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('acts on a click in a notice', () => {
    const { desktop } = h;
    const item = (values: object) => ({ kind: 'message', title: '', body: '', ...values }) as any;
    desktop.onBalloon({ action: 'next', item: item({}) });
    expect(h.music.playNextMain).toHaveBeenCalled();
    h.groups$.next([{ id: 9, name: 'x', type: 'PRIVATE', privatePartnerUsername: 'beto' }]);
    desktop.onBalloon({ action: 'open', item: item({ kind: 'online', username: 'beto' }) });
    expect(desktop.messengerConversations.map(conversation => conversation.group.id)).toEqual([9]);
    h.chat.startPrivateChat.and.returnValue(of({ id: 10, name: 'y', type: 'PRIVATE', privatePartnerUsername: 'nico' }));
    desktop.onBalloon({ action: 'open', item: item({ username: 'nico' }) });
    expect(desktop.conversationName(desktop.messengerConversations[1].group)).toBe('nico');
    h.chat.startPrivateChat.and.returnValue(failure());
    desktop.onBalloon({ action: 'open', item: item({ username: 'z' }) });
    expect(desktop.activeDesktopWindow).toBe('messenger');
    desktop.onBalloon({ action: 'open', item: item({ kind: 'song' }) });
    expect(desktop.activeDesktopWindow).toBe('player');
  });

  it('gives each conversation its own window', () => {
    const { desktop } = h;
    desktop.openMessengerConversation({ id: 1, name: 'Uno', type: 'GROUP' } as any);
    desktop.openMessengerConversation({ id: 2, name: 'Dos', type: 'GROUP' } as any);
    const [one, two] = desktop.messengerConversations;
    const position = { ...two.position };
    desktop.toggleConversationMaximize(two);
    expect(desktop.conversationStyle(two)['width']).toBe('1440px');
    desktop.onWindowResize();
    expect(two.size.width).toBe(1440);
    desktop.toggleWindowMaximize(two.target);
    expect(two.position).toEqual(position);
    desktop.toggleTaskWindow(two.target);
    expect(desktop.activeDesktopWindow).toBe(one.target);
    desktop.toggleTaskWindow('conversation-99');
    expect(desktop.activeDesktopWindow).toBe(one.target);
    desktop.setWindowSize(one.target, { width: 500, height: 420 });
    expect(desktop.getWindowSize(one.target)).toEqual({ width: 500, height: 420 });
    expect(desktop.windowFace(one.target)).toEqual({ icon: 'messenger', name: 'Uno' });
    h.groups$.next([{ id: 1, name: 'Renombrado', type: 'GROUP' }]);
    expect(one.group.name).toBe('Renombrado');
    expect(desktop.isMessengerUnread(one.group)).toBeTrue();
    desktop.arrangeDesktopWindows('cascade');
    desktop.openWindowMenu(one.target, 1, 1); desktop.runWindowMenuAction('close');
    expect(desktop.messengerConversations).toEqual([two]);
    h.user$.next({ username: 'otra' });
    expect(desktop.messengerConversations).toEqual([]);
  });

  it('buzzes the open chat', () => {
    h.chat.currentPollGroupId = 4;
    expect(h.desktop.messengerHasActiveConversation).toBeTrue();
    h.desktop.triggerMessengerBuzz();
    expect(h.chat.sendBuzz).toHaveBeenCalledOnceWith(4);
    jasmine.clock().tick(600);
    expect(h.desktop.messengerBuzzing).toBeFalse();
    h.desktop.closeMessengerWindow();
    h.desktop.openMessengerFromTask(); h.desktop.openMessengerFromTask();
    expect(h.desktop.messengerMinimized).toBeTrue();
    h.desktop.openMessengerContacts(); h.desktop.openMessengerGroup();
    h.desktop.onMessengerBuzzReceived({} as any);
    expect(h.desktop.messengerMinimized).toBeFalse();
    h.desktop.playMsnMessageSent();
    expect(h.sound.calls.mostRecent().args[1]).toBe(0.5);
  });

  it('starts the screensaver when nobody is there and hides it on a key', () => {
    const { desktop } = h;
    h.inside.lastActivity = Date.now() - 24 * 3600000;
    h.inside.checkInactivity();
    expect(desktop.screensaverActive).toBeTrue();
    desktop.dvdX = 5000; desktop.dvdY = 5000;
    h.inside.screensaverLoop();
    expect([desktop.dvdX, desktop.dvdY]).toEqual([1260, 840]);
    expect(desktop.dvdColor).toContain('hsl');
    desktop.onGlobalKeydown({ key: 'a' } as any);
    expect(desktop.screensaverActive).toBeFalse();
    for (const key of 'xbsod') desktop.onGlobalKeydown({ key } as any);
    expect(desktop.bsodActive).toBeTrue();
    desktop.onGlobalKeydown({ key: 'a' } as any);
    expect(desktop.bsodActive).toBeTrue();
    desktop.onGlobalKeydown({ key: 'Enter' } as any);
    expect(desktop.bsodActive).toBeFalse();
  });

  it('closes with Escape one layer at a time', () => {
    const { desktop } = h;
    desktop.openControlPanel(); desktop.openWindowMenu('explorer', 1, 1);
    desktop.onEscape();
    expect(desktop.settingsOpen).toBeFalse();
    desktop.onEscape();
    expect(desktop.windowMenu).toBeNull();
    desktop.toggleStartMenu(); desktop.onEscape();
    expect(desktop.desktopStartOpen).toBeFalse();
    desktop.openCtxMenu(mouse()); desktop.onEscape();
    expect(desktop.ctxMenuOpen).toBeFalse();
    desktop.onEscape();
    expect(desktop.isOpen).withContext('as in Windows, Escape never turns it off').toBeTrue();
  });

  it('opens the window menu from the keyboard and moves through it', () => {
    const { desktop, host } = h;
    document.body.appendChild(host);
    try {
      host.innerHTML = '<div class="np-window-system-menu"><button>1</button><button disabled>2</button><button>3</button></div>';
      const buttons = host.querySelectorAll('button');
      desktop.focusWindow('explorer');
      desktop.onDocumentKeydown(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true }));
      jasmine.clock().tick(1);
      expect(desktop.windowMenu?.target).toBe('explorer');
      expect(document.activeElement).toBe(buttons[0]);
      const press = (key: string) => desktop.onWindowMenuKeydown(new KeyboardEvent('keydown', { key }));
      press('ArrowDown'); expect(document.activeElement).toBe(buttons[2]);
      press('ArrowDown'); expect(document.activeElement).toBe(buttons[0]);
      press('ArrowUp'); expect(document.activeElement).toBe(buttons[2]);
      press('Home'); expect(document.activeElement).toBe(buttons[0]);
      press('End'); expect(document.activeElement).toBe(buttons[2]);
      press('x'); expect(desktop.windowMenu).not.toBeNull();
      press('Escape'); expect(desktop.windowMenu).toBeNull();
      desktop.openCtxMenu(mouse({ clientX: 9, clientY: 8 }));
      expect([desktop.ctxMenuOpen, desktop.ctxMenuX, desktop.ctxMenuY]).toEqual([true, 9, 8]);
      desktop.openWindowMenu('explorer', 1, 1);
      desktop.onDocumentClick({ target: document.body } as any);
      expect(desktop.windowMenu).toBeNull();
    } finally { host.remove(); }
  });

  it('takes a skin dropped on the desktop, but not on the explorer', () => {
    const files = { length: 1 } as any;
    const drag = (target: Element) => mouse({ target, dataTransfer: { types: ['Files'], files } });
    const explorer = document.createElement('div'); explorer.className = 'np-explorer-window';
    h.desktop.onSkinDragOver(drag(explorer)); h.desktop.onSkinDrop(drag(explorer));
    expect(h.desktop.waSkinsOpen).toBeFalse();
    h.desktop.onSkinDragOver(drag(document.createElement('div')));
    h.desktop.onSkinDragLeave({ relatedTarget: document.body } as any);
    expect(h.desktop.waSkinDrop).toBeTrue();
    h.desktop.onSkinDrop(drag(document.createElement('div')));
    expect([h.desktop.waSkinsOpen, h.desktop.waSkinFiles]).toEqual([true, files]);
    h.desktop.skinListOutputs.closed();
    expect(h.desktop.waSkinsOpen).toBeFalse();
    const skin = { name: 'Azul', dispose: jasmine.createSpy() } as any;
    h.desktop.skinListOutputs.imported(skin);
    expect([h.desktop.usesWaSkin, h.desktop.playerSkin]).toEqual([true, 'winamp']);
    h.desktop.skinViewOutputs.skins();
    expect(h.desktop.waSkinsOpen).toBeTrue();
  });
});
