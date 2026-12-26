import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { catchError, concatMap, from, map, of, Subscription, toArray } from 'rxjs';
import { NasService, NasTrashItem } from '../../services/nas.service';
import { DeletedNote, readDeletedNotes, writeDeletedNotes } from './xp-recycle-notes';

interface Row { key: string; name: string; place: string; icon: 'folder' | 'audio_file' | 'description'; size: number; deletedAt: number; by?: string; file?: NasTrashItem; note?: DeletedNote }

/** The inside of the recycle bin: songs and folders deleted from the NAS, and notes. */
@Component({
  selector: 'app-xp-recycle-bin', standalone: true, imports: [CommonModule, MatIconModule, TranslateModule],
  templateUrl: './xp-recycle-bin.component.html', styleUrls: ['./xp-recycle-bin.component.css']
})
export class XpRecycleBinComponent implements OnChanges, OnDestroy {
  @Input() owner = '';
  @Input() nas = false;
  /** Changes when something new is deleted. */
  @Input() revision = 0;
  @Output() count = new EventEmitter<number>();
  @Output() note = new EventEmitter<DeletedNote>();
  @Output() restored = new EventEmitter<void>();
  rows: Row[] = [];
  selected = new Set<string>();
  loading = false;
  busy = false;
  error = '';
  private request?: Subscription;

  constructor(private readonly service: NasService, private readonly translate: TranslateService) {}

  get chosen(): Row[] { return this.rows.filter(row => this.selected.has(row.key)); }
  get total(): number { return this.rows.reduce((sum, row) => sum + row.size, 0); }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['owner']) { this.rows = []; this.selected.clear(); }
    if (!this.busy) this.load();
  }
  ngOnDestroy(): void { this.request?.unsubscribe(); }

  load(keepError = false): void {
    if (!keepError) this.error = '';
    this.request?.unsubscribe();
    if (!this.nas) { this.show([]); return; }
    this.loading = !this.rows.length;
    this.request = this.service.trashItems().subscribe({
      next: files => this.show(files),
      error: () => { this.show([]); this.error = 'WINDOWS.BIN_LOAD_ERROR'; }
    });
  }

  private show(files: NasTrashItem[]): void {
    this.loading = false;
    this.rows = [
      ...files.map((file): Row => {
        const folder = file.path.split('/').slice(0, -1).join('/');
        return {key: 'nas:' + file.id, name: file.name, place: file.pathName + (folder ? '/' + folder : ''), icon: file.directory ? 'folder' : 'audio_file', size: file.size, deletedAt: file.deletedAt, by: file.deletedBy, file};
      }),
      ...readDeletedNotes(this.owner).map((note): Row => ({key: 'note:' + note.id, name: note.name, place: this.translate.instant('WINDOWS.NOTEPAD'), icon: 'description', size: new Blob([note.content]).size, deletedAt: note.deletedAt, note}))
    ].sort((a, b) => b.deletedAt - a.deletedAt);
    this.selected = new Set(this.rows.map(row => row.key).filter(key => this.selected.has(key)));
    this.count.emit(this.rows.length);
  }

  toggle(row: Row): void { if (!this.selected.delete(row.key)) this.selected.add(row.key); }
  toggleAll(on: boolean): void { this.selected = new Set(on ? this.rows.map(row => row.key) : []); }

  restore(): void {
    this.run(this.chosen, row => this.service.restoreTrash(row.file!.pathId, row.file!.id), row => this.note.emit(row.note!), 'WINDOWS.BIN_RESTORE_ERROR', true);
  }
  remove(rows = this.chosen): void {
    if (!rows.length || this.busy) return;
    const text = rows.length === 1 ? this.translate.instant('WINDOWS.BIN_DELETE_ONE', {name: rows[0].name}) : this.translate.instant('WINDOWS.BIN_DELETE_MANY', {count: rows.length});
    if (!window.confirm(text)) return;
    this.run(rows, row => this.service.purgeTrash(row.file!.pathId, row.file!.id), () => {}, 'WINDOWS.BIN_DELETE_ERROR');
  }

  /** One at a time, going on after a failure; what failed stays in the list. */
  private run(rows: Row[], file: (row: Row) => ReturnType<NasService['purgeTrash']>, note: (row: Row) => void, message: string, restoring = false): void {
    if (!rows.length || this.busy) return;
    this.busy = true; this.error = '';
    const notes = rows.filter(row => row.note), gone = new Set(notes.map(row => row.note!.id));
    let failed = 0;
    if (notes.length) {
      if (writeDeletedNotes(this.owner, readDeletedNotes(this.owner).filter(item => !gone.has(item.id)))) notes.forEach(note);
      else failed += notes.length;
    }
    from(rows.filter(row => row.file)).pipe(
      concatMap(row => file(row).pipe(map(() => true), catchError(() => of(false)))), toArray()
    ).subscribe(results => {
      failed += results.filter(done => !done).length;
      this.busy = false;
      if (restoring && results.some(done => done)) this.restored.emit();
      this.load(true);
      if (failed) this.error = message;
    });
  }

  size(bytes: number): string {
    const unit = bytes >= 1073741824 ? 3 : bytes >= 1048576 ? 2 : bytes >= 1024 ? 1 : 0;
    return `${(bytes / 1024 ** unit).toLocaleString(this.translate.currentLang || 'es', {maximumFractionDigits: unit ? 1 : 0})} ${['B', 'KB', 'MB', 'GB'][unit]}`;
  }
  byKey(_: number, row: Row): string { return row.key; }
}
