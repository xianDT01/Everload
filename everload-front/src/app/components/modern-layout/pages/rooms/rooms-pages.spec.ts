import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { NgZone } from '@angular/core';
import { CHAT_STICKERS } from '../../../chat/chat-expression-catalog';
import { stickerPlayer } from '../../../chat/sticker-player';
import { RoomInviteComponent } from '../../../chat/room-invite.component';
import { XpRoomsComponent } from '../../../now-playing-panel/xp-rooms.component';
import { ModernRoomsComponent } from './modern-rooms.component';
import { RoomAmbienceComponent } from './room-ambience.component';
import { RoomBadgeComponent } from './room-badge.component';
import { RoomChatComponent } from './room-chat.component';
import { RoomPartyComponent } from './room-party.component';
import { RoomQueueComponent } from './room-queue.component';
import { RoomStageComponent } from './room-stage.component';

const item = (id: string, extra: object = {}): any => ({ id, addedBy: 'ana', votes: [], track: { path: id, title: id, duration: 100, source: 'nas', nasPathId: 3 }, ...extra });
const view = (extra: object = {}): any => ({ id: 'r', name: 'Room', emoji: '🎧', open: true, permanent: false, owner: 'ana', current: item('one'), paused: false,
  queue: [], members: [{ username: 'ana' }, { username: 'bea' }], skipVotes: [], ...extra });

function fakeRooms(): any {
  const rooms: any = jasmine.createSpyObj('RoomsService', ['list', 'create', 'change', 'join', 'leave', 'deleteRoom', 'invite', 'remind', 'play', 'pause',
    'seek', 'react', 'say', 'addShared', 'resume']);
  Object.assign(rooms, { me: 'bea', view$: new BehaviorSubject<any>(null), messages$: new BehaviorSubject<any[]>([]), reactions$: new Subject(), reveals$: new Subject(),
    summary$: new BehaviorSubject<any>(null), offline$: new BehaviorSubject(false), echoes: { itemId: null, list: [] },
    sync: { pausedHere: false, waitingForTouch: false, target: () => rooms.second }, second: 0, media: (url?: string) => url ?? null });
  Object.defineProperty(rooms, 'view', { get: () => rooms.view$.value });
  rooms.list.and.returnValue(of([]));
  rooms.join.and.resolveTo(true);
  return rooms;
}

describe('Rooms page', () => {
  let rooms: any;
  let music: any;
  let notify: any;
  let params$: BehaviorSubject<Map<string, string>>;
  let router: any;
  let host: HTMLElement;
  let page: ModernRoomsComponent;

  beforeEach(() => {
    rooms = fakeRooms();
    music = { searchUsers: jasmine.createSpy().and.returnValue(of(['bea', 'leo'])), getPlaybackCoverUrl: (t: any, id: number) => `${id}/${t.path}` };
    notify = { showToast: jasmine.createSpy() };
    params$ = new BehaviorSubject(new Map());
    router = { navigate: jasmine.createSpy() };
    host = document.body.appendChild(document.createElement('div'));
    page = new ModernRoomsComponent(rooms, music, notify, { instant: (k: string) => k, currentLang: 'es' } as any, { nativeElement: host }, { queryParamMap: params$ } as any, router);
  });
  afterEach(() => { page.ngOnDestroy(); host.remove(); });

  it('refreshes the list only while it can be seen', fakeAsync(() => {
    page.ngOnInit();
    expect(page.loaded).toBeTrue();
    rooms.list.calls.reset();
    tick(5000);
    expect(rooms.list).toHaveBeenCalledTimes(1);
    rooms.view$.next(view());
    expect(rooms.list).toHaveBeenCalledTimes(2);
    rooms.view$.next(view());
    expect(rooms.list).toHaveBeenCalledTimes(2);
    host.remove();
    tick(20000);
    expect(rooms.list).toHaveBeenCalledTimes(2);
    page.ngOnDestroy();
  }));

  it('keeps the rooms it knew when the list fails', () => {
    rooms.list.and.returnValue(throwError(() => new Error('down')));
    page.refresh();
    expect(page.failed).toBeTrue();
    page.cards = [{ id: 'r' } as any];
    page.refresh();
    expect(page.failed).toBeFalse();
  });

  it('enters from a shared address and forgets it', () => {
    page.ngOnInit();
    params$.next(new Map([['room', 'abc']]));
    expect(rooms.join).toHaveBeenCalledOnceWith('abc');
    expect(router.navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { room: null }, replaceUrl: true }));
  });

  it('closes the dialogs when the room ends', () => {
    rooms.view$.next(view());
    page.ngOnInit();
    page.tv = true; page.open('people');
    rooms.view$.next(null);
    expect([page.tv, page.dialog] as any[]).toEqual([false, null]);
  });

  it('creates a room and enters it, or explains why not', () => {
    page.ngOnInit();
    page.open('create');
    page.save();
    expect(rooms.create).not.toHaveBeenCalled();
    page.form.name = ' Party ';
    rooms.create.and.returnValue(throwError(() => ({ status: 409 })));
    page.save();
    expect(notify.showToast.calls.mostRecent().args).toEqual(['warning', 'ROOMS.TITLE', 'ROOMS.TOO_MANY']);
    rooms.create.and.returnValue(throwError(() => ({ status: 500 })));
    page.save();
    expect(notify.showToast.calls.mostRecent().args[0]).toBe('error');
    rooms.create.and.returnValue(of({ id: 'new' }));
    page.save();
    expect(rooms.create.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ name: 'Party', startsAt: 0 }));
    expect(rooms.join).toHaveBeenCalledWith('new');
    expect([page.dialog, page.busy] as any[]).toEqual([null, false]);
  });

  it('keeps an appointment that has begun but does not set one in the past', () => {
    const startsAt = Math.floor((Date.now() - 600_000) / 60_000) * 60_000;
    rooms.view$.next(view({ startsAt }));
    rooms.change.and.returnValue(of({}));
    page.open('settings');
    expect(page.form.name).toBe('Room');
    page.save();
    expect('startsAt' in rooms.change.calls.mostRecent().args[0]).toBeFalse();
    page.open('settings');
    page.when = '2020-01-01T10:00';
    page.save();
    expect(rooms.change).toHaveBeenCalledTimes(1);
    expect(notify.showToast.calls.mostRecent().args[2]).toBe('ROOMS.DATE_PAST');
    page.when = '2090-01-01T10:00';
    page.save();
    expect(rooms.change.calls.mostRecent().args[0].startsAt).toBe(new Date('2090-01-01T10:00').getTime());
  });

  it('finds people and invites each one once', fakeAsync(() => {
    page.ngOnInit();
    page.guest$.next(' le '); tick(250);
    expect(page.guests).toEqual(['leo']);
    music.searchUsers.and.returnValue(throwError(() => new Error('down')));
    page.guest$.next('x'); tick(250);
    expect(page.guests).toEqual([]);
    rooms.invite.and.returnValue(of(true));
    page.invite('leo'); page.invite('leo');
    expect(rooms.invite).toHaveBeenCalledTimes(1);
    rooms.invite.and.returnValue(of(false));
    page.invite('eva');
    expect(page.invited.has('eva')).toBeFalse();
    page.ngOnDestroy();
  }));

  it('asks to be reminded and shows dates, covers and points', () => {
    const card: any = { id: 'r', name: 'Room', startsAt: new Date(2030, 0, 5, 20, 30).getTime() };
    rooms.remind.and.returnValue(of({ reminded: true }));
    page.remind(card);
    expect(card.reminded).toBeTrue();
    rooms.remind.and.returnValue(of({ reminded: false }));
    page.remind(card);
    expect(notify.showToast).toHaveBeenCalledTimes(1);
    rooms.remind.and.returnValue(throwError(() => new Error('down')));
    page.remind(card);
    expect(notify.showToast.calls.mostRecent().args[0]).toBe('error');
    expect(page.date(card)).toContain('20:30');
    expect(page.cover(card)).toBe('');
    expect(page.cover({ current: item('x').track } as any)).toBe('3/x');
    expect(page.byId(0, card)).toBe('r');
    expect(page.points('ana')).toBe(0);
    rooms.view$.next(view({ game: { points: { ana: 2 } } }));
    expect(page.points('ana')).toBe(2);
    page.deleteRoom();
    expect(rooms.deleteRoom).toHaveBeenCalled();
  });
});

describe('Room chat', () => {
  let rooms: any;
  let chat: RoomChatComponent;
  const message = (id: string, sender: string, sentAt: number, extra: object = {}) => ({ id, sender, sentAt, type: 'TEXT', content: id, ...extra });

  beforeEach(() => { rooms = fakeRooms(); chat = new RoomChatComponent(rooms); });
  afterEach(() => chat.ngOnDestroy());

  it('groups messages, follows the end and counts what arrives while reading', fakeAsync(() => {
    const box: any = { scrollHeight: 1000, scrollTop: 0, clientHeight: 200 };
    chat.scroll = { nativeElement: box };
    chat.ngAfterViewInit(); tick();
    expect(box.scrollTop).toBe(1000);
    const list: any[] = [message('a', 'ana', 0), message('b', 'ana', 1000), message('c', 'ana', 400_000), message('d', 'leo', 400_001)];
    rooms.messages$.next(list); tick();
    expect(chat.lines.map(l => l.first)).toEqual([true, false, true, true]);
    box.scrollTop = 0;
    rooms.messages$.next([...list, message('e', 'leo', 400_002)]);
    rooms.messages$.next([...list, message('e', 'leo', 400_002)]);
    expect(chat.unread).toBe(1);
    box.scrollTop = 790;
    chat.onScroll();
    expect(chat.unread).toBe(0);
    box.scrollTop = 0;
    rooms.messages$.next([...list, message('f', 'bea', 400_003, { type: 'STICKER', content: CHAT_STICKERS[0].id })]); tick();
    expect(box.scrollTop).toBe(1000);
    expect(chat.lines[4].sticker?.id).toBe(CHAT_STICKERS[0].id);
    expect(chat.byId(0, chat.lines[0])).toBe('a');
  }));

  it('gives the text back when it could not be sent', () => {
    chat.send();
    expect(rooms.say).not.toHaveBeenCalled();
    const answer = new Subject<boolean>();
    rooms.say.and.returnValue(answer);
    chat.draft = ' hola ';
    chat.send();
    expect(chat.draft).toBe('');
    chat.draft = 'x'; chat.send();
    expect(rooms.say).toHaveBeenCalledOnceWith('TEXT', 'hola');
    chat.draft = '';
    answer.next(false);
    expect(chat.draft).toBe('hola');
    chat.sendSticker({ id: 's' } as any);
    expect(rooms.say).toHaveBeenCalledWith('STICKER', 's');
  });

  it('puts an emoji where the cursor is', fakeAsync(() => {
    const input = document.createElement('input');
    input.value = chat.draft = 'hola';
    input.setSelectionRange(2, 3);
    chat.box = { nativeElement: input };
    chat.insert('🎉'); tick();
    expect(chat.draft).toBe('ho🎉a');
  }));
});

describe('Room queue', () => {
  it('shows the library at once and YouTube Music when it comes', fakeAsync(() => {
    const rooms = fakeRooms();
    const online = new Subject<any>();
    const music: any = { search: jasmine.createSpy().and.returnValue(of([{ path: 'a', title: 'A' }, { directory: true, path: 'd' }, { path: 'l', source: 'local' }])),
      searchYtMusic: jasmine.createSpy().and.returnValue(online), toYtMusicQueue: (items: any[]) => items, getPlaybackCoverUrl: (t: any, id: number) => `${id}/${t.path}` };
    const state: any = { pathId: 3 };
    const queue = new RoomQueueComponent(rooms, music, state);
    queue.ngOnInit();
    const type = (text: string) => { queue.query = text; queue.typed(text); tick(350); };
    type('x');
    expect(music.search).not.toHaveBeenCalled();
    type('song');
    expect(queue.library.map(f => f.track.path)).toEqual(['a']);
    expect(queue.searching).toBeTrue();
    online.next({ items: [{ path: 'v', source: 'ytmusic' }] }); online.complete();
    expect(queue.online.length).toBe(1);
    expect(queue.searching).toBeFalse();
    queue.add(queue.online[0]);
    expect(queue.online[0].added).toBeTrue();
    expect(rooms.addShared).toHaveBeenCalledWith(queue.online[0].track);
    expect(queue.cover(queue.library[0].track)).toBe('3/a');
    music.search.and.returnValue(throwError(() => new Error('down'))); music.searchYtMusic.and.returnValue(throwError(() => new Error('down')));
    type('other');
    expect([queue.library, queue.online, queue.searching] as any[]).toEqual([[], [], false]);
    state.pathId = null;
    type('third');
    expect(music.search).toHaveBeenCalledTimes(2);
    queue.clear();
    expect(queue.query).toBe('');
    expect(queue.voted(item('a', { votes: ['bea'] }))).toBeTrue();
    expect(queue.byId(0, item('a'))).toBe('a');
    tick(350);
    queue.ngOnDestroy();
  }));
});

describe('Room stage', () => {
  let rooms: any;
  let music: any;
  let stage: RoomStageComponent;

  beforeEach(() => {
    localStorage.removeItem('ev_room_mute_reactions');
    rooms = fakeRooms();
    music = { getPlaybackCoverUrl: () => 'cover', getLyrics: jasmine.createSpy().and.returnValue(of({ lrc: '[00:05.00]one\n[00:10.00]two' })) };
    stage = new RoomStageComponent(rooms, music, { offset: () => 0 } as any);
  });
  afterEach(() => { stage.ngOnDestroy(); localStorage.removeItem('ev_room_mute_reactions'); });

  it('follows the song and its lyrics', fakeAsync(() => {
    stage.ngOnInit();
    expect([stage.elapsed, stage.percent, stage.cover] as any[]).toEqual([0, 0, '']);
    rooms.view$.next(view());
    expect(stage.lines.length).toBe(2);
    rooms.second = 6;
    const box: any = { children: [{ offsetTop: 100, offsetHeight: 20 }], clientHeight: 60, scrollTo: jasmine.createSpy(), closest: () => true };
    stage.lyricsBox = { nativeElement: box };
    tick(250); tick(16);
    expect(stage.activeLine).toBe(0);
    expect(stage.percent).toBe(6);
    expect(box.scrollTo).toHaveBeenCalledWith({ top: 80, behavior: 'auto' });
    rooms.second = 500;
    tick(250); tick(16);
    expect(stage.elapsed).toBe(100);
    music.getLyrics.and.returnValue(throwError(() => new Error('down')));
    rooms.view$.next(view({ current: item('two') }));
    expect(stage.lines).toEqual([]);
    stage.ngOnDestroy();
  }));

  it('lets reactions fly for a while, never too many', fakeAsync(() => {
    stage.ngOnInit();
    const sound = spyOn(stickerPlayer, 'toggle');
    const noisy = CHAT_STICKERS.find(s => s.sound);
    rooms.reactions$.next({ sender: 'ana', type: 'STICKER', content: 'missing' });
    expect(stage.floating.length).toBe(0);
    for (let i = 0; i < 32; i++) rooms.reactions$.next({ sender: 'ana', type: 'TEXT', content: '🔥' });
    expect(stage.floating.length).toBe(30);
    expect(stage.byKey(0, stage.floating[0])).toBe(3);
    if (noisy) {
      rooms.reactions$.next({ sender: 'ana', type: 'STICKER', content: noisy.id });
      expect(sound).toHaveBeenCalledTimes(1);
      stage.toggleMute();
      rooms.reactions$.next({ sender: 'ana', type: 'STICKER', content: noisy.id });
      expect(sound).toHaveBeenCalledTimes(1);
      stage.toggleMute();
    }
    tick(3600);
    expect(stage.floating).toEqual([]);
    rooms.reveals$.next({ title: 'x' });
    expect(stage.reveal?.title).toBe('x');
    tick(9000);
    expect(stage.reveal).toBeNull();
    stage.ngOnDestroy();
  }));

  it('repeats the reactions of other times in their second, but not after a jump', fakeAsync(() => {
    stage.ngOnInit();
    rooms.view$.next(view());
    rooms.echoes = { itemId: 'one', list: [{ second: 1, type: 'TEXT', content: 'a' }, { second: 50, type: 'TEXT', content: 'b' }] };
    rooms.second = 1.2; tick(250);
    expect(stage.floating.map(f => [f.emoji, f.echo])).toEqual([['a', true]]);
    rooms.second = 60; tick(250);
    expect(stage.floating.length).toBe(1);
    tick(4000);
    stage.ngOnDestroy();
  }));

  it('passes the buttons to the room', () => {
    rooms.view$.next(view({ skipVotes: ['bea'], game: { suspects: ['ana', 'bea'] }, current: item('one', { addedBy: null }) }));
    expect([stage.votedSkip, stage.canGuess, stage.suspects] as any[]).toEqual([true, true, ['ana']]);
    stage.toggle();
    expect(rooms.pause).toHaveBeenCalled();
    rooms.sync.pausedHere = true;
    stage.toggle();
    expect(rooms.play).toHaveBeenCalled();
    stage.seek({ target: { value: '12' } } as any);
    expect(rooms.seek).toHaveBeenCalledWith(12);
    stage.react('🔥'); stage.reactSticker({ id: 's' } as any);
    expect(rooms.react.calls.allArgs()).toEqual([['TEXT', '🔥'], ['STICKER', 's']]);
    expect([stage.time(-3), stage.time(75)]).toEqual(['0:00', '1:15']);
  });
});

describe('Room lights', () => {
  it('beat with the low notes, heat up with reactions and rest without music', async () => {
    const rooms = fakeRooms();
    const player: any = { state: { playing: true }, getFrequencyData: () => new Uint8Array(32).fill(200) };
    const host = document.body.appendChild(document.createElement('div'));
    const lights = new RoomAmbienceComponent(rooms, { mainPlayer: player, getPlaybackCoverUrl: () => 'a"b' } as any, { nativeElement: host }, TestBed.inject(NgZone));
    spyOn(window, 'requestAnimationFrame').and.returnValue(1);
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as any);
    lights.ngOnInit();
    rooms.view$.next(view());
    expect(lights.cover).toBe(String.raw`url("a\"b")`);
    rooms.reactions$.next({});
    const read = (name: string) => Number(host.style.getPropertyValue(name));
    (lights as any).draw(1000);
    expect(read('--beat')).toBeGreaterThan(0);
    expect(read('--heat')).toBeGreaterThan(0);
    const before = read('--beat');
    (lights as any).draw(1010);
    expect(read('--beat')).toBe(before);
    player.getFrequencyData = () => new Uint8Array(32);
    (lights as any).draw(1100);
    player.state.playing = false;
    for (let now = 1200; now < 9000; now += 100) (lights as any).draw(now);
    expect(read('--beat')).toBeLessThan(0.01);
    host.className = 'ml-reduced-motion';
    (lights as any).draw(9100);
    expect(host.style.getPropertyValue('--beat')).toBe('0');
    rooms.view$.next(null);
    expect(lights.cover).toBe('');
    lights.ngOnDestroy();
    host.remove();
  });
});

describe('Room on a television', () => {
  it('draws the code of the party, fills the screen inside the theme and closes with the room', async () => {
    const rooms = fakeRooms();
    rooms.view$.next(view({ party: 'abc' }));
    const shell = document.body.appendChild(document.createElement('div'));
    shell.className = 'ml-shell';
    const parent = shell.appendChild(document.createElement('section'));
    const element = parent.appendChild(document.createElement('div'));
    element.requestFullscreen = jasmine.createSpy().and.resolveTo();
    const tv = new RoomPartyComponent(rooms, { getPlaybackCoverUrl: (t: any, id: number) => `${id}/${t.path}` } as any, { nativeElement: element });
    const closed = jasmine.createSpy();
    tv.closed.subscribe(closed);
    expect(tv.link).toBe(`${location.origin}/party/abc`);
    expect(tv.size).toBeGreaterThan(20);
    expect(tv.code).toMatch(/^M\d+ \d+h1v1h-1z/);
    tv.changed();
    expect(closed).not.toHaveBeenCalled();
    tv.ngAfterViewInit();
    await Promise.resolve();
    expect(element.parentElement).toBe(shell);
    tv.changed(); tv.close();
    rooms.view$.next(view({ party: null }));
    expect(tv.code).toBe('');
    rooms.view$.next(null);
    expect(closed).toHaveBeenCalledTimes(3);
    expect(tv.cover(item('x'))).toBe('3/x');
    tv.ngOnDestroy();
    expect(element.isConnected).toBeFalse();
    shell.remove();
  });
});

describe('Rooms around the app', () => {
  it('goes to the summary after leaving from the sidebar', () => {
    const rooms = fakeRooms();
    const router: any = { navigate: jasmine.createSpy() };
    new RoomBadgeComponent(rooms, router).leave();
    expect(rooms.leave).toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
    rooms.summary$.next({ songs: [] });
    expect(router.navigate).toHaveBeenCalledOnceWith(['/modern/rooms']);
  });

  it('enters from an invitation without moving the Windows desktop', async () => {
    const rooms = fakeRooms();
    const router: any = { navigate: jasmine.createSpy() };
    const invite = new RoomInviteComponent(rooms, router);
    invite.roomId = 'r';
    invite.stay = true;
    await invite.enter();
    expect(router.navigate).not.toHaveBeenCalled();
    invite.stay = false;
    await invite.enter();
    expect(router.navigate).toHaveBeenCalledWith(['/modern/rooms']);
    rooms.join.and.resolveTo(false);
    await invite.enter();
    expect(router.navigate).toHaveBeenCalledTimes(1);
    expect(invite.busy).toBeFalse();
    new XpRoomsComponent(rooms).ngOnInit();
    expect(rooms.resume).toHaveBeenCalled();
  });
});
