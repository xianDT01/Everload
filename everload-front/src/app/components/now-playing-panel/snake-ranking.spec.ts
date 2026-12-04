import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { NowPlayingPanelComponent } from './now-playing-panel.component';

describe('Snake rankings', () => {
  let game: NowPlayingPanelComponent;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    http = TestBed.inject(HttpTestingController);
    game = Object.create(NowPlayingPanelComponent.prototype);
    Object.assign(game, {
      http: TestBed.inject(HttpClient), cdr: { detectChanges: jasmine.createSpy() },
      apiBase: { backendUrl: 'https://backend.test', withBackend: (url: string) => url ? `https://backend.test${url}` : '' },
      snakeLeaderboard: [], snakeLeaderboardLoading: false, snakeLeaderboardError: false,
      snakeScoreSaveState: 'idle', snakeScore: 40
    });
  });
  afterEach(() => http.verify());

  it('saves before refreshing, using exactly one /api prefix', () => {
    (game as any).submitSnakeScore(40);
    expect(game.snakeScoreSaveState).toBe('saving');
    http.expectNone('https://backend.test/api/snake/leaderboard');
    const save = http.expectOne('https://backend.test/api/snake/score');
    expect(save.request.method).toBe('POST');
    expect(save.request.body).toEqual({ score: 40 });
    save.flush({ saved: true });
    expect(game.snakeScoreSaveState).toBe('saved');
    http.expectOne('https://backend.test/api/snake/leaderboard').flush([
      { rank: 1, username: 'Player', score: 40, avatarUrl: '/api/user/avatar/img/test.png' }
    ]);
    expect(game.snakeLeaderboard[0].avatarUrl).toBe('https://backend.test/api/user/avatar/img/test.png');
  });
  it('keeps a failed score for retry and prevents resetting it', () => {
    (game as any).submitSnakeScore(40);
    http.expectOne('https://backend.test/api/snake/score').flush({}, { status: 503, statusText: 'Unavailable' });
    expect(game.snakeScoreSaveState).toBe('error');
    game.startSnake();
    expect(game.snakeScore).toBe(40);
    game.retrySnakeScore();
    game.retrySnakeScore();
    http.expectOne('https://backend.test/api/snake/score').flush({ saved: true });
    http.expectOne('https://backend.test/api/snake/leaderboard').flush([]);
    expect(game.snakeScoreSaveState).toBe('saved');
  });
  it('distinguishes loading failures from an empty ranking and preserves previous rows', () => {
    game.snakeLeaderboard = [{ rank: 1, username: 'Player', score: 80, avatarUrl: '' }];
    game.loadSnakeLeaderboard();
    http.expectOne('https://backend.test/api/snake/leaderboard').flush({}, { status: 500, statusText: 'Error' });
    expect(game.snakeLeaderboardError).toBeTrue();
    expect(game.snakeLeaderboardLoading).toBeFalse();
    expect(game.snakeLeaderboard[0].score).toBe(80);
    game.loadSnakeLeaderboard();
    http.expectOne('https://backend.test/api/snake/leaderboard').flush([]);
    expect(game.snakeLeaderboardError).toBeFalse();
    expect(game.snakeLeaderboard).toEqual([]);
  });
  it('also records a finished game with zero points', () => {
    (game as any).submitSnakeScore(0);
    expect(http.expectOne('https://backend.test/api/snake/score').request.body).toEqual({ score: 0 });
  });
});
