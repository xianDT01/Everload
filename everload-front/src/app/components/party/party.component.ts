import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { catchError, debounceTime, distinctUntilChanged, EMPTY, map, Observable, of, Subject, Subscription, switchMap, tap, timer } from 'rxjs';

interface GuestSong { id: string; title: string; artist?: string | null; coverUrl?: string | null; votes: number; voted: boolean; mine: boolean; added?: boolean; }
interface GuestView { room: string; emoji: string; name: string; current: GuestSong | null; queue: GuestSong[]; left: number; }

const REFRESH_MS = 6000;

/** What somebody sees on their phone after scanning the code of a party: the queue, and adding to it. */
@Component({
  selector: 'app-party', standalone: true, imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './party.component.html', styleUrls: ['./party.component.css']
})
export class PartyComponent implements OnInit, OnDestroy {
  view: GuestView | null = null;
  name = '';
  /** Translation key of what went wrong. */
  error = '';
  over = false;
  busy = false;
  query = '';
  searching = false;
  results: GuestSong[] = [];
  readonly search$ = new Subject<string>();
  private code = '';
  private token: string | null = null;
  private readonly subs = new Subscription();

  constructor(private readonly http: HttpClient, private readonly route: ActivatedRoute) {}

  private get url(): string { return `/api/party/${encodeURIComponent(this.code)}`; }
  private get key(): string { return `ev_party_${this.code}`; }
  private get params() { return { token: this.token! }; }

  ngOnInit(): void {
    this.code = this.route.snapshot.paramMap.get('code') ?? '';
    this.token = sessionStorage.getItem(this.key);
    this.subs.add(timer(0, REFRESH_MS).subscribe(() => { if (this.token && !this.over && !document.hidden) this.refresh(); }));
    this.subs.add(this.search$.pipe(map(query => query.trim()), debounceTime(500), distinctUntilChanged(),
      tap(query => { this.results = []; this.searching = query.length > 1; }),
      switchMap(query => query.length < 2 ? EMPTY : this.find(query))).subscribe());
  }

  ngOnDestroy(): void { this.subs.unsubscribe(); }

  enter(): void {
    const name = this.name.trim();
    if (!name || this.busy) return;
    this.busy = true;
    this.error = '';
    this.http.post<{ token: string }>(this.url, { name }).subscribe({
      next: pass => { this.busy = false; this.token = pass.token; sessionStorage.setItem(this.key, pass.token); this.refresh(); },
      error: error => { this.busy = false; this.failed(error); },
    });
  }

  typed(query: string): void {
    if (query.trim().length < 2) this.results = [];
    this.search$.next(query);
  }

  add(song: GuestSong): void {
    if (song.added || !this.view?.left) return;
    song.added = true;
    this.send(`/queue/${song.id}`, () => song.added = false);
  }

  vote(song: GuestSong): void { this.send(`/vote/${song.id}`); }
  byId(_: number, song: GuestSong): string { return song.id; }

  /** Looks in the library and, if it has little, also in YouTube Music. */
  private find(query: string): Observable<unknown> {
    const search = (online: boolean) => this.http.get<GuestSong[]>(`${this.url}/search`, { params: { ...this.params, query, online } });
    return search(false).pipe(catchError(error => { this.failed(error); return of([] as GuestSong[]); }), switchMap(library => {
      this.results = library;
      if (library.length >= 5) { this.searching = false; return EMPTY; }
      return timer(750).pipe(switchMap(() => search(true)), catchError(() => of([] as GuestSong[])), tap(online => {
        this.searching = false;
        this.results = [...library, ...online];
      }));
    }));
  }

  private refresh(): void {
    this.http.get<GuestView>(this.url, { params: this.params }).subscribe({ next: view => this.view = view, error: error => this.failed(error) });
  }

  private send(path: string, undo?: () => void): void {
    this.http.post<GuestView>(this.url + path, {}, { params: this.params }).subscribe({
      next: view => { this.view = view; this.error = ''; },
      error: error => { undo?.(); this.failed(error); },
    });
  }

  private failed(error: HttpErrorResponse): void {
    if (error.status === 404 && !error.url?.includes('/queue/') && !error.url?.includes('/vote/')) { this.over = true; return; }
    if (error.status === 403) { this.token = null; this.view = null; sessionStorage.removeItem(this.key); return; }
    if (error.status === 429) return;
    this.error = error.status === 409 ? 'PARTY.WAIT' : 'ROOMS.FAILED';
  }
}
