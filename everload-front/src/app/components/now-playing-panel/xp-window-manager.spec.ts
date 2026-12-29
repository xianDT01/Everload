import { fakeAsync, tick } from '@angular/core/testing';
import { NowPlayingPanelComponent } from './now-playing-panel.component';
import { readSession, snapZoneAt, WINDOW_FIELDS, XpWindowManager } from './xp-window-manager';
import { PresenceWatch, XpBalloonQueue } from './xp-balloon.component';

class Desk {
  [key: string]: any;
  messengerConversations: any[] = [];
  desktopTaskbarHeight = 32; activeDesktopWindow = 'player'; isDesktopWmp = true; isFullscreen = false; isWinampSkin = false; canManageNas = false;
  browserCurrentUrl = ''; browserAddress = ''; musicManagerTab = 'properties'; waShaded = false; waEqVisible = true; waPlVisible = true; settingsUser = 'spec-user';
  desktopExplorerOpen = true;
  places: Record<string, any> = {};
  order: string[] = Object.keys(WINDOW_FIELDS);
  constructor() { this.resetDesktopWindowPositions(); }
  resetDesktopWindowPositions() { for (const id of Object.keys(WINDOW_FIELDS)) this.places[id] = {position: {x: 100, y: 90}, size: {width: 500, height: 400}}; }
  private own(id: string) { return this.messengerConversations.find(item => item.target === id) ?? this.places[id]; }
  getWindowPosition(id: string) { return this.own(id).position; }
  getWindowSize(id: string) { return this.own(id).size; }
  setWindowPosition(id: string, value: any) { this.own(id).position = value; }
  setWindowSize(id: string, value: any) { this.own(id).size = value; }
  getWindowZIndex(id: string) { return 9500 + this.order.indexOf(id); }
  clampWindowSize(_: string, width: number, height: number) { return {width: Math.min(Math.max(300, width), 1184), height: Math.min(Math.max(200, height), 752)}; }
  clampWindowPosition(x: number, y: number) { return {x: Math.max(8, x), y: Math.max(8, y)}; }
  clampPlayerWindowPosition(x: number, y: number) { return {x, y}; }
  isWindowMaximized(id: string) { return !!this[WINDOW_FIELDS[id]?.maximized ?? '']; }
  canMaximizeWindow(id: string) { return !!WINDOW_FIELDS[id]?.maximized; }
  toggleWindowMaximize(id: string) {
    const {maximized, restore} = WINDOW_FIELDS[id] as any;
    if (this[maximized]) Object.assign(this.places[id], structuredClone(this[restore]));
    else { this[restore] = structuredClone(this.places[id]); this.places[id] = {position: {x: 0, y: 0}, size: {width: 1200, height: 768}}; }
    this[maximized] = !this[maximized];
  }
  focusWindow(id: string) { this.order = [...this.order.filter(item => item !== id), id]; this.activeDesktopWindow = id; }
  openMessengerConversation(group: any) {
    this.messengerConversations.push({target: 'conversation-' + group.id, group, position: {x: 1, y: 1}, size: {width: 620, height: 510}, minimized: false, maximized: false});
    this.focusWindow('conversation-' + group.id);
  }
}

describe('Windows desktop', () => {
  const key = 'everload.windows.session.spec-user';
  let desk: Desk, windows: XpWindowManager;
  const mouse = (clientX: number, clientY: number) => new MouseEvent('mousemove', {clientX, clientY});
  const drag = (id: string, from: [number, number], to: [number, number]) => {
    const state = {offsetX: 0, offsetY: 0};
    windows.beginDrag(id, mouse(...from));
    windows.dragMove(mouse(...to), state);
    windows.endDrag();
    return state;
  };
  const visit = () => { desk = new Desk(); windows = new XpWindowManager(desk as any); windows.restore(); };
  beforeEach(() => {
    localStorage.removeItem(key);
    spyOnProperty(window, 'innerWidth', 'get').and.returnValue(1200);
    spyOnProperty(window, 'innerHeight', 'get').and.returnValue(800);
    visit();
  });
  afterEach(() => localStorage.removeItem(key));

  it('recognises the edges of the screen', () => {
    expect(snapZoneAt(2, 300, 1200)).toBe('left');
    expect(snapZoneAt(1198, 300, 1200)).toBe('right');
    expect(snapZoneAt(600, 0, 1200)).toBe('max');
    expect(snapZoneAt(600, 300, 1200)).toBeNull();
  });
  it('docks to half the screen and gives the size back when dragged away', () => {
    drag('explorer', [150, 100], [1199, 300]);
    expect(desk.places['explorer']).toEqual({position: {x: 600, y: 0}, size: {width: 600, height: 768}});
    const state = drag('explorer', [900, 10], [700, 200]);
    expect(desk.places['explorer'].size).toEqual({width: 500, height: 400});
    expect(state.offsetX).toBe(250);
  });
  it('maximizes at the top and later restores the place it had before the drag', () => {
    drag('explorer', [150, 100], [600, 0]);
    expect(desk['explorerMaximized']).toBeTrue();
    desk.toggleWindowMaximize('explorer');
    expect(desk.places['explorer'].position).toEqual({x: 100, y: 90});
  });
  it('leaves fixed windows and plain clicks alone', () => {
    drag('minesweeper', [150, 100], [0, 300]);
    expect(desk.places['minesweeper'].size.width).toBe(500);
    desk.toggleWindowMaximize('explorer');
    windows.beginDrag('explorer', mouse(50, 10));
    expect(windows.dragMove(mouse(52, 11), {offsetX: 0, offsetY: 0})).toBeFalse();
    windows.endDrag();
    expect(desk['explorerMaximized']).toBeTrue();
  });
  it('comes back as it was left, including who was in front', () => {
    Object.assign(desk, {notepadOpen: true, calculatorOpen: true, calculatorMinimized: true, desktopExplorerOpen: false, browserOpen: true, browserCurrentUrl: 'https://example.org/'});
    desk.places['notepad'] = {position: {x: 333, y: 222}, size: {width: 480, height: 300}};
    desk.toggleWindowMaximize('browser');
    drag('paint', [150, 100], [0, 300]);
    desk.focusWindow('browser'); desk.focusWindow('notepad');
    windows.save();
    visit();
    expect(desk['notepadOpen']).toBeTrue();
    expect(desk.places['notepad']).toEqual({position: {x: 333, y: 222}, size: {width: 480, height: 300}});
    expect(desk['calculatorMinimized']).toBeTrue();
    expect(desk.desktopExplorerOpen).toBeFalse();
    expect(desk['browserMaximized']).toBeTrue();
    expect(desk['browserRestoreWindow'].size).toEqual({width: 500, height: 400});
    expect(desk.places['paint'].size.width).toBe(600);
    expect(desk.browserCurrentUrl).toBe('https://example.org/');
    expect(desk.activeDesktopWindow).toBe('notepad');
  });
  it('reopens conversations when their group arrives and keeps them if it is saved before', () => {
    desk.openMessengerConversation({id: 7});
    desk.messengerConversations[0].position = {x: 77, y: 66};
    windows.save(); visit();
    windows.adoptConversations([]);
    windows.save(); visit();
    windows.adoptConversations([{id: 7} as any, {id: 8} as any]);
    expect(desk.messengerConversations.map(item => item.target)).toEqual(['conversation-7']);
    expect(desk.messengerConversations[0].position).toEqual({x: 77, y: 66});
  });
  it('keeps the desktops of two accounts apart', () => {
    desk['notepadOpen'] = true; windows.save();
    desk.settingsUser = 'other-user'; windows.reset(); windows.restore();
    expect(desk['notepadOpen']).toBeFalse();
    expect(localStorage.getItem(key)).toContain('"id":"notepad","open":true');
  });
  it('drops damaged sessions and windows', () => {
    expect(readSession('{')).toBeNull();
    expect(readSession('{"version":1,"windows":[null,{"id":"nope"},{"id":"constructor","position":{"x":1,"y":1},"size":{"width":9,"height":9}}]}')!.windows).toEqual([]);
  });
  it('switches windows with the keyboard, minimized ones included', () => {
    Object.assign(desk, {notepadOpen: true, notepadMinimized: true});
    desk.focusWindow('notepad'); desk.focusWindow('player');
    const press = () => windows.keydown(new KeyboardEvent('keydown', {code: 'Backquote', key: 'º', ctrlKey: true, cancelable: true}));
    press();
    expect(windows.switcher!.targets).toEqual(['player', 'notepad', 'explorer']);
    windows.keyup(new KeyboardEvent('keyup', {key: 'Control'}));
    expect(desk.activeDesktopWindow).toBe('notepad');
    expect(desk['notepadMinimized']).toBeFalse();
    press(); windows.keydown(new KeyboardEvent('keydown', {key: 'Escape'}));
    windows.keyup(new KeyboardEvent('keyup', {key: 'Control'}));
    expect(desk.activeDesktopWindow).toBe('notepad');
  });
});

describe('Desktop keyboard', () => {
  it('reaches every shortcut from the only keydown listener Angular keeps per class', () => {
    const desktop = Object.create(NowPlayingPanelComponent.prototype), event = new KeyboardEvent('keydown');
    const all = ['onSwitcherKey', 'onGlobalKeydown', 'onWindowMenuShortcut'].map(name => spyOn(desktop, name as any));
    desktop.onDocumentKeydown(event);
    all.forEach(spy => expect(spy).toHaveBeenCalledOnceWith(event));
  });
});

describe('Notices by the clock', () => {
  it('shows one at a time and replaces the song instead of queueing it', fakeAsync(() => {
    const queue = new XpBalloonQueue(1000);
    queue.push({kind: 'song', title: '', body: 'A'}); queue.push({kind: 'online', title: 'Ana', body: '', username: 'ana'}); queue.push({kind: 'song', title: '', body: 'B'});
    expect(queue.current!.body).toBe('B');
    tick(1000); expect(queue.current!.kind).toBe('online');
    queue.hold(); tick(5000); expect(queue.current).not.toBeNull();
    queue.resume(); tick(1000); expect(queue.current).toBeNull();
  }));
  it('puts first what just happened to a song, and lets it keep its own time', fakeAsync(() => {
    const queue = new XpBalloonQueue(1000);
    queue.push({kind: 'online', title: 'Ana', body: '', username: 'ana'}); queue.push({kind: 'notice', title: 'Añadida', body: ''});
    tick(5000); expect(queue.current!.kind).toBe('notice');
    queue.drop('notice'); expect(queue.current!.kind).toBe('online');
    tick(1000); expect(queue.current).toBeNull();
  }));
  it('announces only those who arrive while it is watching', () => {
    const watch = new PresenceWatch(), online = (...names: string[]) => names.map(username => ({username, online: true}));
    expect(watch.arrivals(online('ana', 'bea'), 'me', 0)).toEqual([]);
    expect(watch.arrivals(online('ana', 'bea', 'cris', 'me'), 'me', 30000)).toEqual(['cris']);
    expect(watch.arrivals(online('dora'), 'me', 900000)).toEqual([]);
  });
});
