import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from './auth.service';
import { MusicMetadataDto, MusicService } from './music.service';
import { NotificationService } from './notification.service';
import { EventStreamParser, RoomView, toRoomTrack } from './rooms.model';
import { RoomsService } from './rooms.service';

const song = (path: string, over: Partial<MusicMetadataDto> = {}) => ({ path, name: path, title: path, artist: 'X', duration: 100, source: 'nas', nasPathId: 3, ...over } as MusicMetadataDto);
const item = (id: string, addedBy = 'ana') => ({ id, addedBy, addedAt: 0, votes: [], track: { path: id + '.mp3', title: id, duration: 100, source: 'nas' as const, nasPathId: 3 } });

describe('rooms model', () => {
  it('reads events split at any point', () => {
    const text = 'event:state\ndata:{"a":1}\n\n:comment\n\nevent: message\ndata: hola\ndata: dos\n\n';
    for (let size = 1; size < text.length; size += 5) {
      const parser = new EventStreamParser();
      const events = (text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? []).flatMap(piece => parser.push(piece));
      expect(events).toEqual([{ name: 'state', data: '{"a":1}' }, { name: 'message', data: 'hola\ndos' }]);
    }
  });

  it('shares only what everybody can play, without the address of a private cover', () => {
    expect(toRoomTrack(song('blob:x', { source: 'local' }), 0)).toBeNull();
    expect(toRoomTrack(song('a.mp3', { nasPathId: undefined }), 7)).toEqual(jasmine.objectContaining({ path: 'a.mp3', nasPathId: 7, source: 'nas' }));
    expect(toRoomTrack(song('vid', { source: 'ytmusic', thumbnailUrl: 'https://i.ytimg.com/a.jpg' }), -20)).toEqual(jasmine.objectContaining({ nasPathId: null, coverUrl: 'https://i.ytimg.com/a.jpg' }));
    expect(toRoomTrack(song('a.mp3', { thumbnailUrl: '/api/music/cover?token=x' }), 7)!.coverUrl).toBeNull();
  });
});

describe('RoomsService', () => {
  let rooms: RoomsService;
  let music: MusicService;
  let http: HttpTestingController;
  let notify: any;
  const user$ = new BehaviorSubject<any>({ username: 'bea' });
  const view = (over: Partial<RoomView> = {}): RoomView => ({ id: 'r1', name: 'R', emoji: '🎧', permanent: false, open: true, owner: 'ana', paused: true, position: 5,
    startedAt: 0, now: Date.now(), current: item('one'), queue: [item('two'), item('three', 'bea')], members: [{ username: 'ana' }, { username: 'bea' }], skipVotes: [], skipNeeded: 1, revision: 1, ...over });
  const urls = () => http.match(() => true).map(request => `${request.request.method} ${request.request.url}`).filter(url => !url.endsWith('/time'));

  beforeEach(async () => {
    localStorage.removeItem('ev_queue'); sessionStorage.removeItem('ev_room');
    user$.next({ username: 'bea' });
    notify = jasmine.createSpyObj('notify', ['showToast']);
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule], providers: [
      { provide: AuthService, useValue: { BASE: '', currentUser$: user$, getCurrentUser: () => user$.value, getToken: () => 't' } },
      { provide: NotificationService, useValue: notify }, { provide: TranslateService, useValue: { instant: (key: string) => key } }] });
    spyOn(window, 'fetch').and.returnValue(new Promise(() => undefined));
    music = TestBed.inject(MusicService);
    rooms = TestBed.inject(RoomsService);
    http = TestBed.inject(HttpTestingController);
    music.showQueue({ tracks: [song('mine.mp3'), song('mine2.mp3')], pathId: 3, index: 0 });
    music.mainPlayer.prepare(song('mine.mp3'), 3, 33);
    http.match(() => true);
  });
  afterEach(() => { if (rooms.view) rooms.leave(); http.match(() => true); });

  async function enter(over: Partial<RoomView> = {}) {
    const joined = rooms.join('r1');
    http.expectOne('/api/rooms/r1/join').flush(view(over));
    expect(await joined).toBeTrue();
    http.match(() => true);
  }

  it('shows the queue of the room and gives back the own one, at its second, when leaving', async () => {
    await enter();
    expect(music.queueSnapshot.tracks.map(track => track.path)).toEqual(['one.mp3', 'two.mp3', 'three.mp3']);
    expect(JSON.parse(localStorage.getItem('ev_queue')!).tracks[0].path).toBe('mine.mp3');
    rooms.leave();
    expect(urls()).toContain('POST /api/rooms/r1/leave');
    expect(music.remote).toBeNull();
    expect(music.queueSnapshot.tracks.map(track => track.path)).toEqual(['mine.mp3', 'mine2.mp3']);
    expect(music.mainPlayer.state).toEqual(jasmine.objectContaining({ currentTime: 33, playing: false }));
    expect(music.mainPlayer.state.currentTrack!.path).toBe('mine.mp3');
  });

  it('turns the buttons of the player into requests to the room', async () => {
    await enter();
    music.setQueue(3, [song('x.mp3'), song('y.mp3')], 1);
    const added = http.expectOne('/api/rooms/r1/queue');
    expect(added.request.body).toEqual(jasmine.objectContaining({ path: 'y.mp3', nasPathId: 3 }));
    added.flush(null);
    expect(notify.showToast).toHaveBeenCalledWith('success', 'ROOMS.ADDED', 'y.mp3', 2500);
    music.enqueue(song('z.mp3'), 3, 'next');
    void music.mainPlayer.load(song('w.mp3'), 3);
    music.playNextMain();
    music.playQueueIndex(1);
    music.removeFromQueue(2);
    music.updateQueue(3, [], -1); music.clearQueue(); music.moveInQueue(1, 2);
    expect(urls()).toEqual(['POST /api/rooms/r1/queue', 'POST /api/rooms/r1/queue', 'POST /api/rooms/r1/skip',
      'POST /api/rooms/r1/queue/two/vote', 'DELETE /api/rooms/r1/queue/three']);
    expect(music.queueSnapshot.tracks.length).toBe(3);
  });

  it('pauses the room only for whoever is in charge', async () => {
    await enter({ paused: false, startedAt: Date.now() + 60_000 });
    music.mainPlayer.pause(); music.mainPlayer.seek(50);
    expect(urls()).toEqual([]);
    expect(rooms.sync.pausedHere).toBeTrue();
    rooms.receive({ name: 'state', data: JSON.stringify(view({ members: [{ username: 'bea' }], paused: false, startedAt: Date.now() + 60_000 })) });
    music.mainPlayer.pause(); music.mainPlayer.seek(50);
    expect(urls()).toEqual(['POST /api/rooms/r1/playback', 'POST /api/rooms/r1/playback']);
    music.pauseHere();
    expect(urls()).toEqual([]);
  });

  it('does not add songs that live only on this device', async () => {
    await enter();
    music.enqueue(song('blob:x', { source: 'local' }), 0, 'last');
    expect(urls()).toEqual([]);
    expect(notify.showToast).toHaveBeenCalledWith('warning', 'ROOMS.TITLE', 'ROOMS.NOT_SHAREABLE');
  });

  it('receives the chat, reactions and the end of the room', async () => {
    await enter();
    const reactions: string[] = [];
    rooms.reactions$.subscribe(reaction => reactions.push(reaction.content));
    rooms.receive({ name: 'messages', data: '[{"id":"1","content":"a"}]' });
    rooms.receive({ name: 'message', data: '{"id":"2","content":"b"}' });
    rooms.receive({ name: 'reaction', data: '{"content":"🔥","type":"TEXT"}' });
    rooms.receive({ name: 'ping', data: '123' });
    expect(rooms.messages$.value.map(message => message.content)).toEqual(['a', 'b']);
    expect(reactions).toEqual(['🔥']);
    rooms.receive({ name: 'bye', data: '"kicked"' });
    expect(rooms.view).toBeNull();
    expect(music.remote).toBeNull();
    expect(notify.showToast).toHaveBeenCalledWith('info', 'ROOMS.TITLE', 'ROOMS.KICKED');
  });

  it('keeps the summary of an evening, but not of a single song', async () => {
    const played = (title: string) => ({ track: item(title).track, addedBy: 'ana', votes: 0, reactions: 0, skipped: false, at: 0 });
    await enter();
    rooms.leave();
    http.expectOne('/api/rooms/r1/leave').flush({ songs: [played('a')] });
    expect(rooms.summary$.value).toBeNull();
    await enter();
    rooms.leave();
    http.expectOne('/api/rooms/r1/leave').flush({ songs: [played('a'), played('b')] });
    expect(rooms.summary$.value!.songs.length).toBe(2);
    await enter();
    expect(rooms.summary$.value).toBeNull();
  });

  it('receives the answer of the game and the reactions of other times', async () => {
    await enter({ guess: true });
    const names: string[] = [];
    rooms.reveals$.subscribe(reveal => names.push(reveal.addedBy));
    rooms.receive({ name: 'reveal', data: '{"itemId":"one","title":"one","addedBy":"ana","answers":{},"winners":["bea"]}' });
    rooms.receive({ name: 'echoes', data: '{"itemId":"two","list":[{"second":4,"content":"🔥","type":"TEXT","sender":"ana"}]}' });
    expect(names).toEqual(['ana']);
    expect(rooms.echoes.list[0].second).toBe(4);
  });

  it('explains why a room cannot be entered and leaves the music alone', async () => {
    const joined = rooms.join('r1');
    http.expectOne('/api/rooms/r1/join').flush({}, { status: 403, statusText: 'Forbidden' });
    expect(await joined).toBeFalse();
    expect(music.remote).toBeNull();
    expect(notify.showToast).toHaveBeenCalledWith('error', 'ROOMS.TITLE', 'ROOMS.PRIVATE_REFUSED');
  });

  it('returns to the room after a reload, and leaves it when the session ends', async () => {
    sessionStorage.setItem('ev_room', 'r1');
    rooms.resume(); rooms.resume();
    http.expectOne('/api/rooms/r1/join').flush(view());
    await Promise.resolve(); await Promise.resolve();
    expect(rooms.view!.id).toBe('r1');
    user$.next(null);
    expect(rooms.view).toBeNull();
    expect(sessionStorage.getItem('ev_room')).toBeNull();
  });
});
