import { HttpEventType } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { clearDesktopStorage, desktopHarness, DesktopHarness, song } from './now-playing-harness.spec';

const failure = (error?: string) => throwError(() => ({ error: { error }, message: 'red' }));
const mouse = (values: object = {}) => ({ clientX: 3, clientY: 4, preventDefault: () => {}, stopPropagation: () => {}, ...values }) as any;

describe('Windows desktop: NAS explorer', () => {
  let h: DesktopHarness;
  const folder = song('rock', { directory: true });
  const [a, b, c] = ['rock/a.mp3', 'rock/b.mp3', 'rock/c.mp3'].map(path => song(path));

  beforeEach(() => {
    clearDesktopStorage();
    h = desktopHarness();
    h.nas.getPaths.and.returnValue(of([{ id: 1, name: 'Música' }, { id: 2, name: 'Otra' }]));
    h.music.browse.and.returnValue(of({ items: [folder, a, b, c] }));
    h.desktop.ngOnInit();
    h.music.browse.calls.reset();
  });
  afterEach(() => { h.desktop.ngOnDestroy(); clearDesktopStorage(); });

  const select = (...items: typeof a[]) => { h.desktop.explorerSelectedPaths = new Set(items.map(item => item.path)); };

  it('walks through libraries and folders', () => {
    const { desktop } = h;
    expect([desktop.explorerPathName, desktop.explorerFolders.length, desktop.explorerTracks.length]).toEqual(['Música', 1, 3] as any);
    desktop.selectExplorerPath(1);
    expect(h.music.browse).withContext('already there').not.toHaveBeenCalled();
    desktop.selectExplorerPath(2); desktop.openExplorerFolder(a); desktop.openExplorerFolder(song('rock/80s', { directory: true }));
    expect(desktop.explorerCrumbs).toEqual(['rock', '80s']);
    desktop.goExplorerUp();
    expect(h.music.browse.calls.mostRecent().args).toEqual([2, 'rock', 0, 250]);
    desktop.goExplorerUp(); desktop.goExplorerUp();
    expect(h.music.browse).toHaveBeenCalledTimes(4);
    h.player$.next({ currentTrack: song('jazz/x.mp3'), pathId: 1 });
    desktop.openCurrentTrackFolder();
    expect([desktop.explorerPathId, desktop.explorerSubPath]).toEqual([1, 'jazz']);
    h.music.browse.and.returnValue(failure());
    desktop.loadExplorerItems();
    expect([desktop.explorerItems.length, desktop.explorerLoading]).toEqual([0, false] as any);
    expect(desktop.explorerError).toContain('No se pudo');
    h.nas.getPaths.and.returnValue(failure());
    h.inside.loadExplorerPaths();
    expect(desktop.explorerError).toContain('NAS Explorer');
  });

  it('selects like any file explorer', () => {
    const { desktop } = h;
    desktop.selectExplorerItem(a);
    expect(desktop.explorerSelectedItem?.path).toBe(a.path);
    desktop.selectExplorerItem(c, mouse({ shiftKey: true }));
    expect(desktop.explorerSelectionCount).toBe(3);
    desktop.selectExplorerItem(b, mouse({ ctrlKey: true }));
    expect(desktop.isExplorerItemSelected(b)).toBeFalse();
    desktop.selectExplorerItem(folder, mouse({ ctrlKey: true }));
    expect(desktop.explorerSelectedTracks.length).toBe(2);
    expect([desktop.explorerCanRename, desktop.explorerCanBulkOperate, desktop.explorerCanEditMetadata]).toEqual([false, true, false]);
    h.music.browse.and.returnValue(of({ items: [c] }));
    desktop.loadExplorerItems();
    expect([...desktop.explorerSelectedPaths]).toEqual([c.path]);
  });

  it('plays the folder from the chosen song', () => {
    h.desktop.playExplorerTrack(folder);
    expect(h.music.setQueue).not.toHaveBeenCalled();
    h.desktop.openExplorerCtxMenu(mouse(), b);
    h.desktop.explorerCtxPlay();
    expect(h.music.setQueue).toHaveBeenCalledOnceWith(1, [a, b, c], 1);
  });

  it('edits only the ticked fields of several songs', () => {
    const { desktop } = h;
    desktop.openExplorerMetadataEditor();
    expect(desktop.explorerMetadataEditorOpen).toBeFalse();
    select(a, b);
    desktop.openExplorerMetadataEditor(); desktop.saveExplorerMetadata();
    desktop.explorerMetadataFields.artist = true; desktop.saveExplorerMetadata();
    expect(h.nas.updateMetadata).withContext('needs a field and its value').not.toHaveBeenCalled();
    desktop.explorerMetadataValues.artist = ' Ana ';
    h.nas.updateMetadata.and.returnValues(of({}), failure());
    desktop.saveExplorerMetadata();
    expect(h.nas.updateMetadata.calls.first().args).toEqual([1, a.path, a.name, 'Ana', '', '']);
    expect(desktop.explorerMetadataResult).toContain('PARTIAL {"saved":1,"failed":1}');
    expect(desktop.explorerMetadataEditorOpen).toBeFalse();
  });

  it('creates, renames, moves and deletes', () => {
    const { desktop } = h;
    const ask = spyOn(window, 'prompt').and.returnValue(' nueva ');
    const sure = spyOn(window, 'confirm').and.returnValue(false);
    desktop.explorerCtxNewFolder();
    expect(h.nas.mkdir).toHaveBeenCalledOnceWith(1, 'nueva', undefined);
    select(a);
    desktop.renameExplorerItem(); desktop.explorerCtxRename();
    expect(h.nas.rename.calls.allArgs()).toEqual([[1, a.path, 'nueva'], [1, a.path, 'nueva']]);
    select(a, b);
    desktop.moveExplorerItem();
    expect(h.nas.move).toHaveBeenCalledTimes(2);
    desktop.deleteExplorerItem();
    expect(h.nas.trashFile).not.toHaveBeenCalled();
    sure.and.returnValue(true);
    desktop.deleteExplorerItem();
    expect(h.nas.trashFile).toHaveBeenCalledTimes(2);
    expect(desktop.explorerSelectionCount).toBe(0);
    desktop.openExplorerCtxMenu(mouse(), c); desktop.explorerCtxDelete();
    expect(h.nas.trashFile).toHaveBeenCalledTimes(3);
    ask.and.returnValue(null); select(a);
    desktop.createExplorerFolder(); desktop.renameExplorerItem(); desktop.moveExplorerItem(); desktop.explorerCtxRename();
    expect([h.nas.mkdir.calls.count(), h.nas.rename.calls.count(), h.nas.move.calls.count()]).toEqual([1, 2, 2]);
  });

  it('says why an operation failed', () => {
    const { desktop } = h;
    spyOn(window, 'prompt').and.returnValue('x'); spyOn(window, 'confirm').and.returnValue(true);
    const warn = spyOn(window, 'alert');
    for (const name of ['mkdir', 'rename', 'move', 'trashFile', 'copyFile', 'uploadFiles'] as const) h.nas[name].and.returnValue(failure(`mal ${name}`));
    const check = (run: () => void, text: string) => { select(a); run(); expect(desktop.explorerError).toBe(text); expect(desktop.explorerLoading).toBeFalse(); };
    check(() => desktop.createExplorerFolder(), 'mal mkdir');
    check(() => desktop.renameExplorerItem(), 'mal rename');
    check(() => desktop.moveExplorerItem(), 'mal move');
    check(() => desktop.deleteExplorerItem(), 'mal trashFile');
    check(() => desktop.onExplorerFilesSelected({ target: { files: [new File([], 'a')] } } as any), 'mal uploadFiles');
    select(a);
    desktop.openExplorerCtxMenu(mouse(), a); desktop.explorerCtxCopy(); desktop.explorerCtxPaste();
    desktop.explorerCtxCut(); desktop.explorerCtxPaste(); desktop.explorerCtxDelete(); desktop.explorerCtxRename();
    expect(warn.calls.allArgs().flat().map(text => String(text).split('mal ')[1])).toEqual(['copyFile', 'move', 'trashFile', 'rename']);
  });

  it('copies and cuts between folders', () => {
    const { desktop } = h;
    const warn = spyOn(window, 'alert');
    desktop.explorerCtxPaste(); desktop.explorerCtxCopy();
    expect(desktop.explorerClipboardLabel).toBe('');
    select(a, b); desktop.openExplorerCtxMenu(mouse(), a); desktop.explorerCtxCopy();
    expect(desktop.explorerClipboardLabel).toBe('2 elementos');
    desktop.explorerSubPath = 'jazz'; desktop.explorerCtxPaste();
    expect(h.nas.copyFile.calls.allArgs()).toEqual([[1, a.path, 1, 'jazz'], [1, b.path, 1, 'jazz']]);
    expect(desktop.explorerClipboard).toBeNull();
    desktop.openExplorerCtxMenu(mouse(), c); desktop.explorerCtxCut();
    expect(desktop.explorerClipboardLabel).toBe(c.name);
    desktop.explorerPathId = 2; desktop.explorerCtxPaste();
    expect(warn).toHaveBeenCalledTimes(1);
    desktop.explorerPathId = 1; desktop.explorerCtxPaste();
    expect(h.nas.move).toHaveBeenCalledOnceWith(1, c.path, 'jazz');
  });

  it('uploads files and folders and downloads them', () => {
    const { desktop } = h;
    h.nas.uploadFiles.and.returnValue(of({ type: HttpEventType.Sent }, { type: HttpEventType.Response }));
    const file = new File([], 'a.mp3');
    desktop.onExplorerFilesSelected({ target: { files: [] } } as any);
    desktop.onExplorerFilesSelected({ target: { files: [file] } } as any);
    desktop.onExplorerFolderSelected({ target: { files: [file] } } as any);
    expect(h.nas.uploadFiles.calls.allArgs()).toEqual([[1, undefined, [file], undefined], [1, undefined, [file], ['a.mp3']]]);
    expect(h.music.browse).toHaveBeenCalledTimes(2);
    const names: string[] = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) { names.push(this.download); });
    for (const item of [folder, a]) { desktop.openExplorerCtxMenu(mouse(), item); desktop.explorerCtxDownload(); }
    expect(names).toEqual(['rock.zip', a.name]);
  });

  it('changes nothing for those who only listen', () => {
    h.auth.canManageNas.and.returnValue(false);
    const ask = spyOn(window, 'prompt'), sure = spyOn(window, 'confirm');
    select(a);
    h.desktop.createExplorerFolder(); h.desktop.renameExplorerItem(); h.desktop.moveExplorerItem(); h.desktop.deleteExplorerItem();
    h.desktop.onExplorerFilesSelected({ target: { files: [new File([], 'a')] } } as any);
    h.desktop.onExplorerFolderSelected({ target: { files: [new File([], 'a')] } } as any);
    expect(ask).not.toHaveBeenCalled();
    expect(sure).not.toHaveBeenCalled();
    expect(h.nas.uploadFiles).not.toHaveBeenCalled();
  });
});
