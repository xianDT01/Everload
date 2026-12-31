import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Subject, catchError, concatMap, distinctUntilChanged, from, map, of, switchMap, toArray } from 'rxjs';
import { ApiBaseService } from './api-base.service';
import { AuthService } from './auth.service';
import { MixPlan } from './auto-mix-plan';

/** Where they were kept before: only in the browser. */
const OLD_LIKED = 'ev_auto_mix_liked';
const OLD_DISLIKED = 'ev_auto_mix_disliked';
const MOST_LIKED = 50;
const MOST_DISLIKED = 150;
/** How much the taste of a person can weigh, and how many opinions it takes to be sure of it. */
const WEIGHT = 0.9;
const DOUBT = 4;

/** A mix and how many times the person has said that they like it. */
export type LikedMix = MixPlan & { votes?: number };

export interface MixTaste {
  liked: LikedMix[];
  disliked: { id: string; style: string }[];
}

/** What a mix is like, whatever its songs are. */
export function styleOf(mix: Pick<MixPlan, 'kind' | 'seconds' | 'echo'>): string {
  if (mix.kind === 'blend') return mix.echo ? 'echo' : 'blend';
  if (mix.seconds < 5.5) return 'short';
  return mix.seconds < 11 ? 'medium' : 'long';
}

const votesOf = (mix: LikedMix) => mix.votes! > 0 ? mix.votes! : 1;

/** One of several liked mixes: the more times one was liked, the more often it comes. [luck] goes from 0 to 1. */
export function pickLiked(mixes: LikedMix[], luck: number): LikedMix | null {
  let left = luck * mixes.reduce((sum, mix) => sum + votesOf(mix), 0);
  return mixes.find(mix => (left -= votesOf(mix)) < 0) ?? mixes[mixes.length - 1] ?? null;
}

/** When there is no room for more, the ones that were liked fewer times go first, and the oldest of them. */
function keepBest(mixes: LikedMix[]): LikedMix[] {
  if (mixes.length <= MOST_LIKED) return mixes;
  const worst = mixes.slice(0, -1).reduce((a, b) => votesOf(b) < votesOf(a) ? b : a, mixes[0]);
  return mixes.filter(mix => mix !== worst);
}

const isPlan = (mix: any) => !!mix && typeof mix.id === 'string' && (mix.kind === 'beat' || mix.kind === 'blend')
  && mix.start >= 0 && mix.enter >= 0 && mix.seconds > 0 && mix.rate > 0 && mix.beat >= 0;
const isRefusal = (item: any) => typeof item?.id === 'string';
const list = (value: any, valid: (item: any) => boolean) => Array.isArray(value) ? value.filter(valid) : [];

/** The mixes that the person of this account liked and the ones they did not, the same in all their devices. */
@Injectable({ providedIn: 'root' })
export class MixTasteService {
  private tastes = new Map<string, MixTaste>();
  private styles: Record<string, number> = {};
  private loaded = false;
  private person = '';
  /** Opinions given before knowing the ones of other days. */
  private pending: (() => void)[] = [];
  /** Once the opinions of another person, or of other days, are here. */
  readonly changed$ = new Subject<void>();
  private readonly reload$ = new Subject<string>();

  constructor(private readonly http: HttpClient, private readonly base: ApiBaseService, auth: AuthService) {
    this.reload$.pipe(switchMap(person => person ? this.http.get<{ pair: string; taste: any }[]>(this.url).pipe(catchError(() => of(null))) : of(null)))
      .subscribe(saved => { if (saved) this.receive(saved); });
    auth.currentUser$.pipe(map(user => user?.username ?? ''), distinctUntilChanged()).subscribe(person => {
      this.person = person;
      this.loaded = false;
      this.pending = [];
      this.tastes = new Map();
      this.learn();
      this.changed$.next();
      this.reload$.next(person);
    });
  }

  private get url(): string { return `${this.base.backendUrl || ''}/api/music/mix-tastes`; }

  of(pair: string): MixTaste { return this.tastes.get(pair) ?? { liked: [], disliked: [] }; }

  /** From less to more than 0, how much this person usually likes the mixes of this kind. */
  readonly lean = (mix: MixPlan): number => this.styles[styleOf(mix)] ?? 0;

  judge(pair: string, mix: MixPlan, liked: boolean): void {
    if (!mix.id) return;
    const { score, gain, ...plan } = mix;
    const before = this.of(pair);
    const known = before.liked.find(other => other.id === mix.id);
    const kept: LikedMix = { ...plan, votes: known ? votesOf(known) + 1 : 1 };
    const others = before.liked.filter(other => other.id !== mix.id);
    const refused = before.disliked.filter(other => other.id !== mix.id);
    const taste: MixTaste = liked ? { liked: keepBest([...others, kept]), disliked: refused }
      : { liked: others, disliked: [...refused, { id: mix.id, style: styleOf(mix) }].slice(-MOST_DISLIKED) };
    this.tastes.set(pair, taste);
    this.learn();
    if (this.loaded) { this.http.put(this.url, { pair, taste }).subscribe({ error: () => { /* It lasts until the page closes. */ } }); return; }
    this.pending.push(() => this.judge(pair, mix, liked));
    this.reload$.next(this.person);
  }

  private receive(saved: { pair: string; taste: any }[]): void {
    this.tastes = new Map(saved.map(({ pair, taste }) => [pair, { liked: list(taste?.liked, isPlan), disliked: list(taste?.disliked, isRefusal) }]));
    this.loaded = true;
    this.pending.splice(0).forEach(judge => judge());
    this.moveOld();
    this.learn();
    this.changed$.next();
  }

  /** The opinions kept in the browser go to the account that is open. */
  private moveOld(): void {
    const read = (key: string): [string, any][] => {
      try { return list(JSON.parse(localStorage.getItem(key) || '[]'), item => typeof item?.[0] === 'string'); } catch { return []; }
    };
    const old = new Map<string, MixTaste>();
    const at = (pair: string) => old.get(pair) ?? old.set(pair, { liked: [], disliked: [] }).get(pair)!;
    for (const [pair, mix] of read(OLD_LIKED)) if (isPlan(mix)) at(pair).liked.push(mix);
    for (const [pair, ids] of read(OLD_DISLIKED)) at(pair).disliked = list(ids, id => typeof id === 'string').map(id => ({ id, style: '' }));
    const moved = [...old].filter(([pair]) => !this.tastes.has(pair));
    moved.forEach(([pair, taste]) => this.tastes.set(pair, taste));
    from(moved).pipe(concatMap(([pair, taste]) => this.http.put(this.url, { pair, taste })), toArray()).subscribe({
      next: () => { try { [OLD_LIKED, OLD_DISLIKED].forEach(key => localStorage.removeItem(key)); } catch { /* Nothing was kept. */ } },
      error: () => { /* Another day. */ }
    });
  }

  private learn(): void {
    const count: Record<string, { liked: number; all: number }> = {};
    const add = (style: string, liked: number) => {
      const kind = count[style] ??= { liked: 0, all: 0 };
      kind.liked += liked;
      kind.all++;
    };
    for (const { liked, disliked } of this.tastes.values()) {
      liked.forEach(mix => add(styleOf(mix), 1));
      disliked.forEach(({ style }) => { if (style) add(style, -1); });
    }
    this.styles = Object.fromEntries(Object.entries(count).map(([style, { liked, all }]) => [style, WEIGHT * liked / (all + DOUBT)]));
  }
}
