import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject } from 'rxjs';
import { ChatService } from '../../services/chat.service';
import { PersonalStickersService } from '../chat/personal-stickers.service';
import { XpControlPanelComponent } from './xp-control-panel.component';
import { XpPaintComponent } from './xp-paint.component';

describe('Paint tools', () => {
  const key = 'everload.windows.paint.spec-tools';
  let paint: XpPaintComponent;
  const pixel = (x: number, y: number) => Array.from(paint.canvas.nativeElement.getContext('2d')!.getImageData(x, y, 1, 1).data.slice(0, 3));
  const at = (type: string, x: number, y: number, more: object = {}) => {
    const box = paint.canvas.nativeElement.getBoundingClientRect();
    return new PointerEvent(type, { button: 0, pointerId: 1, clientX: box.left + (x + .5) * box.width / paint.width, clientY: box.top + (y + .5) * box.height / paint.height, ...more });
  };
  const drag = (from: number[], to: number[], more: object = {}) => {
    paint.down(at('pointerdown', from[0], from[1])); paint.move(at('pointermove', to[0], to[1], more)); paint.up(at('pointerup', to[0], to[1]));
  };
  const open = () => {
    const fixture = TestBed.createComponent(XpPaintComponent);
    fixture.componentInstance.owner = 'spec-tools'; fixture.detectChanges();
    paint = fixture.componentInstance;
    spyOn(paint.canvas.nativeElement, 'setPointerCapture');
    paint.color = '#ff0000'; paint.second = '#0000ff';
    return fixture;
  };
  const red = [255, 0, 0], white = [255, 255, 255];

  beforeEach(() => {
    localStorage.removeItem(key);
    TestBed.configureTestingModule({ imports: [XpPaintComponent, TranslateModule.forRoot()], providers: [
      { provide: ChatService, useValue: { groups$: new BehaviorSubject([]) } }, { provide: PersonalStickersService, useValue: {} }] });
    open();
  });
  afterEach(() => { paint.clear(); paint.ngOnDestroy(); localStorage.removeItem(key); });

  it('draws by hand and erases with the second colour', () => {
    paint.tool = 'pencil'; drag([10, 10], [30, 10]);
    expect([pixel(20, 10), pixel(20, 12)]).toEqual([red, white]);
    paint.tool = 'brush'; paint.size = 8; drag([60, 60], [80, 60]);
    expect(pixel(70, 62)).toEqual(red);
    paint.tool = 'eraser'; drag([10, 10], [30, 10]);
    expect(pixel(20, 10)).toEqual([0, 0, 255]);
  });

  it('draws lines, boxes and circles, square with Shift', () => {
    paint.size = 1;
    paint.tool = 'line'; drag([10, 100], [40, 100]);
    expect(pixel(25, 100)).toEqual(red);
    paint.tool = 'rect'; drag([100, 100], [140, 120], { shiftKey: true });
    expect([pixel(120, 140), pixel(120, 120)]).toEqual([red, white]);
    paint.tool = 'ellipse'; drag([200, 100], [240, 120]);
    expect([pixel(200, 110), pixel(220, 110)]).toEqual([red, white]);
  });

  it('sprays around the pointer and picks colours from the sheet', () => {
    paint.tool = 'spray'; paint.size = 8; drag([100, 100], [100, 100]);
    let drops = 0;
    for (let x = 85; x < 115; x++) for (let y = 85; y < 115; y++) if (pixel(x, y)[1] === 0) drops++;
    expect(drops).toBeGreaterThan(5);
    paint.tool = 'pick';
    paint.down(at('pointerdown', 400, 300));
    expect(paint.color).toBe('#ffffff');
    paint.down(at('pointerdown', 400, 300, { button: 2 }));
    expect(paint.second).toBe('#ffffff');
  });

  it('writes text where it was pressed, or forgets it with Escape', () => {
    paint.tool = 'text'; paint.size = 8;
    paint.down(at('pointerdown', 50, 50));
    paint.text!.value = 'HHHH';
    paint.down(at('pointerdown', 300, 300));
    expect(paint.text).toBeNull();
    let inked = 0;
    for (let x = 50; x < 100; x++) for (let y = 50; y < 80; y++) if (pixel(x, y)[1] < 128) inked++;
    expect(inked).toBeGreaterThan(20);
    paint.down(at('pointerdown', 50, 50));
    paint.keydown(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(paint.text).toBeNull();
  });

  it('undoes and redoes with the keyboard', () => {
    paint.tool = 'fill'; paint.down(at('pointerdown', 5, 5));
    const press = (k: string, more: object = {}) => paint.keydown(new KeyboardEvent('keydown', { key: k, ctrlKey: true, ...more }));
    press('z'); expect(pixel(5, 5)).toEqual(white);
    press('y'); expect(pixel(5, 5)).toEqual(red);
    press('z'); press('Z', { shiftKey: true }); expect(pixel(5, 5)).toEqual(red);
    press('q'); expect(pixel(5, 5)).toEqual(red);
  });

  it('opens a picture that fits, saves it, and explains a broken file', async () => {
    const source = document.createElement('canvas');
    source.width = 1024; source.height = 384;
    const context = source.getContext('2d')!; context.fillStyle = '#00ff00'; context.fillRect(0, 0, 1024, 384);
    const blob = await new Promise<Blob>(resolve => source.toBlob(b => resolve(b!)));
    await paint.open({ files: [], value: '' } as any);
    await paint.open({ files: [new File([blob], 'a.png')], value: 'x' } as any);
    expect([pixel(256, 192), pixel(256, 10)]).toEqual([[0, 255, 0], white]);
    await paint.open({ files: [new File(['x'], 'a.png')], value: 'x' } as any);
    expect(paint.status).toBe('WINDOWS.PAINT_OPEN_ERROR');
    let name = '';
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) { name = this.download; });
    paint.save();
    expect(name).toBe('paint.png');
    const wallpaper = jasmine.createSpy();
    paint.wallpaper.subscribe(wallpaper);
    paint.asWallpaper();
    expect(wallpaper.calls.mostRecent().args[0]).toMatch(/^data:image\/png/);
  });

  it('recovers the drawing left half done', async () => {
    paint.tool = 'fill'; paint.down(at('pointerdown', 5, 5));
    paint.ngOnDestroy();
    expect(localStorage.getItem(key)).toMatch(/^data:image\/png/);
    open();
    for (let i = 0; i < 40 && !paint.drawn; i++) await new Promise(resolve => setTimeout(resolve, 25));
    expect(pixel(5, 5)).toEqual(red);
    expect(paint.name({ type: 'GROUP', name: 'G' } as any)).toBe('G');
  });
});

describe('Control panel of the desktop', () => {
  it('moves between tabs with the keyboard and accepts only reasonable wallpapers', async () => {
    const panel = new XpControlPanelComponent();
    const preview = jasmine.createSpy();
    panel.preview.subscribe(preview);
    const row = document.createElement('div');
    row.innerHTML = '<button role="tab"></button>'.repeat(4);
    const press = (k: string, index: number) => { panel.tabKey({ key: k, preventDefault: () => undefined, currentTarget: row.children[index] } as any, index); return panel.tab; };
    expect([press('ArrowRight', 0), press('End', 1), press('ArrowRight', 3), press('ArrowLeft', 0), press('Home', 2), press('x', 2)])
      .toEqual(['sounds', 'desktop', 'display', 'desktop', 'display', 'display']);
    const pick = (file?: File) => panel.upload({ files: file ? [file] : [], value: 'x' } as any);
    await pick();
    await pick(new File(['x'], 'a.txt', { type: 'text/plain' }));
    expect(panel.uploadError).toBeTrue();
    await pick(new File(['x'], 'a.png', { type: 'image/png' }));
    expect([panel.uploadError, panel.uploading]).toEqual([true, false]);
    expect(preview).not.toHaveBeenCalled();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4; canvas.getContext('2d')!.fillRect(0, 0, 4, 4);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!)));
    await pick(new File([blob], 'a.png', { type: 'image/png' }));
    expect(panel.uploadError).toBeFalse();
    expect(preview.calls.mostRecent().args[0].wallpaper).toBe('custom');
    panel.tab = 'appearance'; panel.reset();
    expect(panel.draft.wallpaper).not.toBe('custom');
    panel.toggleIcon('snake', false); expect(panel.draft.hiddenIcons).toContain('snake');
    panel.toggleIcon('snake', true); expect(panel.draft.hiddenIcons).not.toContain('snake');
  });
});
