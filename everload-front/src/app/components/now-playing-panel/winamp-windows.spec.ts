import { NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { listSkins } from './winamp-skin';
import { SHEET_SIZES } from './winamp-skin-sprites';
import { WinampSkinComponent } from './winamp-skin.component';
import { WinampSkinsComponent } from './winamp-skins.component';
import { WinampVisualizerComponent } from './winamp-visualizer.component';

function look(): any {
  const pictures: Record<string, HTMLCanvasElement> = {}, urls: Record<string, string> = {};
  for (const [name, [width, height]] of Object.entries(SHEET_SIZES)) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff'; context.fillRect(0, 0, width, height);
    pictures[name] = canvas; urls[name] = `data:${name}`;
  }
  return { name: 'spec', pictures, urls, visualizer: Array.from({ length: 24 }, (_, i) => `rgb(${i * 10},0,0)`), playlist: {}, shapes: {}, dispose: () => undefined };
}

describe('Winamp classic windows', () => {
  let panel: any;
  let skin: WinampSkinComponent;
  let player: any;
  const canvas = (width: number, height: number) => { const c = document.createElement('canvas'); c.width = width; c.height = height; return { nativeElement: c }; };
  const lit = (ref: any, colour: number[]) => {
    const { data } = ref.nativeElement.getContext('2d').getImageData(0, 0, ref.nativeElement.width, ref.nativeElement.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (colour.every((c, n) => data[i + n] === c)) count++;
    return count;
  };

  beforeEach(() => {
    player = { ...jasmine.createSpyObj('player', ['play', 'pause', 'cue']), getFrequencyData: () => new Uint8Array(64).fill(255), getTimeDomainData: () => new Uint8Array(64).fill(200) };
    panel = { ...jasmine.createSpyObj('panel', ['setWaEqBand', 'setWaPreamp', 'exportWaPreset', 'applyWaEqPreset', 'openExplorerWindow', 'setWinampScale']),
      activeDesktopWindow: 'player', state: { currentTrack: { title: 'Song', artist: 'Ana' }, currentTime: 65, duration: 125, playing: true },
      waRemainingTime: false, waShaded: false, waEqBands: [0, 6, 0, -6, 0, 0, 0, 0, 0, 12], waPreamp: 3, winampScale: 1,
      musicService: { mainPlayer: player, playPrevMain: jasmine.createSpy(), playNextMain: jasmine.createSpy() } };
    skin = new WinampSkinComponent(TestBed.inject(NgZone));
    skin.panel = panel; skin.skin = look();
  });
  afterEach(() => skin.ngOnDestroy());

  it('writes the title and the time, played or left', () => {
    expect([skin.track, skin.digits.join('')]).toEqual(['Ana - Song', '0105']);
    expect(skin.active).toBeTrue();
    panel.waRemainingTime = true;
    expect(skin.digits.join('')).toBe('0100');
    panel.state = null;
    expect([skin.track, skin.digits.length] as any[]).toEqual(['EverLoad', 0]);
  });

  it('cuts each drawing once from its sheet', () => {
    const art = skin.art('play', 'playDown');
    expect(art['--art']).toContain('data:CBUTTONS');
    expect(art['--down']).not.toBe(art['--art']);
    expect(skin.art('play', 'playDown')).toBe(art);
    expect(skin.digit('2')['--art']).toContain('-18px');
    expect(skin.slider('VOLUME', 1)['--art']).toContain('-405px');
    expect(skin.band(-12)).not.toEqual(skin.band(12));
    skin.skin = look();
    expect(skin.art('play', 'playDown')).not.toBe(art);
  });

  it('passes every control to the player', () => {
    for (const key of ['previous', 'next', 'play', 'pause', 'stop', 'eject']) skin.press(key);
    for (const spy of [panel.musicService.playPrevMain, panel.musicService.playNextMain, player.play, player.pause, player.cue, panel.openExplorerWindow]) expect(spy).toHaveBeenCalledTimes(1);
    expect([skin.level(0), skin.level(2)]).toEqual([3, 6]);
    skin.setLevel(0, '1'); skin.setLevel(3, '2');
    expect(panel.setWaPreamp).toHaveBeenCalledWith('1');
    expect(panel.setWaEqBand).toHaveBeenCalledWith(2, '2');
    const file: any = { click: jasmine.createSpy() };
    for (const value of ['open', 'save', 'Rock']) { const select: any = { value }; skin.preset(select, file); expect(select.value).toBe(''); }
    expect(file.click).toHaveBeenCalled(); expect(panel.exportWaPreset).toHaveBeenCalled(); expect(panel.applyWaEqPreset).toHaveBeenCalledWith('Rock');
    skin.resizeDouble(); panel.winampScale = 2; skin.resizeDouble();
    expect(panel.setWinampScale.calls.allArgs()).toEqual([[2], [1]]);
  });

  it('moves the window only from places that are not controls', () => {
    const stop = jasmine.createSpy();
    skin.grab({ target: document.createElement('button'), stopPropagation: stop } as any);
    skin.grab({ target: document.createElement('div'), stopPropagation: stop } as any);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('scrolls the list with its own handle', () => {
    const list: any = { scrollHeight: 300, clientHeight: 118, scrollTop: 91, getBoundingClientRect: () => ({ top: 0, height: 118 }) };
    skin.list = { nativeElement: list };
    skin.scrolled();
    expect(skin.handleTop).toBe(50);
    let held = false;
    const handle = { setPointerCapture: () => held = true, hasPointerCapture: () => held };
    const drag = (type: string, clientY: number) => skin.dragHandle({ type, clientY, pointerId: 1, currentTarget: handle, preventDefault: () => undefined } as any);
    drag('pointermove', 109);
    expect(list.scrollTop).toBe(91);
    drag('pointerdown', 9); drag('pointermove', 109);
    expect(list.scrollTop).toBe(182);
    list.scrollHeight = 100; skin.scrolled();
    expect(skin.handleTop).toBe(0);
  });

  it('paints the title, the spectrum, the wave and the curve', () => {
    const paint = (now: number) => (skin as any).paint(now);
    skin.marquee = canvas(154, 6); skin.scope = canvas(76, 16); skin.curve = canvas(113, 19);
    paint(300);
    expect(lit(skin.marquee, [255, 255, 255])).toBeGreaterThan(100);
    expect(lit(skin.scope, [30, 0, 0])).toBeGreaterThan(10);
    skin.wave = true; paint(600);
    expect(lit(skin.scope, [200, 0, 0]) + lit(skin.scope, [210, 0, 0]) + lit(skin.scope, [220, 0, 0])).toBeGreaterThan(20);
    panel.state = { ...panel.state, playing: false, currentTrack: { title: 'A very long title that does not fit in the little window' } };
    paint(900); const shift = (skin as any).shift; paint(1200);
    expect((skin as any).shift).toBe(shift + 1);
    expect(lit(skin.scope, [170, 0, 0])).toBe(0);
    skin.ngDoCheck(); skin.ngDoCheck();
    expect(lit(skin.curve, [255, 255, 255])).toBeGreaterThan(100);
  });
});

describe('Winamp skin chooser', () => {
  const owner = 'spec-chooser';
  let calls: jasmine.Spy;
  let chooser: WinampSkinsComponent;
  const node = { md5: 'a'.repeat(32), filename: 'Red_One.wsz', nsfw: false };
  const page = () => new Response(JSON.stringify({ data: { skins: { count: 100, nodes: [node] } } }));

  beforeEach(() => {
    calls = spyOn(window, 'fetch').and.callFake(async (url: any) => String(url).includes('graphql') ? page() : new Response('not a skin'));
    TestBed.configureTestingModule({ imports: [WinampSkinsComponent, TranslateModule.forRoot()] });
    chooser = TestBed.createComponent(WinampSkinsComponent).componentInstance;
    chooser.owner = owner;
  });
  afterEach(() => chooser.ngOnDestroy());

  it('explains a skin that is not one, downloaded, by surprise or from a file', async () => {
    const imported = jasmine.createSpy();
    chooser.imported.subscribe(imported);
    await chooser.surprise();
    expect(calls).not.toHaveBeenCalled();
    await chooser.load();
    expect(chooser.byId(0, chooser.skins[0])).toBe(node.md5);
    await chooser.wear(chooser.skins[0]);
    expect([chooser.error, chooser.wearing, chooser.worn]).toEqual(['WINAMP.SKIN_FORMAT', '', '']);
    chooser.error = '';
    await chooser.surprise();
    expect(chooser.error).toBe('WINAMP.SKIN_FORMAT');
    calls.and.rejectWith(new TypeError('offline'));
    await chooser.surprise();
    expect(chooser.error).toBe('WINAMP.SKIN_CATALOGUE');
    await chooser.add(null);
    await chooser.add([new File(['x'], 'a.wsz')] as any);
    expect(chooser.error).toBe('WINAMP.SKIN_FORMAT');
    expect(chooser.busy).toBeFalse();
    expect(imported).not.toHaveBeenCalled();
    expect(await listSkins(owner)).toEqual([]);
  });

  it('goes back to the own drawing when the skin in use is deleted', async () => {
    const chosen = jasmine.createSpy();
    chooser.chosen.subscribe(chosen);
    chooser.current = 'Gone';
    await chooser.remove('Other');
    expect(chosen).not.toHaveBeenCalled();
    await chooser.remove('Gone');
    expect(chosen).toHaveBeenCalledOnceWith(null);
    const closed = jasmine.createSpy();
    chooser.closed.subscribe(closed);
    chooser.escape(new Event('keydown'));
    expect(closed).toHaveBeenCalled();
  });

  it('asks for more near the end and waits for the person to stop typing', async () => {
    const load = spyOn(chooser, 'load').and.resolveTo();
    chooser.grid = { nativeElement: { scrollHeight: 2000, scrollTop: 0, clientHeight: 500 } } as any;
    chooser.more = true;
    chooser.scrolled();
    expect(load).not.toHaveBeenCalled();
    chooser.grid!.nativeElement.scrollTop = 1200;
    chooser.scrolled();
    expect(load).toHaveBeenCalledTimes(1);
    chooser.type('ma'); chooser.type('mario');
    await new Promise(resolve => setTimeout(resolve, 380));
    expect(chooser.search).toBe('mario');
    expect(load).toHaveBeenCalledTimes(2);
    chooser.look('mario');
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('Winamp visualizer window', () => {
  it('says there is nothing to draw without its own audio, and uses the full screen if allowed', async () => {
    const element = document.createElement('div');
    const view: any = new WinampVisualizerComponent({ mainPlayer: { visualizationAudio: null } } as any, TestBed.inject(NgZone));
    view.window = { nativeElement: element };
    await view.ngAfterViewInit();
    expect([view.loading, view.failed]).toEqual([false, false]);
    element.requestFullscreen = jasmine.createSpy().and.rejectWith(new Error('blocked'));
    await view.fullscreen();
    expect(element.requestFullscreen).toHaveBeenCalled();
  });

  it('admits that it failed when the graphics cannot start', async () => {
    const view: any = new WinampVisualizerComponent({ mainPlayer: { visualizationAudio: { context: {}, source: {} } } } as any, TestBed.inject(NgZone));
    view.canvas = { nativeElement: { getContext: () => null } };
    await view.ngAfterViewInit();
    expect([view.loading, view.failed]).toEqual([false, true]);
    expect(view.names.length).toBeGreaterThan(5);
  });
});
