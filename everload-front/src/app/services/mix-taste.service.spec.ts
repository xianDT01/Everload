import { BehaviorSubject, of, throwError } from 'rxjs';
import { MixPlan } from './auto-mix-plan';
import { MixTasteService, pickLiked } from './mix-taste.service';

describe('MixTasteService', () => {
  const mix = (id: string, extra: Partial<MixPlan> = {}): MixPlan => ({ kind: 'beat', start: 100, enter: 20, seconds: 16, rate: 1, beat: 0.5, id, score: 2, gain: 1.1, ...extra });
  let http: any;
  let user$: BehaviorSubject<any>;
  const make = () => new MixTasteService(http, { backendUrl: '' } as any, { currentUser$: user$ } as any);

  beforeEach(() => {
    user$ = new BehaviorSubject<any>({ username: 'ana' });
    http = { get: jasmine.createSpy('get').and.returnValue(of([])), put: jasmine.createSpy('put').and.returnValue(of(null)) };
  });
  afterEach(() => ['ev_auto_mix_liked', 'ev_auto_mix_disliked'].forEach(key => localStorage.removeItem(key)));

  it('keeps in the account what the person likes and does not like', () => {
    const taste = make();
    taste.judge('a>b', mix('1>2'), true);
    const { score, gain, ...plan } = mix('1>2');
    const kept = { ...plan, votes: 1 };
    expect(http.put.calls.mostRecent().args).toEqual(['/api/music/mix-tastes', { pair: 'a>b', taste: { liked: [kept], disliked: [] } }]);
    taste.judge('a>b', mix('3>4', { seconds: 4 }), false);
    expect(taste.of('a>b')).toEqual({ liked: [kept], disliked: [{ id: '3>4', style: 'short' }] });
    taste.judge('a>b', mix('1>2'), false);
    expect(taste.of('a>b').liked).toEqual([]);
    taste.judge('a>b', mix('3>4'), true);
    expect([taste.of('a>b').liked.length, taste.of('a>b').disliked.map(item => item.id)]).toEqual([1, ['1>2']]);
    expect(taste.of('b>a')).toEqual({ liked: [], disliked: [] });
  });

  it('plays more often the mixes that were liked more times, and those are the last ones to go', () => {
    const taste = make();
    for (let i = 0; i < 50; i++) taste.judge('a>b', mix(i + '>1'), true);
    taste.judge('a>b', mix('0>1'), true);
    taste.judge('a>b', mix('0>1'), true);
    expect(taste.of('a>b').liked.length).toBe(50);
    taste.judge('a>b', mix('99>1'), true);
    const ids = taste.of('a>b').liked.map(item => item.id);
    expect([ids.length, ids.includes('0>1'), ids.includes('1>1'), ids.includes('99>1')]).toEqual([50, true, false, true]);

    const two = [{ ...mix('a'), votes: 3 }, mix('b')];
    expect([0, 0.5, 0.74, 0.76, 0.999, 1].map(luck => pickLiked(two, luck)!.id)).toEqual(['a', 'a', 'a', 'b', 'b', 'b']);
    expect(pickLiked([], 0.5)).toBeNull();
  });

  it('learns which kind of mixes each person likes', () => {
    const taste = make();
    expect(taste.lean(mix('x'))).toBe(0);
    for (let i = 0; i < 6; i++) { taste.judge('p' + i, mix('1>2'), true); taste.judge('q' + i, mix('1>2e', { kind: 'blend', echo: 0.4 }), false); }
    expect(taste.lean(mix('x'))).toBeGreaterThan(0.4);
    expect(taste.lean(mix('x', { kind: 'blend', echo: 0.3 }))).toBeLessThan(-0.4);
    expect(taste.lean(mix('x', { kind: 'blend' }))).toBe(0);
    // Another person has another opinion.
    user$.next({ username: 'leo' });
    expect([taste.lean(mix('x')), taste.of('p1').liked.length]).toEqual([0, 0]);
    expect(http.get).toHaveBeenCalledTimes(2);
    user$.next({ username: 'leo', avatarUrl: 'x' });
    user$.next(null);
    expect(http.get).toHaveBeenCalledTimes(2);
  });

  it('brings the opinions of other devices and leaves out what it does not understand', () => {
    http.get.and.returnValue(of([{ pair: 'a>b', taste: { liked: [mix('1>2'), { id: 'x' }, null], disliked: [{ id: '5>6', style: 'long' }, 3] } }, { pair: 'c>d', taste: null }]));
    const taste = make();
    expect([taste.of('a>b').liked.length, taste.of('a>b').disliked.length, taste.of('c>d').liked.length]).toEqual([1, 1, 0]);
  });

  it('does not lose an opinion given before the ones of other days arrive', () => {
    http.get.and.returnValue(throwError(() => new Error()));
    const taste = make();
    http.get.and.returnValue(of([{ pair: 'a>b', taste: { liked: [mix('1>2')] } }]));
    taste.judge('a>b', mix('3>4'), true);
    expect(taste.of('a>b').liked.map(item => item.id)).toEqual(['1>2', '3>4']);
    expect(http.put).toHaveBeenCalledTimes(1);
  });

  it('moves to the account the opinions kept in the browser', () => {
    localStorage.setItem('ev_auto_mix_liked', JSON.stringify([['a>b', mix('1>2')], ['c>d', mix('1>2')], ['bad', {}]]));
    localStorage.setItem('ev_auto_mix_disliked', JSON.stringify([['a>b', ['7>8']], 4]));
    http.get.and.returnValue(of([{ pair: 'c>d', taste: { liked: [mix('9>9')] } }]));
    http.put.and.returnValue(throwError(() => new Error()));
    make();
    expect(localStorage.getItem('ev_auto_mix_liked')).not.toBeNull();
    http.put.and.returnValue(of(null));
    http.put.calls.reset();
    const taste = make();
    expect(http.put).toHaveBeenCalledTimes(1);
    expect(taste.of('a>b').disliked).toEqual([{ id: '7>8', style: '' }]);
    expect(taste.of('c>d').liked[0].id).toBe('9>9');
    expect([localStorage.getItem('ev_auto_mix_liked'), localStorage.getItem('ev_auto_mix_disliked')]).toEqual([null, null]);
  });
});
