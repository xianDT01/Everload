import { ComponentFixture, discardPeriodicTasks, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of, Subject, throwError } from 'rxjs';
import { SetupService } from '../../services/setup.service';
import { FolderPickerComponent, PickedFolder } from './folder-picker.component';

describe('Folder picker', () => {
  let fixture: ComponentFixture<FolderPickerComponent>, picker: FolderPickerComponent, api: any, last: PickedFolder;
  const folder = (relativePath: string, names: string[] = [], songs = 0) => ({
    root: '/app/nas_storage', relativePath, readable: true, writable: true, songs, moreFolders: false,
    folders: names.map(name => ({ name, relativePath: relativePath ? relativePath + '/' + name : name })) });
  const tested = { problem: null, readable: true, writable: false, songs: 1, folders: 0, complete: true, freeBytes: 5 * 1024 ** 3, sample: null, user: 10001 };
  const $ = (selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement;

  beforeEach(() => {
    api = { storage: jasmine.createSpy().and.callFake((path: string) => of(path ? folder(path, [], 3) : folder('', ['Jazz', 'Rock']))),
      testStorage: jasmine.createSpy().and.returnValue(of(tested)) };
    TestBed.configureTestingModule({ imports: [FolderPickerComponent, TranslateModule.forRoot()], providers: [{ provide: SetupService, useValue: api }] });
    fixture = TestBed.createComponent(FolderPickerComponent); picker = fixture.componentInstance;
    picker.picked.subscribe(value => last = value);
  });
  async function start() { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); }

  it('chooses a folder by clicking on it, without typing any path', async () => {
    await start(); expect($('.guide')).toBeNull(); expect(last.path).toBe('');
    (fixture.nativeElement.querySelectorAll('.folder')[1] as HTMLElement).click(); await start();
    expect(last).toEqual({ path: 'Rock', name: 'Rock', readable: true, test: null }); expect($('.choice code').textContent).toBe('/app/nas_storage/Rock');
    $('.up').click(); await start(); expect(last.path).toBe('');
  });
  it('tests the folder and shows what EverLoad can do with it', async () => {
    await start(); $('.try').click(); await start();
    expect(last.test?.songs).toBe(1); expect($('.songs').textContent).toContain('1'); expect($('.result').textContent).toContain('FOLDERS.CANNOT_WRITE');
  });
  it('explains a permission problem with the command that fixes it', async () => {
    api.testStorage.and.returnValue(of({ ...tested, problem: 'NO_READ', readable: false }));
    await start(); picker.hostPath = "/mnt/it's/music/"; await picker.tryFolder(); fixture.detectChanges();
    expect(last.readable).toBeFalse(); expect($('.result pre').textContent).toBe("sudo chmod -R a+rX '/mnt/it'\\''s/music'");
  });
  it('forgets the test when another folder is opened and ignores late answers', async () => {
    await start(); const late = new Subject<any>(); api.testStorage.and.returnValue(late);
    const pending = picker.tryFolder(); await picker.open('Jazz'); late.next(tested); late.complete(); await pending;
    expect(picker.test).toBeNull(); expect(picker.testing).toBeFalse(); expect(last.path).toBe('Jazz');
  });
  it('writes the lines for Docker from the server path', async () => {
    await start(); picker.hostPath = '"C:\\Mi música\\"';
    expect(picker.configLine).toBe('EVERLOAD_MUSIC_DIR=C:/Mi música\nEVERLOAD_MUSIC_MODE=rw');
    picker.composeStyle = 'yaml'; picker.readOnly = true; expect(picker.configLine).toContain('- "C:/Mi música:/app/nas_storage:ro"');
  });
  it('warns about the two paths people confuse', async () => {
    await start();
    for (const [path, problem] of [['/app/nas_storage/x', 'INSIDE'], ['musica', 'RELATIVE'], ['//nas/musica', ''], ['/volume1/music', ''], ['D:\\Musica', ''], ['', '']]) {
      picker.hostPath = path; expect(picker.hostPathProblem).withContext(path).toBe(problem as any);
    }
  });
  it('waits for the folder, survives the restart and carries on by itself', fakeAsync(() => {
    api.storage.and.returnValue(of(folder(''))); fixture.detectChanges(); tick(); fixture.detectChanges();
    expect($('.guide')).toBeTruthy(); expect(picker.waiting).toBeTrue(); expect(last.readable).toBeFalse();
    api.storage.and.returnValue(throwError(() => new Error('restarting'))); tick(5000); expect(picker.failed).toBeFalse(); expect(picker.guide).toBeTrue();
    api.storage.and.returnValue(of(folder('', ['Rock']))); tick(5000); fixture.detectChanges();
    expect(picker.waiting).toBeFalse(); expect($('.connected')).toBeTruthy(); expect(last.readable).toBeTrue();
    fixture.destroy(); discardPeriodicTasks();
  }));
  it('explains the permission instead of waiting when the connected folder is locked', fakeAsync(() => {
    api.storage.and.returnValue(of(folder(''))); fixture.detectChanges(); tick(); fixture.detectChanges(); expect(picker.waiting).toBeTrue();
    picker.hostPath = '/mnt/nas/musica';
    api.storage.and.returnValue(of({ ...folder(''), readable: false })); api.testStorage.and.returnValue(of({ ...tested, problem: 'NO_READ', readable: false }));
    tick(5000); fixture.detectChanges();
    expect(picker.waiting).toBeFalse(); expect($('.guide')).toBeNull(); expect($('.connected')).toBeNull();
    expect($('.result pre').textContent).toBe("sudo chmod -R a+rX '/mnt/nas/musica'"); expect(last.readable).toBeFalse();
    fixture.destroy(); discardPeriodicTasks();
  }));
  it('stops asking when it is closed', fakeAsync(() => {
    api.storage.and.returnValue(of(folder(''))); fixture.detectChanges(); tick(); fixture.destroy();
    const calls = api.storage.calls.count(); tick(20000); expect(api.storage.calls.count()).toBe(calls);
  }));
  it('says so when the folder cannot be checked', async () => {
    api.storage.and.returnValue(throwError(() => new Error('down'))); await start();
    expect(picker.failed).toBeTrue(); expect($('[role=alert]')).toBeTruthy(); expect(last.readable).toBeFalse();
  });
});
