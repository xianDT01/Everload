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
      snakeOpen:true, snakeMinimized:false, snakeStatus:'playing', snakeDir:'right',
      snakePendingDir:'right', lastActivity:now - 100000, screensaverDelay:90000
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

  it('counts arrow and WASD controls as activity directly at the canvas handler', () => {
    for (const key of ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','w','a','s','d']) {
      now += 10000;
      game.onSnakeKey(new KeyboardEvent('keydown', {key}));
      expect((game as any).lastActivity).toBe(now);
    }
  });

  it('counts space and enter without restarting an ongoing game', () => {
    const start = spyOn(game, 'startSnake');
    for (const key of [' ', 'Enter']) {
      now += 10000;
      game.onSnakeKey(new KeyboardEvent('keydown', {key}));
      expect((game as any).lastActivity).toBe(now);
    }
    expect(start).not.toHaveBeenCalled();
  });

  it('leaves normal idle behavior enabled for closed, minimized and non-playing games', () => {
    for (const state of [
      {snakeOpen:false, snakeMinimized:false, snakeStatus:'playing'},
      {snakeOpen:true, snakeMinimized:true, snakeStatus:'playing'},
      {snakeOpen:true, snakeMinimized:false, snakeStatus:'ready'},
      {snakeOpen:true, snakeMinimized:false, snakeStatus:'dead'}
    ]) {
      Object.assign(game,state);
      (game as any).checkInactivity();
    }
    expect(activate).toHaveBeenCalledTimes(4);
  });

  it('allows a full idle delay after the game ends instead of opening the saver immediately', () => {
    (game as any).checkInactivity();
    game.snakeStatus = 'dead';
    now += 89999;
    (game as any).checkInactivity();
    expect(activate).not.toHaveBeenCalled();
    now += 2;
    (game as any).checkInactivity();
    expect(activate).toHaveBeenCalledTimes(1);
  });

  it('does not activate it over a closed desktop or an existing overlay', () => {
    game.snakeOpen = false;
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
