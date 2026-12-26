import { ChangeDetectorRef } from '@angular/core';
import { HttpEventType } from '@angular/common/http';
import { ComponentFixture, fakeAsync, flush, TestBed, tick } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of, Subject, throwError } from 'rxjs';
import { MusicMetadataDto, MusicService } from '../../services/music.service';
import { NasService } from '../../services/nas.service';
import { clearDesktopStorage, song } from './now-playing-harness.spec';
import { clock, dateKey, freeName, readExplorerSettings, sortItems } from './xp-explorer-files';
import { XpExplorerComponent } from './xp-explorer.component';

const failure = (error?: string) => throwError(() => ({ error: { error } }));
const at = (path: string, extra: Partial<MusicMetadataDto> = {}) => song(path, { name: path.split('/').pop()!, ...extra });

describe('NAS Explorer like the one in XP', () => {
  let fixture: ComponentFixture<XpExplorerComponent>, explorer: XpExplorerComponent, box: HTMLElement, nas: jasmine.SpyObj<NasService>, music: jasmine.SpyObj<MusicService>;
  const rock = at('rock', { directory: true }), jazz = at('jazz', { directory: true }), a = at('a.mp3', { size: 3000, artist: 'Zoe', duration: 65 }), b = at('b.mp3', { size: 2000, artist: 'Ana' }), c = at('c.mp3', { size: 1000 });
  const names = () => Array.from(box.querySelectorAll('.item .label')).map(label => label.textContent);
  const draw = () => { const mark = () => { fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck(); fixture.detectChanges(); }; mark(); tick(); mark(); };
  const row = (name: string) => Array.from(box.querySelectorAll<HTMLElement>('.item')).find(item => item.querySelector('.label')?.textContent === name)!;
  const press = (key: string, extra: KeyboardEventInit = {}) => { const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }); box.querySelector('.files')!.dispatchEvent(event); draw(); return event; };
  const pick = (...items: MusicMetadataDto[]) => { explorer.selected = new Set(items.map(item => '1:' + item.path)); explorer.focused = '1:' + items[0].path; draw(); };
  const button = (text: string, within = '.dialog') => Array.from(box.querySelectorAll<HTMLButtonElement>(`${within} button`)).find(item => item.textContent!.includes(text))!;

  function begin(inputs: object = {}): void {
    fixture = TestBed.createComponent(XpExplorerComponent); explorer = fixture.componentInstance; box = fixture.nativeElement;
    for (const [name, value] of Object.entries({ user: 'ana', manage: true, ...inputs })) fixture.componentRef.setInput(name, value);
    document.body.appendChild(box); draw(); flush(); draw();
  }

  beforeEach(() => {
    clearDesktopStorage();
    nas = jasmine.createSpyObj('nas', { getPaths: of([{ id: 1, name: 'Música' }, { id: 2, name: 'Otra' }]), browse: of([]), mkdir: of({}), rename: of({}), move: of({}), copyFile: of({}), trashFile: of({}), updateMetadata: of({}),
      uploadFiles: of({ type: HttpEventType.Response }), downloadFile: of(new Blob()), downloadFolderZip: of(new Blob()) });
    music = jasmine.createSpyObj('music', { browse: of({ items: [b, rock, c, a, jazz], totalTracks: 3 }), search: of([]), setQueue: undefined, invalidateBrowseCache: undefined, getPlaybackCoverUrl: 'data:,' });
    TestBed.configureTestingModule({ imports: [XpExplorerComponent, TranslateModule.forRoot()], providers: [{ provide: NasService, useValue: nas }, { provide: MusicService, useValue: music }] });
  });
  afterEach(() => { fixture?.destroy(); box?.remove(); clearDesktopStorage(); });

  it('opens the first library with the folders first and says where it is', fakeAsync(() => {
    begin();
    expect(names()).toEqual(['jazz', 'rock', 'a.mp3', 'b.mp3', 'c.mp3']);
    expect(box.querySelector<HTMLInputElement>('.address input')!.value).toBe('Música');
    expect(box.querySelector('.status')!.textContent).toContain('XPX.OBJECTS');
    const seen: string[] = []; explorer.moved.subscribe(place => seen.push(place.title));
    row('rock').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); draw();
    expect(music.browse.calls.mostRecent().args).toEqual([1, 'rock', 0, 250]);
    expect(seen).toEqual(['rock']);
    flush();
  }));

  it('goes back, forward and up, also to My Computer', fakeAsync(() => {
    begin();
    explorer.go({ pathId: 1, sub: 'rock' }); explorer.go({ pathId: 1, sub: 'rock/80s' });
    explorer.goBack(); expect(explorer.place.sub).toBe('rock');
    explorer.goForward(); expect(explorer.place.sub).toBe('rock/80s');
    explorer.goForward(); explorer.goUp(); explorer.goUp();
    expect(explorer.place).toEqual({ pathId: 1, sub: '' });
    expect([...explorer.selected]).withContext('the folder one comes from').toEqual(['1:rock']);
    explorer.goUp(); draw();
    expect(names()).toEqual(['Música', 'Otra']);
    expect([explorer.parent, explorer.canAdd, explorer.canChange]).toEqual([null, false, false]);
    explorer.activate(explorer.shown[1]); draw();
    expect(explorer.place).toEqual({ pathId: 2, sub: '' });
    flush();
  }));

  it('asks for every page of a big folder', fakeAsync(() => {
    const many = Array.from({ length: 400 }, (_, index) => at(`s${index + 1}.mp3`));
    music.browse.and.callFake((_id: number, _sub?: string, page = 0) => of({ items: many.slice(page * 250, page * 250 + 250), totalTracks: 400, page, size: 250 }));
    begin();
    expect(music.browse).toHaveBeenCalledTimes(2);
    expect([explorer.shown.length, box.querySelectorAll('.item').length, explorer.shown[9].name]).toEqual([400, 300, 's10.mp3']);
    press('End');
    expect(row('s400.mp3').classList).toContain('selected');
    flush();
  }));

  it('follows a written address and says when it does not exist', fakeAsync(() => {
    begin();
    nas.browse.and.returnValue(of([{ name: 'Rock', path: 'Rock', directory: true, size: 0, lastModified: '' }]));
    explorer.travel('música\\rock'); expect(explorer.place).toEqual({ pathId: 1, sub: 'Rock' });
    explorer.travel('Música/nada'); draw();
    expect(box.querySelector('.dialog')!.textContent).toContain('XPX.NOT_FOUND');
    button('XPX.OK').click(); draw(); expect(explorer.dialog).toBeNull();
    explorer.travel('Nadie'); expect(explorer.dialog).not.toBeNull(); explorer.answer(false);
    explorer.travel('Otra'); expect(explorer.place.pathId).toBe(2);
    explorer.travel('WINDOWS.MY_COMPUTER'); expect(explorer.atTop).toBeTrue();
    nas.browse.and.returnValue(failure()); explorer.travel('Música/x'); expect(explorer.dialog).not.toBeNull();
    flush();
  }));

  it('selects with the mouse, Ctrl and Shift, and with the arrows', fakeAsync(() => {
    begin();
    const click = (name: string, extra: MouseEventInit = {}) => { row(name).querySelector('.label')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, ...extra })); draw(); };
    click('a.mp3'); click('c.mp3', { shiftKey: true }); expect(explorer.chosen.map(item => item.name)).toEqual(['a.mp3', 'b.mp3', 'c.mp3']);
    click('b.mp3', { ctrlKey: true }); expect(explorer.chosen.length).toBe(2);
    click('jazz'); expect(explorer.chosen).toEqual([jazz]);
    explorer.setView('details'); draw();
    press('ArrowDown'); expect(explorer.chosen).toEqual([rock]);
    press('ArrowDown', { shiftKey: true }); expect(explorer.chosen).toEqual([rock, a]);
    press('Home'); expect(explorer.chosen).toEqual([jazz]);
    press('b'); expect(explorer.chosen).toEqual([b]);
    press('a', { ctrlKey: true }); expect(explorer.chosen.length).toBe(5);
    pick(a); explorer.invert(); expect(explorer.chosen).toEqual([jazz, rock, b, c]);
    pick(rock); press('Enter'); expect(explorer.place.sub).toBe('rock');
    press('Backspace'); expect(explorer.place.sub).toBe('');
    flush();
  }));

  it('plays from the chosen song in the order that is seen', fakeAsync(() => {
    begin();
    explorer.sortBy('size'); explorer.sortBy('size'); draw();
    expect(names()).toEqual(['rock', 'jazz', 'a.mp3', 'b.mp3', 'c.mp3']);
    row('b.mp3').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(music.setQueue).toHaveBeenCalledOnceWith(1, [a, b, c], 1);
    pick(c); button('XPX.PLAY_CHOSEN', '.side').click(); expect(music.setQueue.calls.mostRecent().args).toEqual([1, [c], 0]);
    pick(rock); explorer.playChosen(); expect(music.setQueue.calls.mostRecent().args).toEqual([1, [a, b, c], 0]);
    music.browse.and.returnValue(of({ items: [], totalTracks: 0, page: 0, size: 250 })); explorer.playChosen(); draw();
    expect(box.querySelector('.dialog')!.textContent).toContain('XPX.NO_SONGS');
    flush();
  }));

  it('renames in place, keeps the ending and refuses forbidden names', fakeAsync(() => {
    begin();
    pick(a); press('F2');
    const input = () => box.querySelector<HTMLInputElement>('.item input')!;
    expect([input().value, input().selectionStart, input().selectionEnd]).toEqual(['a.mp3', 0, 1]);
    input().value = 'nueva'; input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); draw();
    expect(nas.rename).toHaveBeenCalledOnceWith(1, 'a.mp3', 'nueva.mp3');
    explorer.finishRename(a, 'otra'); expect(nas.rename).withContext('the blur that follows').toHaveBeenCalledTimes(1);
    pick(b); press('F2'); input().value = 'x'; const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); input().dispatchEvent(escape); draw();
    expect([explorer.renaming, escape.defaultPrevented, nas.rename.calls.count()]).toEqual([null, true, 1]);
    explorer.beginRename(); explorer.finishRename(b, 'a/b'); draw(); expect(box.querySelector('.dialog')!.textContent).toContain('XPX.BAD_NAME'); explorer.answer(false);
    nas.rename.and.returnValue(failure('ya existe')); pick(b); explorer.beginRename(); explorer.finishRename(b, 'c'); draw();
    expect(box.querySelector('.dialog')!.textContent).toContain('ya existe');
    flush();
  }));

  it('renames after a second slow click, but not after a double one', fakeAsync(() => {
    begin();
    const label = () => row('a.mp3').querySelector('.label')!, click = () => { label().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); draw(); };
    click(); tick(700); expect(explorer.renaming).toBeNull();
    click(); tick(700); expect(explorer.renaming).toBe('1:a.mp3'); explorer.renaming = null; draw();
    click(); label().dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); tick(700); expect(explorer.renaming).toBeNull();
    flush();
  }));

  it('creates a folder with a free name, ready to be renamed', fakeAsync(() => {
    begin();
    const made = at('WINDOWS.NAV_NEW_FOLDER (2)', { directory: true });
    explorer.items = [at('WINDOWS.NAV_NEW_FOLDER', { directory: true })];
    music.browse.and.returnValue(of({ items: [made], totalTracks: 0, page: 0, size: 250 }));
    explorer.newFolder(); draw();
    expect(nas.mkdir).toHaveBeenCalledOnceWith(1, made.name, undefined);
    expect(explorer.renaming).toBe('1:' + made.path);
    explorer.renaming = null; nas.mkdir.and.returnValue(failure('mal')); explorer.newFolder(); draw();
    expect(box.querySelector('.dialog')!.textContent).toContain('mal');
    flush();
  }));

  it('asks before deleting and tells what failed', fakeAsync(() => {
    begin(); let told = 0; explorer.trashed.subscribe(() => told++);
    pick(a, b); press('Delete'); button('XPX.NO').click(); draw();
    expect(nas.trashFile).not.toHaveBeenCalled();
    press('Delete'); nas.trashFile.and.returnValues(failure('en uso') as any, of({}) as any); button('XPX.YES').click(); draw();
    expect(nas.trashFile.calls.allArgs()).toEqual([[1, 'a.mp3'], [1, 'b.mp3']]);
    expect(told).toBe(1); expect(box.querySelector('.dialog')!.textContent).toContain('XPX.FAILED_SOME');
    flush();
  }));

  it('copies and moves, never over something without asking', fakeAsync(() => {
    begin();
    pick(a, b); press('c', { ctrlKey: true }); explorer.paste(); draw();
    expect(box.querySelector('.dialog')!.textContent).withContext('same folder').toContain('XPX.SAME_PLACE'); explorer.answer(false);
    nas.browse.and.returnValue(of([{ name: 'A.mp3', path: 'rock/A.mp3', directory: false, size: 1, lastModified: '' }]));
    explorer.go({ pathId: 1, sub: 'rock' }); draw(); press('v', { ctrlKey: true });
    expect(nas.copyFile).not.toHaveBeenCalled(); button('XPX.YES').click(); draw();
    expect(nas.copyFile.calls.allArgs()).toEqual([[1, 'a.mp3', 1, 'rock'], [1, 'b.mp3', 1, 'rock']]);
    expect(explorer.clipboard).withContext('a copy can be pasted again').not.toBeNull();
    explorer.go({ pathId: 1, sub: '' }); draw(); pick(c); press('x', { ctrlKey: true });
    expect(row('c.mp3').classList).toContain('cut');
    explorer.paste({ pathId: 2, sub: '' }); draw(); expect(box.querySelector('.dialog')!.textContent).toContain('XPX.OTHER_DRIVE'); explorer.answer(false);
    explorer.paste({ pathId: 1, sub: 'rock' }); draw();
    expect(nas.move).toHaveBeenCalledOnceWith(1, 'c.mp3', 'rock'); expect(explorer.clipboard).toBeNull();
    explorer.transfer('move', { items: [rock], pathId: 1 }, { pathId: 1, sub: 'rock/80s' }); draw();
    expect(box.querySelector('.dialog')!.textContent).toContain('XPX.INSIDE_SELF');
    flush();
  }));

  it('moves to a folder chosen in the tree', fakeAsync(() => {
    begin();
    nas.browse.and.returnValue(of([{ name: 'rock', path: 'rock', directory: true, size: 0, lastModified: '' }]));
    pick(a); explorer.pick('move'); draw();
    box.querySelectorAll<HTMLElement>('.picktree .sign')[1].click(); draw();
    Array.from(box.querySelectorAll<HTMLElement>('.picktree .name')).find(item => item.textContent!.includes('rock'))!.click(); draw();
    button('WINDOWS.NAV_MOVE').click(); draw();
    expect(nas.move).toHaveBeenCalledOnceWith(1, 'a.mp3', 'rock');
    flush();
  }));

  it('drags songs to a folder and takes files from the computer', fakeAsync(() => {
    begin();
    const drag = (type: string, target: Element, data = new DataTransfer(), extra: DragEventInit = {}) => { const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, ...extra }); target.dispatchEvent(event); draw(); return event; };
    drag('dragstart', row('a.mp3')); expect(drag('dragover', row('rock')).defaultPrevented).toBeTrue();
    expect(row('rock').classList).toContain('over'); drag('drop', row('rock'));
    expect(nas.move).toHaveBeenCalledOnceWith(1, 'a.mp3', 'rock');
    drag('dragstart', row('b.mp3')); drag('drop', row('rock'), undefined, { ctrlKey: true }); expect(nas.copyFile).toHaveBeenCalledOnceWith(1, 'b.mp3', 1, 'rock');
    drag('dragstart', row('b.mp3')); drag('drop', box.querySelector('.files')!); expect(nas.move).withContext('dropped where it was').toHaveBeenCalledTimes(1);
    const data = new DataTransfer(), file = new File(['x'], 'n.mp3'); data.items.add(file);
    drag('drop', row('jazz'), data); expect(nas.uploadFiles.calls.mostRecent().args).toEqual([1, 'jazz', [file], undefined]);
    flush();
  }));

  it('uploads with progress that can be stopped, and downloads', fakeAsync(() => {
    begin();
    const events = new Subject<any>(); nas.uploadFiles.and.returnValue(events); const file = new File(['x'], 'n.mp3');
    explorer.chosenFiles({ target: { files: [file], value: '' } } as any); events.next({ type: HttpEventType.UploadProgress, loaded: 5, total: 10 }); draw();
    expect(box.querySelector('.progress')!.getAttribute('aria-valuenow')).toBe('50');
    button('COMMON.CANCEL').click(); draw(); expect([events.observed, explorer.dialog]).toEqual([false, null]);
    nas.uploadFiles.and.returnValue(failure('lleno')); explorer.chosenFiles({ target: { files: [file], value: '' } } as any, true); draw();
    expect(box.querySelector('.dialog')!.textContent).toContain('lleno'); explorer.answer(false);
    const saved: string[] = []; spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) { saved.push(this.download); });
    pick(rock, a); explorer.download(); expect(saved).toEqual(['rock.zip', 'a.mp3']);
    flush();
  }));

  it('edits only the ticked tags', fakeAsync(() => {
    begin();
    pick(a, b); explorer.editTags(); draw(); const dialog = explorer.dialog as any;
    dialog.use.artist = true; expect(explorer.canSaveTags()).toBeFalse(); dialog.value.artist = ' Eva '; explorer.saveTags(); draw();
    expect(nas.updateMetadata.calls.allArgs()).toEqual([[1, 'a.mp3', 'a.mp3', 'Eva', '', ''], [1, 'b.mp3', 'b.mp3', 'Eva', '', '']]);
    pick(rock); explorer.editTags(); expect(explorer.dialog).toBeNull();
    flush();
  }));

  it('searches in the folder or everywhere and opens where a song is', fakeAsync(() => {
    begin();
    const found = at('rock/80s/x.mp3'); music.search.and.returnValue(of([found]));
    press('F3'); explorer.query = 'x'; explorer.search(); draw();
    expect(music.search).toHaveBeenCalledOnceWith(1, undefined, 'x', 300);
    expect(names()).toEqual(['x.mp3']); expect(box.querySelector('.item .c-place')!.textContent).toBe('Música\\rock\\80s');
    explorer.searchAll = true; explorer.search(); expect(music.search).toHaveBeenCalledTimes(3);
    explorer.openContaining(explorer.shown[0]); expect([explorer.place.sub, explorer.found]).toEqual(['rock/80s', null]);
    explorer.query = 'x'; explorer.search(); explorer.goBack(); expect([explorer.place.sub, explorer.found]).toEqual(['rock/80s', null]);
    music.search.and.returnValue(failure()); explorer.search(); draw(); expect(box.querySelector('.state.bad')!.textContent).toContain('XPX.SEARCH_ERROR');
    flush();
  }));

  it('has working menus with mouse and keyboard', fakeAsync(() => {
    begin();
    const bar = box.querySelectorAll<HTMLElement>('.menubar button');
    bar[0].click(); draw(); expect(button('XPX.OPEN', '.menu').disabled).toBeTrue();
    bar[2].dispatchEvent(new MouseEvent('mouseenter')); draw(); expect(explorer.menu!.id).toBe('view');
    button('XPX.V_DETAILS', '.menu').click(); draw();
    expect([explorer.settings.view, explorer.menu, !!box.querySelector('.files.details .head')]).toEqual(['details', null, true]);
    bar[1].click(); draw(); const key = (name: string) => { (document.activeElement ?? box).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })); draw(); };
    key('End'); expect(document.activeElement!.textContent).toContain('XPX.INVERT');
    key('ArrowRight'); expect(explorer.menu!.id).toBe('view'); key('ArrowLeft'); expect(explorer.menu!.id).toBe('edit');
    key('Escape'); expect(explorer.menu).toBeNull();
    bar[3].click(); draw(); button('XPX.FAV_ADD', '.menu').click(); draw(); expect(explorer.settings.favourites).toEqual([{ pathId: 1, sub: '', name: 'Música' }]);
    bar[3].click(); draw(); expect(button('XPX.FAV_REMOVE', '.menu')).toBeTruthy(); document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); expect(explorer.menu).toBeNull();
    let closed = 0; explorer.closed.subscribe(() => closed++); bar[0].click(); draw(); button('COMMON.CLOSE', '.menu').click(); expect(closed).toBe(1);
    for (const index of [4, 5]) { bar[index].click(); draw(); expect(box.querySelectorAll('.menu button').length).toBeGreaterThan(1); explorer.closeMenu(); draw(); }
    flush();
  }));

  it('has a menu for each thing and shows its properties', fakeAsync(() => {
    begin();
    row('rock').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); draw();
    expect(explorer.chosen).toEqual([rock]);
    nas.browse.and.returnValue(of([{ name: 'z', path: 'rock/z', directory: true, size: 0, lastModified: '' }, { name: 'y.mp3', path: 'rock/y.mp3', directory: false, size: 2048, lastModified: '' }]));
    button('XPX.PROPERTIES', '.menu').click(); draw(); expect(box.querySelector('.dialog')!.textContent).toContain('2 KB'); explorer.answer(false); draw();
    pick(a); press('Enter', { altKey: true }); button('XPX.SUMMARY').click(); draw(); expect(box.querySelector('.sheet')!.textContent).toContain('Zoe'); explorer.answer(false); draw();
    box.querySelector('.files')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); draw(); expect(button('WINDOWS.NAV_NEW_FOLDER', '.menu').disabled).toBeFalse();
    flush();
  }));

  it('changes nothing for those who only listen', fakeAsync(() => {
    begin({ manage: false });
    pick(a); press('Delete'); press('F2'); press('x', { ctrlKey: true }); explorer.newFolder(); explorer.pick('move'); explorer.upload(explorer.place, [new File([], 'x')]);
    explorer.transfer('move', { items: [a], pathId: 1 }, { pathId: 1, sub: 'rock' });
    expect([explorer.dialog, explorer.renaming, explorer.clipboard, box.textContent!.includes('WINDOWS.SIDE_FILE_TASKS')]).toEqual([null, null, null, false]);
    row('a.mp3').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); draw(); expect(button('COMMON.DELETE', '.menu')).toBeUndefined();
    expect(button('DOWNLOAD', '.menu')).toBeTruthy();
    flush();
  }));

  it('remembers the view and the panels, and says when the NAS does not answer', fakeAsync(() => {
    begin();
    explorer.setView('list'); explorer.togglePane('details'); explorer.toggleTree(); fixture.destroy(); begin();
    expect([explorer.settings.view, explorer.settings.closed, explorer.settings.side]).toEqual(['list', ['details'], 'folders']);
    expect(box.querySelector('app-xp-folder-tree')).not.toBeNull();
    music.browse.and.returnValue(failure()); explorer.refresh(); draw(); expect(box.querySelector('.state.bad')!.textContent).toContain('XPX.OPEN_ERROR');
    fixture.destroy(); nas.getPaths.and.returnValue(failure()); begin(); expect(box.querySelector('.state.bad')!.textContent).toContain('XPX.PATHS_ERROR');
    flush();
  }));

  it('opens the folder asked for from outside', fakeAsync(() => {
    begin({ start: { pathId: 2, sub: 'mix' } }); expect(explorer.place).toEqual({ pathId: 2, sub: 'mix' });
    fixture.componentRef.setInput('start', { pathId: 1, sub: 'rock' }); draw(); expect(explorer.place).toEqual({ pathId: 1, sub: 'rock' });
    music.browse.calls.reset(); fixture.componentRef.setInput('revision', 1); draw(); expect(music.browse).toHaveBeenCalledTimes(1);
    flush();
  }));

  it('sorts, names and reads what was kept', () => {
    expect(sortItems([at('10.mp3'), at('9.mp3'), jazz], 'name', true).map(item => item.name)).toEqual(['jazz', '10.mp3', '9.mp3']);
    expect(sortItems([a, b], 'artist', false)).toEqual([b, a]);
    expect([dateKey('02/01/2026 10:00') > dateKey('30/12/2025 10:00'), dateKey('')]).toEqual([true, '']);
    expect([clock(3725), clock(65), clock(0)]).toEqual(['1:02:05', '1:05', '']);
    expect(freeName('Nueva', ['nueva', 'Nueva (2)'])).toBe('Nueva (3)');
    expect(readExplorerSettings('{mal').view).toBe('tiles');
    expect(readExplorerSettings('{"view":"x","favourites":[1,{"pathId":1,"sub":"","name":"a"}],"status":false}')).toEqual(jasmine.objectContaining({ view: 'tiles', status: false, favourites: [{ pathId: 1, sub: '', name: 'a' }] as any }));
  });
});
