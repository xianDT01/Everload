import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';

const SCALES = [0.85, 1, 1.25, 1.5];
const MAX_OFFSETS = 500;
const LIMIT = 30;

/** Text size (shared) and timing correction (per song) of the Modern lyrics. */
@Injectable({ providedIn: 'root' })
export class ModernLyricsSettingsService {
  readonly changes$ = new Subject<void>();
  private level = this.readLevel();
  private readonly offsets = new Map<string, number>(this.readOffsets());

  get scale(): number { return SCALES[this.level]; }
  get canGrow(): boolean { return this.level < SCALES.length - 1; }
  get canShrink(): boolean { return this.level > 0; }

  resize(step: 1 | -1): void {
    this.level = Math.min(SCALES.length - 1, Math.max(0, this.level + step));
    this.save('modern_lyrics_size', String(this.level));
    this.changes$.next();
  }

  /** Seconds the lyrics run ahead of the song; negative delays them. */
  offset(path: string | undefined): number { return (path && this.offsets.get(path)) || 0; }

  nudge(path: string, seconds: number): void {
    this.setOffset(path, this.offset(path) + seconds);
  }

  setOffset(path: string, seconds: number): void {
    const value = Math.round(Math.min(LIMIT, Math.max(-LIMIT, seconds)) * 10) / 10;
    // Re-insert so the least recently adjusted songs are the ones dropped.
    this.offsets.delete(path);
    if (value) this.offsets.set(path, value);
    this.save('modern_lyrics_offsets', JSON.stringify([...this.offsets].slice(-MAX_OFFSETS)));
    this.changes$.next();
  }

  private readLevel(): number {
    const level = Number(this.read('modern_lyrics_size') ?? 1);
    return SCALES[level] ? level : 1;
  }

  private readOffsets(): [string, number][] {
    try {
      const saved = JSON.parse(this.read('modern_lyrics_offsets') || '[]');
      return Array.isArray(saved) ? saved.filter(item => Array.isArray(item) && typeof item[0] === 'string' && Number.isFinite(item[1])) : [];
    } catch { return []; }
  }

  private read(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  private save(key: string, value: string): void {
    try { localStorage.setItem(key, value); } catch { /* The choice still applies to this session. */ }
  }
}
