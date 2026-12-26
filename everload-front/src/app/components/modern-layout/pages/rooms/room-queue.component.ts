import { CommonModule } from '@angular/common';
import { Component, Input, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { catchError, debounceTime, distinctUntilChanged, EMPTY, finalize, map, merge, Observable, of, Subject, Subscription, switchMap, tap } from 'rxjs';
import { MusicService } from '../../../../services/music.service';
import { fromRoomTrack, RoomItem, RoomTrack, toRoomTrack } from '../../../../services/rooms.model';
import { RoomsService } from '../../../../services/rooms.service';
import { ModernStateService } from '../../modern-state.service';

interface Found { track: RoomTrack; added: boolean; }

/** The shared queue: search, add and vote. */
@Component({
  selector: 'app-room-queue', standalone: true, imports: [CommonModule, FormsModule, MatIconModule, TranslateModule],
  templateUrl: './room-queue.component.html', styleUrls: ['./room-queue.component.css']
})
export class RoomQueueComponent implements OnInit, OnDestroy {
  @Input() items: RoomItem[] = [];
  query = '';
  searching = false;
  library: Found[] = [];
  online: Found[] = [];
  readonly search$ = new Subject<string>();
  private sub?: Subscription;

  constructor(public rooms: RoomsService, private readonly music: MusicService, private readonly state: ModernStateService) {}

  ngOnInit(): void {
    this.sub = this.search$.pipe(
      map(query => query.trim()), debounceTime(350), distinctUntilChanged(),
      tap(query => { this.searching = query.length > 1; this.library = this.online = []; }),
      switchMap(query => {
        if (query.length < 2) return EMPTY;
        const pathId = this.state.pathId;
        // The own library answers at once; YouTube Music can take seconds.
        const library: Observable<(RoomTrack | null)[]> = pathId == null ? of([]) : this.music.search(pathId, undefined, query, 8).pipe(
          map(tracks => tracks.filter(track => !track.directory).map(track => toRoomTrack(track, pathId))), catchError(() => of([])));
        const online: Observable<(RoomTrack | null)[]> = this.music.searchYtMusic(query).pipe(
          map(result => this.music.toYtMusicQueue(result.items || []).slice(0, 10).map(track => toRoomTrack(track, 0))), catchError(() => of([])));
        return merge(library.pipe(tap(found => this.library = this.asFound(found))), online.pipe(tap(found => this.online = this.asFound(found))))
          .pipe(finalize(() => { if (query === this.query.trim()) this.searching = false; }));
      }),
    ).subscribe();
  }

  ngOnDestroy(): void { this.sub?.unsubscribe(); }

  typed(query: string): void {
    if (!query.trim()) this.library = this.online = [];
    this.search$.next(query);
  }
  clear(): void { this.query = ''; this.typed(''); }
  add(found: Found): void { found.added = true; this.rooms.addShared(found.track); }
  voted(item: RoomItem): boolean { return item.votes.includes(this.rooms.me); }
  cover(track: RoomTrack): string { return this.music.getPlaybackCoverUrl(fromRoomTrack(track), track.nasPathId ?? 0); }
  byId(_: number, item: RoomItem): string { return item.id; }

  private asFound(tracks: (RoomTrack | null)[]): Found[] {
    return tracks.filter((track): track is RoomTrack => !!track).map(track => ({ track, added: false }));
  }
}
