import { NowPlayingPanelComponent } from './now-playing-panel.component';

describe('Snake and desktop inactivity', () => {
  let game: NowPlayingPanelComponent;
  let activate: jasmine.Spy;
  let now: number;
  beforeEach(() => {
    now = 1000000;
    spyOn(Date, 'now').and.callFake(() => now);
    game = Object.create(NowPlayingPanelComponent.prototype);
    Object.assign(game, {
      musicService: {nowPlayingPanelOpen:true}, bsodActive:false, screensaverActive:false,
      snakeOpen:true, snakeMinimized:false, snakePlaying:true, lastActivity:now - 100000, screensaverDelay:90000
    });
    activate = spyOn<any>(game, 'activateScreensaver');
  });

  it('keeps the screensaver off for a visible running game even without mouse input', () => {
    for (let i=0;i<60;i++) {
      now += 10000;
      (game as any).checkInactivity();
    }
    expect(activate).not.toHaveBeenCalled();
    expect((game as any).lastActivity).toBe(now);
  });

  it('counts any key as activity, whichever window is in front', () => {
    Object.assign(game, {settingsOpen:false, bsodKeySeq:'', bsodCode:'bsod'});
    for (const key of ['ArrowUp','w',' ','Enter']) {
      now += 10000;
      game.onGlobalKeydown(new KeyboardEvent('keydown', {key}));
      expect((game as any).lastActivity).toBe(now);
    }
  });

  it('pauses the game instead of closing the desktop with Escape', () => {
    const close = spyOn(game, 'close');
    game.onEscape();
    expect(close).not.toHaveBeenCalled();
    game.snakePlaying = false;
    game.onEscape();
    expect(close).toHaveBeenCalled();
  });

  it('lets the game run only while nothing is in front of it', () => {
    Object.assign(game, {activeDesktopWindow:'snake', settingsOpen:false, waSkinsOpen:false});
    expect(game.snakeActive).toBeTrue();
    for (const state of [{activeDesktopWindow:'player'},{snakeMinimized:true},{settingsOpen:true},{waSkinsOpen:true},{screensaverActive:true},{bsodActive:true}]) {
      const before = Object.fromEntries(Object.keys(state).map(key => [key, (game as any)[key]]));
      Object.assign(game, state);
      expect(game.snakeActive).withContext(JSON.stringify(state)).toBeFalse();
      Object.assign(game, before);
    }
  });

  it('leaves normal idle behavior enabled for a game that is not running', () => {
    game.snakePlaying = false;
    (game as any).checkInactivity();
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it('allows a full idle delay after the game ends instead of opening the saver immediately', () => {
    (game as any).checkInactivity();
    game.snakePlaying = false;
    now += 89999;
    (game as any).checkInactivity();
    expect(activate).not.toHaveBeenCalled();
    now += 2;
    (game as any).checkInactivity();
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it('does not activate it over a closed desktop or an existing overlay', () => {
    game.snakePlaying = false;
    for (const state of [
      {musicService:{nowPlayingPanelOpen:false},bsodActive:false,screensaverActive:false},
      {musicService:{nowPlayingPanelOpen:true},bsodActive:true,screensaverActive:false},
      {musicService:{nowPlayingPanelOpen:true},bsodActive:false,screensaverActive:true}
    ]) {
      Object.assign(game,state);
      (game as any).checkInactivity();
    }
    expect(activate).not.toHaveBeenCalled();
  });
});
