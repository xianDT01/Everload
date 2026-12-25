import { RoomSync } from './room-sync';
import { RoomView } from './rooms.model';

describe('RoomSync', () => {
  let now: number;
  let state: any;
  let player: any;
  let reports: any;
  let sync: RoomSync;
  const view = (over: Partial<RoomView> = {}): RoomView => ({
    id: 'r', name: 'R', emoji: '🎧', permanent: false, open: true, owner: 'ana', paused: false, position: 0, startedAt: 90_000, now: 0,
    current: { id: 'one', addedBy: 'ana', addedAt: 0, votes: [], track: { path: 'a.mp3', title: 'A', duration: 100, source: 'nas', nasPathId: 3 } },
    queue: [], members: [], skipVotes: [], skipNeeded: 1, revision: 1, ...over,
  });

  beforeEach(() => {
    now = 100_000; // Ten seconds into the song.
    state = { playing: false, loading: false, error: null, currentTime: 0, duration: 100 };
    player = jasmine.createSpyObj('player', ['load', 'play', 'pause', 'seek', 'prepare']);
    player.drive = (action: () => void) => action();
    Object.defineProperty(player, 'state', { get: () => state });
    player.load.and.returnValue(Promise.resolve());
    reports = jasmine.createSpyObj('reports', ['blocked', 'failed', 'length']);
    sync = new RoomSync({ mainPlayer: player } as any, reports, () => now);
  });
  afterEach(() => sync.stop());

  const playing = (over = {}) => { state = { ...state, playing: true, currentTime: (now - 90_000) / 1000, ...over }; };

  it('loads the song of the room and jumps to where everybody is', () => {
    sync.update(view());
    expect(player.load).toHaveBeenCalledOnceWith(jasmine.objectContaining({ path: 'a.mp3', nasPathId: 3 }), 3);
    expect(player.play).toHaveBeenCalled();
    now += 2000; playing({ currentTime: 1 });
    sync.update(view());
    expect(player.seek).toHaveBeenCalledOnceWith(12);
    expect(player.load).toHaveBeenCalledTimes(1);
  });

  it('leaves small differences alone', () => {
    sync.update(view());
    now += 2000; playing({ currentTime: 11.5 });
    sync.update(view());
    expect(player.seek).not.toHaveBeenCalled();
  });

  it('learns how late a jump lands and spaces repeated ones out', () => {
    sync.update(view());
    now += 2000; playing({ currentTime: 0 }); sync.update(view());
    now += 2000; playing({ currentTime: 12 }); sync.update(view()); // Two seconds behind after the first jump.
    expect(player.seek).toHaveBeenCalledTimes(1);
    now += 1500; playing({ currentTime: 13.5 }); sync.update(view());
    expect(player.seek.calls.mostRecent().args[0]).toBeCloseTo(17.5);
    now += 4000; playing({ currentTime: 0 }); sync.update(view());
    expect(player.seek).toHaveBeenCalledTimes(2);
    now += 2500; playing({ currentTime: 0 }); sync.update(view());
    expect(player.seek).toHaveBeenCalledTimes(3);
  });

  it('waits for the common start', () => {
    jasmine.clock().install();
    sync.update(view({ startedAt: 101_000 }));
    expect(player.play).not.toHaveBeenCalled();
    jasmine.clock().tick(1001);
    expect(player.play).toHaveBeenCalledTimes(1);
    jasmine.clock().uninstall();
  });

  it('uses the server clock', () => {
    sync.clockOffset = -5000;
    expect(sync.target(view())).toBe(5);
    expect(sync.target(view({ paused: true, position: 42 }))).toBe(42);
  });

  it('stops with the room and silences only this device when asked', () => {
    sync.update(view()); playing();
    sync.update(view({ paused: true, position: 10 }));
    expect(player.pause).toHaveBeenCalledTimes(1);
    sync.silence();
    player.load.calls.reset(); player.play.calls.reset();
    now += 5000; state.playing = false;
    sync.update(view());
    expect(player.play).not.toHaveBeenCalled();
    sync.update(view({ current: { ...view().current!, id: 'two' } }));
    expect(player.prepare).toHaveBeenCalled();
    expect(player.load).not.toHaveBeenCalled();
    sync.resume(view());
    expect(player.load).toHaveBeenCalledTimes(1);
  });

  it('asks for a touch when the browser does not allow sound yet', () => {
    sync.update(view());
    state = { ...state, error: "No se pudo reproducir: play() failed because the user didn't interact with the document first." };
    sync.update(view());
    expect(sync.waitingForTouch).toBeTrue();
    expect(reports.blocked).toHaveBeenCalledTimes(1);
    expect(reports.failed).not.toHaveBeenCalled();
  });

  it('retries a song that fails once, and then votes to skip it a single time', () => {
    sync.update(view());
    state = { ...state, error: 'Audio error (code 4)' };
    now += 2000; sync.update(view());
    expect(player.load).toHaveBeenCalledTimes(2);
    now += 2000; sync.update(view()); now += 2000; sync.update(view());
    expect(player.load).toHaveBeenCalledTimes(2);
    expect(reports.failed).toHaveBeenCalledOnceWith('one');
  });

  it('tells the real length once it is reliable', () => {
    sync.update(view());
    playing({ duration: 200 }); sync.update(view());
    expect(reports.length).not.toHaveBeenCalled();
    now += 5000; playing({ duration: 200 }); sync.update(view()); sync.update(view());
    expect(reports.length).toHaveBeenCalledOnceWith('one', 200);
  });

  it('clears the player when the queue runs out', () => {
    sync.update(view()); sync.update(view({ current: null })); sync.update(view({ current: null }));
    expect(player.prepare).toHaveBeenCalledOnceWith(null, null, 0);
  });
});
