import { CommonModule } from '@angular/common';
import { HttpEventType } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import qrcode from 'qrcode-generator';
import { Subscription } from 'rxjs';
import { AndroidRelease, AndroidReleaseService } from '../../services/android-release.service';
import { InfoHeaderComponent } from '../info-pages/info-header.component';

export interface NoteGroup { title: string; lines: string[]; }

/** Release notes are plain text: "- " starts a line of the list and the rest are its titles. */
export function noteGroups(text?: string | null): NoteGroup[] {
  const groups: NoteGroup[] = [];
  for (const raw of (text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = /^[-*•]\s*(.+)$/.exec(line);
    if (!bullet) groups.push({ title: line, lines: [] });
    else {
      if (!groups.length) groups.push({ title: '', lines: [] });
      groups[groups.length - 1].lines.push(bullet[1]);
    }
  }
  return groups;
}

@Component({
  selector: 'app-android-app', standalone: true, imports: [CommonModule, MatIconModule, TranslateModule, InfoHeaderComponent],
  templateUrl: './android-app.component.html',
  styleUrls: ['../info-pages/info-page.css', './android-app.component.css']
})
export class AndroidAppComponent implements OnInit, OnDestroy {
  readonly FEATURES = [{ id: 'OFFLINE', icon: 'download_done' }, { id: 'LYRICS', icon: 'lyrics' }, { id: 'TIMER', icon: 'bedtime' }];
  release: AndroidRelease | null = null;
  notes: NoteGroup[] = [];
  loading = true;
  downloading = false;
  percent = 0;
  error = '';
  qr = '';
  qrSize = 0;
  private file?: Subscription;

  constructor(private readonly releases: AndroidReleaseService) {}

  get minAndroid(): string { return /\d+/.exec(this.release?.minAndroidVersion || '')?.[0] ?? '8'; }

  ngOnInit(): void {
    this.drawCode(`${location.origin}/android-app`);
    this.loadRelease();
  }

  ngOnDestroy(): void { this.file?.unsubscribe(); }

  loadRelease(): void {
    this.loading = true;
    this.error = '';
    this.releases.getRelease().subscribe({
      next: release => {
        this.release = release;
        this.notes = noteGroups(release.releaseNotes);
        this.loading = false;
      },
      error: () => {
        this.error = 'ANDROID.LOAD_ERROR';
        this.loading = false;
      }
    });
  }

  download(): void {
    const release = this.release;
    if (!release?.available || this.downloading) return;
    this.downloading = true;
    this.percent = 0;
    this.error = '';
    this.file = this.releases.downloadApk().subscribe({
      next: event => {
        if (event.type === HttpEventType.DownloadProgress) {
          const total = event.total || release.sizeBytes;
          if (total) this.percent = Math.min(100, Math.floor(event.loaded / total * 100));
        } else if (event.type === HttpEventType.Response) {
          this.downloading = false;
          if (event.body) this.save(event.body, release.fileName || 'everload.apk');
        }
      },
      error: () => {
        this.error = 'ANDROID.DOWNLOAD_ERROR';
        this.downloading = false;
      }
    });
  }

  private save(file: Blob, name: string): void {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Some phones start saving a moment later.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  private drawCode(link: string): void {
    const code = qrcode(0, 'M');
    code.addData(link);
    code.make();
    this.qrSize = code.getModuleCount();
    for (let row = 0; row < this.qrSize; row++) for (let column = 0; column < this.qrSize; column++) {
      if (code.isDark(row, column)) this.qr += `M${column} ${row}h1v1h-1z`;
    }
  }
}
