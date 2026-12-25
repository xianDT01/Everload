import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { ChatService } from '../../services/chat.service';
import { PersonalStickersService } from '../chat/personal-stickers.service';
import { XpPaintComponent } from './xp-paint.component';
import { ellipsePoints, floodFill, linePoints } from './xp-paint-tools';

describe('Paint', () => {
  const group = {id: 5, type: 'PRIVATE', name: 'x', privatePartnerUsername: 'ana'} as any;
  let chat: any, stickers: any;
  const create = () => {
    const fixture = TestBed.createComponent(XpPaintComponent);
    fixture.componentInstance.owner = 'spec-paint'; fixture.detectChanges();
    return fixture;
  };
  const pixel = (paint: XpPaintComponent, x: number, y: number) => Array.from(paint.canvas.nativeElement.getContext('2d')!.getImageData(x, y, 1, 1).data.slice(0, 3));
  const click = (paint: XpPaintComponent, x: number, y: number, button = 0) => {
    const box = paint.canvas.nativeElement.getBoundingClientRect();
    paint.down(new PointerEvent('pointerdown', {button, pointerId: 1, clientX: box.left + x * box.width / 512 + .1, clientY: box.top + y * box.height / 384 + .1}));
  };
  beforeEach(() => {
    localStorage.removeItem('everload.windows.paint.spec-paint');
    chat = {groups$: new BehaviorSubject([group]), sendSticker: jasmine.createSpy().and.returnValue(of({}))};
    stickers = {packs: jasmine.createSpy().and.resolveTo([]), createPack: jasmine.createSpy().and.resolveTo({id: 3, name: 'Paint'}), upload: jasmine.createSpy().and.resolveTo({id: 'custom-1'})};
    TestBed.configureTestingModule({imports: [XpPaintComponent, TranslateModule.forRoot()], providers: [{provide: ChatService, useValue: chat}, {provide: PersonalStickersService, useValue: stickers}]});
  });
  afterEach(() => localStorage.removeItem('everload.windows.paint.spec-paint'));

  it('fills only the enclosed area', () => {
    const image = new ImageData(9, 9);
    image.data.fill(255);
    const dot = (x: number, y: number) => image.data.set([0, 0, 0, 255], (y * 9 + x) * 4);
    for (let i = 2; i <= 6; i++) { dot(i, 2); dot(i, 6); dot(2, i); dot(6, i); }
    floodFill(image, {x: 4, y: 4}, '#ff0000');
    const red = Array.from({length: 81}, (_, i) => image.data[i * 4] === 255 && image.data[i * 4 + 1] === 0).filter(Boolean).length;
    expect(red).toBe(9);
    floodFill(image, {x: 40, y: 4}, '#00ff00');
  });
  it('draws lines and ellipses without gaps', () => {
    expect(linePoints({x: 0, y: 0}, {x: 3, y: 1}).length).toBe(4);
    const points = ellipsePoints({x: 0, y: 0}, {x: 20, y: 10});
    expect(points.every((point, i) => { const next = points[(i + 1) % points.length]; return Math.abs(point.x - next.x) < 2 && Math.abs(point.y - next.y) < 2; })).toBeTrue();
  });
  it('fills, undoes and redoes, and right click uses the second colour', () => {
    const paint = create().componentInstance;
    paint.tool = 'fill'; paint.color = '#ff0000'; paint.second = '#0000ff';
    click(paint, 20, 20); expect(pixel(paint, 100, 100)).toEqual([255, 0, 0]);
    click(paint, 20, 20, 2); expect(pixel(paint, 100, 100)).toEqual([0, 0, 255]);
    paint.undo(); expect(pixel(paint, 100, 100)).toEqual([255, 0, 0]);
    paint.undo(); expect(pixel(paint, 100, 100)).toEqual([255, 255, 255]);
    paint.redo(); expect(pixel(paint, 100, 100)).toEqual([255, 0, 0]);
  });
  it('sends the drawing as a sticker of the Paint pack and opens the conversation', async () => {
    const paint = create().componentInstance, opened = jasmine.createSpy();
    paint.conversation.subscribe(opened);
    paint.groupId = 5;
    await paint.send([group]); expect(stickers.upload).not.toHaveBeenCalled();
    paint.tool = 'fill'; click(paint, 1, 1);
    await paint.send([group]);
    expect(stickers.createPack).toHaveBeenCalledOnceWith('Paint', false);
    expect(stickers.upload.calls.mostRecent().args[1]).toBe(3);
    expect(chat.sendSticker).toHaveBeenCalledOnceWith(5, 'custom-1');
    expect(opened).toHaveBeenCalledOnceWith(group);
  });
  it('says so when it cannot send', async () => {
    const paint = create().componentInstance;
    chat.sendSticker.and.returnValue(throwError(() => new Error()));
    paint.groupId = 5; paint.tool = 'fill'; click(paint, 1, 1);
    await paint.send([group]);
    expect(paint.status).toBe('WINDOWS.PAINT_SEND_ERROR'); expect(paint.sending).toBeFalse();
  });
  it('brings back the unfinished drawing', async () => {
    const first = create();
    first.componentInstance.tool = 'fill'; first.componentInstance.color = '#00ff00'; click(first.componentInstance, 1, 1);
    first.destroy();
    const paint = create().componentInstance;
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(pixel(paint, 50, 50)).toEqual([0, 255, 0]);
  });
});
