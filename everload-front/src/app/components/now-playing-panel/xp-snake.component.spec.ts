import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TranslateModule } from '@ngx-translate/core';
import { ApiBaseService } from '../../services/api-base.service';
import { SnakeGame } from './snake-game';
import { XpSnakeComponent } from './xp-snake.component';

describe('Snake rules', () => {
  const at = (game: SnakeGame) => [game.body[0].x, game.body[0].y];
  const quiet = (mode: 'open' | 'walls' | 'maze' = 'open') => { const game = new SnakeGame(mode, () => 0); game.food = {x: 0, y: 0}; return game; };

  it('keeps two quick turns and refuses to turn back on itself', () => {
    const game = quiet();
    expect(game.turn('left')).toBeFalse();
    expect(game.turn('up')).toBeTrue();
    expect(game.turn('down')).toBeFalse();
    expect(game.turn('left')).toBeTrue();
    game.step(); expect(at(game)).toEqual([10, 8]);
    game.step(); expect(at(game)).toEqual([9, 8]);
  });
  it('crosses the edge in classic mode and dies there with walls', () => {
    const open = quiet(), walls = quiet('walls');
    for (let step = 0; step < 9; step++) { open.step(); walls.step(); }
    expect(open.step()).toBe('move'); expect(at(open)).toEqual([0, 9]);
    expect(walls.step()).toBe('dead'); expect(walls.over).toBeTrue();
  });
  it('dies against the bricks of the maze', () => {
    const game = quiet('maze');
    game.body = [{x: 8, y: 5}, {x: 8, y: 6}]; game.turn('up');
    expect(game.step()).toBe('dead');
  });
  it('may enter the cell its tail is leaving, but not the rest of the body', () => {
    const game = quiet();
    game.body = [{x: 5, y: 5}, {x: 5, y: 6}, {x: 6, y: 6}, {x: 6, y: 5}];
    expect(game.step()).toBe('move');
    game.body = [{x: 5, y: 5}, {x: 5, y: 6}, {x: 6, y: 6}, {x: 6, y: 5}, {x: 7, y: 5}];
    expect(game.step()).toBe('dead');
  });
  it('grows, scores by mode and speeds up every five fruits', () => {
    for (const [mode, points] of [['open', 10], ['walls', 15], ['maze', 20]] as const) {
      const game = quiet(mode), {delay} = game;
      game.food = {x: 11, y: 9};
      expect(game.step()).toBe('eat');
      expect([game.score, game.body.length, game.left]).toEqual([points, 4, null]);
      game.eaten = 4; game.food = {x: 12, y: 9}; game.step();
      expect(game.level).toBe(2); expect(game.delay).toBeLessThan(delay);
      expect(game.gold).not.toBeNull();
    }
  });
  it('makes the golden fruit worth less with time until it goes', () => {
    const game = quiet();
    game.gold = {x: 1, y: 1, steps: 45};
    expect(game.goldPoints).toBe(50);
    for (let step = 0; step < 44; step++) game.step();
    expect(game.goldPoints).toBe(10);
    game.step(); expect(game.gold).toBeNull();
    game.gold = {x: game.body[0].x + 1, y: 9, steps: 20};
    expect(game.step()).toBe('gold'); expect(game.score).toBe(30); expect(game.eaten).toBe(0);
  });
  it('is won when the board is full', () => {
    const game = quiet();
    game.food = {x: 0, y: 0};
    game.body = [];
    for (let y = 0; y < 18; y++) for (let x = 0; x < 20; x++) if (x || y) game.body.push({x, y});
    // The head is at (1, 0) and goes left into the only free cell.
    game.direction = 'left';
    expect(game.step()).toBe('won'); expect(game.over).toBeTrue();
  });
});

describe('Snake window', () => {
  let fixture: ComponentFixture<XpSnakeComponent>, snake: XpSnakeComponent, http: HttpTestingController;
  const key = 'everload.windows.snake.ana', board = 'https://backend.test/api/snake/leaderboard', score = 'https://backend.test/api/snake/score';
  const press = (name: string, more: KeyboardEventInit = {}, target: EventTarget = document) => {
    const event = new KeyboardEvent('keydown', {key: name, bubbles: true, cancelable: true, ...more}); target.dispatchEvent(event); return event;
  };
  const create = () => {
    fixture = TestBed.createComponent(XpSnakeComponent); snake = fixture.componentInstance;
    fixture.componentRef.setInput('owner', 'ana'); fixture.componentRef.setInput('active', true); fixture.componentRef.setInput('sounds', false);
    fixture.detectChanges();
  };
  const lose = (points: number) => { snake.game.score = points; (snake as any).finish(false); };
  beforeEach(() => {
    localStorage.removeItem(key);
    TestBed.configureTestingModule({imports: [XpSnakeComponent, HttpClientTestingModule, TranslateModule.forRoot()],
      providers: [{provide: ApiBaseService, useValue: {backendUrl: 'https://backend.test', withBackend: (url: string) => url ? `https://backend.test${url}` : ''}}]});
    http = TestBed.inject(HttpTestingController);
    // Steps are taken by hand.
    spyOn(window, 'requestAnimationFrame').and.returnValue(1);
  });
  afterEach(() => { fixture.destroy(); http.verify(); localStorage.removeItem(key); });

  it('starts with an arrow in that direction, and Space pauses and resumes', () => {
    create(); http.expectOne(board).flush([]);
    const playing: boolean[] = []; snake.playingChange.subscribe(value => playing.push(value));
    expect(press('ArrowUp').defaultPrevented).toBeTrue();
    expect(snake.status).toBe('playing');
    snake.game.step(); expect(snake.game.direction).toBe('up');
    press(' '); expect(snake.status).toBe('paused');
    press(' '); expect(snake.status).toBe('playing');
    press('Escape'); expect(snake.status).toBe('paused');
    press('A'); expect(snake.status).toBe('playing');
    snake.game.step(); expect(snake.game.direction).toBe('left');
    expect(playing).toEqual([true, false, true, false, true]);
  });
  it('pauses when another window comes to the front and then leaves its keys alone', () => {
    create(); http.expectOne(board).flush([]);
    snake.start();
    fixture.componentRef.setInput('active', false); fixture.detectChanges();
    expect(snake.status).toBe('paused');
    expect(press(' ').defaultPrevented).toBeFalse();
    expect(snake.status).toBe('paused');
  });
  it('leaves shortcuts, text fields and focused buttons alone', () => {
    create(); http.expectOne(board).flush([]);
    press(' ', {ctrlKey: true});
    const field = document.body.appendChild(document.createElement('input'));
    press('w', {}, field); field.remove();
    document.body.appendChild(fixture.nativeElement);
    press(' ', {}, fixture.nativeElement.querySelector('button'));
    expect(snake.status).toBe('ready');
  });
  it('saves before refreshing the ranking and keeps the record', () => {
    create(); http.expectOne(board).flush([]);
    snake.start(); lose(40);
    expect(snake.record).toBeTrue();
    http.expectNone(board);
    const save = http.expectOne(score);
    expect(save.request.body).toEqual({score: 40});
    save.flush({saved: true});
    http.expectOne(board).flush([{rank: 1, username: 'ana', score: 40, avatarUrl: '/api/user/avatar/img/test.png'}]);
    expect(snake.saving).toBe('saved');
    expect(snake.entries[0].avatarUrl).toBe('https://backend.test/api/user/avatar/img/test.png');
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(jasmine.objectContaining({best: 40, pending: null}));
  });
  it('lets you play again after a failed save and sends the best unsent score later', () => {
    create(); http.expectOne(board).flush([]);
    snake.start(); lose(80);
    http.expectOne(score).flush({}, {status: 503, statusText: 'Unavailable'});
    expect(snake.saving).toBe('error');
    snake.start(); expect(snake.status).toBe('playing');
    lose(30);
    const save = http.expectOne(score); expect(save.request.body).toEqual({score: 80});
    save.flush({}, {status: 503, statusText: 'Unavailable'});
    fixture.destroy(); create();
    const again = http.expectOne(score); expect(again.request.body).toEqual({score: 80});
    again.flush({saved: true}); http.expectOne(board).flush([]);
  });
  it('also records a finished game with zero points', () => {
    create(); http.expectOne(board).flush([]);
    snake.start(); lose(0);
    expect(snake.record).toBeFalse();
    expect(http.expectOne(score).request.body).toEqual({score: 0});
  });
  it('tells a loading failure from an empty ranking and keeps the previous rows', () => {
    create(); http.expectOne(board).flush([{rank: 1, username: 'bea', score: 80, avatarUrl: ''}]);
    snake.toggleRanking();
    http.expectOne(board).flush({}, {status: 500, statusText: 'Error'});
    expect(snake.failed).toBeTrue(); expect(snake.entries[0].score).toBe(80);
    snake.load(); http.expectOne(board).flush([]);
    expect(snake.failed).toBeFalse(); expect(snake.entries).toEqual([]);
  });
  it('does not skip the result with a key meant for the last turn', () => {
    create(); http.expectOne(board).flush([]);
    snake.start(); lose(10); http.expectOne(score);
    press(' '); expect(snake.status).toBe('over');
    (snake as any).endedAt -= 600;
    press(' '); expect(snake.status).toBe('playing');
  });
  it('starts from zero when its saved data is damaged', () => {
    localStorage.setItem(key, '{"best":"x","mode":"nope","pending":-3}');
    create(); http.expectOne(board).flush([]);
    expect(snake.saved).toEqual({best: 0, mode: 'open', muted: false, pending: null});
  });
});
