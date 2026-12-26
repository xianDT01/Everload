import { CommonModule } from '@angular/common';
import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { catchError, concatMap, finalize, from, map, of, Subscription } from 'rxjs';
import { CareSong, LibraryCareDto, MusicMetadataDto, MusicService } from '../../../../services/music.service';
import { NotificationService } from '../../../../services/notification.service';
import { ModernStateService } from '../../modern-state.service';

type Section = 'DUPLICATES' | 'UNTAGGED' | 'NO_COVER';
interface Group { copies: CareSong[]; keep: string; }

/** Repeated songs, and songs without details or cover, with a way to fix them. */
@Component({
  selector: 'app-library-care', standalone: true, imports: [CommonModule, MatIconModule, RouterModule, TranslateModule],
  templateUrl: './library-care.component.html', styleUrls: ['./library-care.component.css']
})
export class LibraryCareComponent implements OnInit, OnDestroy {
  report: LibraryCareDto | null = null;
  groups: Group[] = [];
  section: Section = 'DUPLICATES';
  failed = false;
  /** Waiting for a yes before sending files to the bin. */
  asking: Group[] | null = null;
  working = false;
  done = 0;
  readonly identifying = new Set<string>();
  private sub: Subscription | null = null;
  private request?: Subscription;
  private pathId: number | null = null;

  constructor(private readonly music: MusicService, private readonly state: ModernStateService, private readonly notify: NotificationService, private readonly translate: TranslateService) {}

  get name(): string { return this.state.paths.find(path => path.id === this.pathId)?.name ?? ''; }
  get list(): CareSong[] { return (this.section === 'UNTAGGED' ? this.report?.untagged : this.report?.withoutCover) ?? []; }
  get total(): number { return (this.section === 'UNTAGGED' ? this.report?.totalUntagged : this.report?.totalWithoutCover) ?? 0; }

  ngOnInit(): void {
    this.sub = this.state.pathId$.subscribe(id => { this.pathId = id; if (id != null) this.check(); });
  }

  ngOnDestroy(): void { this.sub?.unsubscribe(); this.request?.unsubscribe(); }

  check(): void {
    if (this.pathId == null || this.working) return;
    this.request?.unsubscribe();
    this.report = null;
    this.failed = false;
    this.request = this.music.inspectLibrary(this.pathId).subscribe({
      next: report => { this.report = report; this.groups = report.duplicates.map(copies => ({ copies, keep: copies[0].path })); },
      error: () => this.failed = true,
    });
  }

  files(groups: Group[]): number { return groups.reduce((total, group) => total + group.copies.length - 1, 0); }
  weight(groups: Group[]): string {
    return this.size(groups.flatMap(group => group.copies.filter(song => song.path !== group.keep)).reduce((total, song) => total + song.size, 0));
  }

  @HostListener('document:keydown.escape') cancel(): void { if (!this.working) this.asking = null; }

  clean(): void {
    const groups = this.asking, pathId = this.pathId;
    if (!groups || pathId == null || this.working) return;
    this.working = true;
    this.done = 0;
    let moved = 0, failed = false;
    from(groups).pipe(
      concatMap(group => this.music.keepCopy(pathId, group.keep, group.copies.map(song => song.path).filter(path => path !== group.keep))
        .pipe(map(result => ({ group, trashed: result.trashed })), catchError(() => of({ group, trashed: 0 })))),
      finalize(() => {
        this.working = false;
        this.asking = null;
        this.state.invalidateOverview(pathId);
        this.notify.showToast(failed ? 'warning' : 'success', this.text('CARE.MOVED', { count: moved }), failed ? this.text('CARE.SOME_FAILED') : '');
        if (failed) this.check();
      }),
    ).subscribe(({ group, trashed }) => {
      this.done++;
      moved += trashed;
      if (trashed) this.groups = this.groups.filter(other => other !== group); else failed = true;
    });
  }

  play(song: CareSong): void { this.music.setQueue(this.pathId!, [this.track(song)], 0); }

  identify(song: CareSong): void {
    const pathId = this.pathId!;
    if (this.identifying.has(song.path)) return;
    this.identifying.add(song.path);
    this.music.fingerprintTrack(pathId, song.path).pipe(finalize(() => this.identifying.delete(song.path))).subscribe({
      next: result => {
        if (!result.found) { this.notify.showToast('warning', this.label(song), result.error || this.text('NAS.FINGERPRINT_NOT_FOUND')); return; }
        song.title = result.title || song.title;
        song.artist = result.artist || song.artist;
        if (result.coverEmbedded) this.music.invalidateTrackCover(pathId, song.path);
        this.state.invalidateOverview(pathId);
        if (this.section === 'UNTAGGED' ? song.title && song.artist : result.coverEmbedded) this.solved(song);
        this.notify.showToast('success', this.label(song), song.artist || '');
      },
      error: () => this.notify.showToast('error', this.label(song), this.text('ROOMS.FAILED')),
    });
  }

  label(song: CareSong): string { return song.title || song.path.slice(song.path.lastIndexOf('/') + 1); }
  folder(song: CareSong): string { return song.path.slice(0, Math.max(0, song.path.lastIndexOf('/'))) || '/'; }
  size(bytes: number): string {
    const [value, unit] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : [bytes / 1e6, 'MB'];
    return `${value.toLocaleString(this.translate.currentLang || undefined, { maximumFractionDigits: 1 })} ${unit}`;
  }
  time(seconds: number): string { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`; }
  byGroup(_: number, group: Group): string { return group.copies[0].path; }

  private solved(song: CareSong): void {
    if (this.section === 'UNTAGGED') { this.report!.untagged = this.report!.untagged.filter(other => other !== song); this.report!.totalUntagged--; }
    else { this.report!.withoutCover = this.report!.withoutCover.filter(other => other !== song); this.report!.totalWithoutCover--; }
  }

  private track(song: CareSong): MusicMetadataDto {
    return { name: this.label(song), path: song.path, directory: false, size: song.size, lastModified: '', title: this.label(song), artist: song.artist || '',
      album: song.album || '', duration: song.duration, format: song.format, hasCover: false, bpm: 0, source: 'nas', nasPathId: this.pathId! };
  }

  private text(key: string, params?: object): string { return this.translate.instant(key, params); }
}
