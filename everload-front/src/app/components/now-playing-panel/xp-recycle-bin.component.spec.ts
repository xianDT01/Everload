import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { NasService } from '../../services/nas.service';
import { NowPlayingPanelComponent } from './now-playing-panel.component';
import { XpRecycleBinComponent } from './xp-recycle-bin.component';
import { readDeletedNotes, writeDeletedNotes } from './xp-recycle-notes';

describe('Recycle bin', () => {
  const owner = 'spec-bin';
  const file = (id: string, deletedAt: number) => ({id, pathId: 1, pathName: 'Música', name: id + '.mp3', path: `a/b/${id}.mp3`, directory: false, size: 2048, deletedAt, deletedBy: 'ana'});
  const note = (id: string, deletedAt: number) => ({id, name: id + '.txt', content: 'hola', deletedAt});
  let nas: any, fixture: ComponentFixture<XpRecycleBinComponent>, bin: XpRecycleBinComponent;
  const create = (canManage = true) => {
    fixture = TestBed.createComponent(XpRecycleBinComponent); bin = fixture.componentInstance;
    fixture.componentRef.setInput('owner', owner); fixture.componentRef.setInput('nas', canManage); fixture.detectChanges();
  };
  beforeEach(() => {
    localStorage.removeItem('everload.windows.papelera.' + owner);
    nas = {trashItems: jasmine.createSpy().and.returnValue(of([file('x', 10), file('y', 30)])),
      restoreTrash: jasmine.createSpy().and.returnValue(of({})), purgeTrash: jasmine.createSpy().and.returnValue(of({}))};
    TestBed.configureTestingModule({imports: [XpRecycleBinComponent, TranslateModule.forRoot()], providers: [{provide: NasService, useValue: nas}]});
  });
  afterEach(() => localStorage.removeItem('everload.windows.papelera.' + owner));

  it('mixes songs and notes, newest first, and says where they were', () => {
    writeDeletedNotes(owner, [note('n', 20)]);
    create();
    expect(bin.rows.map(row => row.key)).toEqual(['nas:y', 'note:n', 'nas:x']);
    expect(bin.rows[0].place).toBe('Música/a/b');
    expect(bin.size(2048)).toContain('2');
  });
  it('never asks the NAS for people who cannot manage it', () => {
    writeDeletedNotes(owner, [note('n', 20)]);
    create(false);
    expect(nas.trashItems).not.toHaveBeenCalled(); expect(bin.rows.length).toBe(1);
  });
  it('restores the chosen ones and keeps in the list what failed', () => {
    writeDeletedNotes(owner, [note('n', 20)]);
    create();
    const notes: any[] = [], restored = jasmine.createSpy();
    bin.note.subscribe(value => notes.push(value)); bin.restored.subscribe(restored);
    nas.restoreTrash.and.callFake((_: number, id: string) => id === 'x' ? throwError(() => new Error()) : of({}));
    nas.trashItems.and.returnValue(of([file('x', 10)]));
    bin.toggleAll(true); bin.restore();
    expect(nas.restoreTrash.calls.allArgs()).toEqual([[1, 'y'], [1, 'x']]);
    expect(notes[0].content).toBe('hola'); expect(readDeletedNotes(owner)).toEqual([]);
    expect(restored).toHaveBeenCalledTimes(1);
    expect(bin.rows.map(row => row.key)).toEqual(['nas:x']);
    expect(bin.error).toBe('WINDOWS.BIN_RESTORE_ERROR');
  });
  it('asks before deleting for good', () => {
    create();
    const ask = spyOn(window, 'confirm').and.returnValue(false);
    bin.remove(bin.rows); expect(nas.purgeTrash).not.toHaveBeenCalled();
    ask.and.returnValue(true);
    bin.remove(bin.rows); expect(nas.purgeTrash).toHaveBeenCalledTimes(2);
  });

  describe('from the notepad', () => {
    let panel: any;
    beforeEach(() => {
      panel = Object.create(NowPlayingPanelComponent.prototype);
      Object.assign(panel, {authService: {getCurrentUser: () => ({username: owner}), canManageNas: () => false}, translate: {instant: (key: string) => key},
        notepadDiskPrefix: 'spec', notepadFiles: [{id: '1', name: 'uno.txt', content: 'viejo', updatedAt: 1}, {id: '2', name: 'dos.txt', content: 'otro', updatedAt: 1}],
        activeNotepadFileId: '1', notepadFileName: 'uno.txt', notepadText: 'recién escrito', recycleRevision: 0});
    });
    afterEach(() => localStorage.removeItem(`spec.${owner}.notepad`));
    it('keeps the last thing written and brings it back beside a note with the same name', () => {
      panel.deleteNotepadFile(panel.notepadFiles[0]);
      const [saved] = readDeletedNotes(owner);
      expect(saved.content).toBe('recién escrito'); expect(panel.recycleCount).toBe(1);
      panel.notepadFiles.push({id: '3', name: 'uno.txt', content: 'nuevo', updatedAt: 1});
      panel.restoreNote(saved);
      expect(panel.notepadFiles.map((item: any) => item.name)).toEqual(['dos.txt', 'uno.txt', 'uno (2).txt']);
      expect(panel.notepadText).toBe('recién escrito');
    });
    it('does not delete a note it cannot keep', () => {
      spyOn(window, 'alert');
      const store = Storage.prototype.setItem;
      spyOn(Storage.prototype, 'setItem').and.callFake(function(this: Storage, key: string, value: string) { if (key.includes('papelera')) throw new Error('full'); store.call(this, key, value); });
      panel.deleteNotepadFile(panel.notepadFiles[0]);
      expect(panel.notepadFiles.length).toBe(2); expect(window.alert).toHaveBeenCalled();
    });
  });
});
