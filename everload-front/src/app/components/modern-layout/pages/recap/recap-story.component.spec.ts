import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { MusicService, RecapDto, RecapSong } from '../../../../services/music.service';
import { NotificationService } from '../../../../services/notification.service';
import { RecapAudio } from './recap-audio';
import { drawCard, persona, quizOptions, scenes } from './recap-story';
import { RecapStoryComponent } from './recap-story.component';

const song = (title: string, plays = 5, nasPathId = 3): RecapSong => ({ trackPath: title + '.mp3', title, artist: 'Ana', album: '', nasPathId, plays });
const year = (change: Partial<RecapDto> = {}): RecapDto => {
  const topSongs = ['a', 'b', 'c', 'd', 'e'].map(title => song(title));
  return { year: 2026, years: [2026], plays: 100, minutes: 3000, songs: 40, artists: 20, newArtists: 4, topSongs,
    topArtists: ['Ana', 'Bea', 'Cris'].map(name => ({ name, plays: 12, song: topSongs[1] })), topAlbums: [{ name: 'Mar', by: 'Ana', plays: 9, song: topSongs[2] }],
    months: [1, 9, ...Array(10).fill(0)], hours: Array.from({ length: 24 }, (_, hour) => hour === 15 ? 100 : 0), weekdays: Array(7).fill(1),
    busiestDay: null, streak: 3, activeDays: 9, first: topSongs[0], ...change };
};
const hours = (hour: number) => Array.from({ length: 24 }, (_, index) => index === hour ? 100 : 0);

describe('The scenes of the year', () => {
  it('tells only what the year has data for', () => {
    expect(scenes(year()).map(scene => scene.id)).toEqual(['intro', 'minutes', 'discover', 'quiz', 'song', 'songs', 'artist', 'artists', 'album', 'clock', 'months', 'persona', 'end']);
    expect(scenes(year({ topSongs: [song('a')], topArtists: [], topAlbums: [] })).map(scene => scene.id)).toEqual(['intro', 'minutes', 'discover', 'song', 'clock', 'months', 'persona', 'end']);
  });

  it('keeps the winner of the quiz among three options', () => {
    for (const plays of [99, 100, 101]) {
      const options = quizOptions(year({ plays }));
      expect(options.map(option => option.title).sort((a, b) => a.localeCompare(b))).toEqual(['a', 'b', 'c']);
    }
  });

  it('recognises each kind of listener', () => {
    const named = (plays: number) => [{ name: 'Ana', plays, song: song('a') }];
    expect(persona(year({ hours: hours(2) }))).toBe('OWL');
    expect(persona(year({ topArtists: named(40) }))).toBe('LOYAL');
    expect(persona(year({ topSongs: [song('a', 15)] }))).toBe('REPEAT');
    expect(persona(year({ hours: hours(7) }))).toBe('EARLY');
    expect(persona(year({ newArtists: 15 }))).toBe('EXPLORER');
    expect(persona(year({ streak: 30 }))).toBe('CONSTANT');
    expect(persona(year())).toBe('ECLECTIC');
  });

  it('draws the picture to share even without a cover and with very long names', () => {
    const canvas = document.createElement('canvas'), long = 'Una canción con un nombre larguísimo '.repeat(6);
    drawCard(canvas, { title: 'Tu año', year: '2026', minutes: '3.000', minutesLabel: 'minutos', songsLabel: 'Canciones', artistsLabel: 'Artistas', persona: long, songs: [long], artists: [] }, null);
    expect([canvas.width, canvas.height]).toEqual([1080, 1920]);
    expect(canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data[3]).toBe(255);
  });
});

describe('The music behind the story', () => {
  beforeEach(() => jasmine.clock().install());
  afterEach(() => jasmine.clock().uninstall());

  it('blends one song into the next and lets go of both at the end', () => {
    const made: HTMLAudioElement[] = [];
    const audio = new RecapAudio(.5, () => { const element = new Audio(); spyOn(element, 'play').and.rejectWith(new Error('blocked')); spyOn(element, 'load'); spyOn(element, 'pause'); made.push(element); return element; });
    audio.play('a', 'data:audio/wav,a'); audio.play('a', 'data:audio/wav,a');
    expect(made.length).toBe(1);
    jasmine.clock().tick(900);
    expect(made[0].volume).toBeCloseTo(.5, 2);
    audio.play('b', 'data:audio/wav,b');
    jasmine.clock().tick(900);
    expect(made[0].hasAttribute('src')).toBeFalse();
    expect(made[1].volume).toBeCloseTo(.5, 2);
    audio.pause(true); expect(made[1].pause).toHaveBeenCalled();
    audio.mute(true); expect(made[1].muted).toBeTrue();
    audio.stop();
    expect(made[1].hasAttribute('src')).toBeFalse();
  });
});

describe('RecapStoryComponent', () => {
  let fixture: ComponentFixture<RecapStoryComponent>, story: RecapStoryComponent, music: any;
  const make = (change: Partial<RecapDto> = {}) => {
    fixture = TestBed.createComponent(RecapStoryComponent); story = fixture.componentInstance; story.year = year(change); fixture.detectChanges();
  };
  const dialog = () => fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
  const press = (key: string) => { (document.activeElement ?? dialog()).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); fixture.detectChanges(); };
  const touch = (x: number, held: number, target: Element = dialog()) => {
    const at = (type: string, timeStamp: number) => { const event = new PointerEvent(type, { clientX: x, bubbles: true }); Object.defineProperty(event, 'timeStamp', { value: timeStamp }); target.dispatchEvent(event); };
    at('pointerdown', 1000); at('pointerup', 1000 + held); fixture.detectChanges();
  };
  beforeEach(() => {
    spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    music = { remote: null, mainPlayer: { state: { playing: true, volume: 1 }, play: jasmine.createSpy('play') }, pauseHere: jasmine.createSpy('pauseHere'),
      getPlaybackCoverUrl: () => '', getCoverUrl: () => '', getStreamUrl: () => 'data:audio/wav,x', getYtMusicAudioUrl: jasmine.createSpy('online').and.returnValue('data:audio/wav,y') };
    TestBed.configureTestingModule({ imports: [RecapStoryComponent, TranslateModule.forRoot()], providers: [{ provide: MusicService, useValue: music },
      { provide: NotificationService, useValue: jasmine.createSpyObj('notify', ['showToast']) }] });
  });

  it('stops the player while it is open and starts it again on closing', () => {
    make();
    expect(dialog().open).toBeTrue(); expect(music.pauseHere).toHaveBeenCalledTimes(1);
    fixture.destroy();
    expect(music.mainPlayer.play).toHaveBeenCalledTimes(1);
  });

  it('leaves the music of a room alone', () => {
    music.remote = {}; make();
    expect(story.muted).toBeTrue(); expect(music.pauseHere).not.toHaveBeenCalled();
    story.toggleSound(); expect(music.pauseHere).toHaveBeenCalledTimes(1);
    fixture.destroy();
    expect(music.mainPlayer.play).not.toHaveBeenCalled();
  });

  it('shows every scene, by touch and with the keyboard, also after answering the quiz', () => {
    make();
    touch(innerWidth * .9, 100); expect(story.index).toBe(1);
    touch(5, 100); expect(story.index).toBe(0);
    touch(innerWidth * .9, 900); expect(story.index).toBe(0); expect(story.paused).toBeFalse();
    for (let step = 1; step < story.scenes.length; step++) {
      press('ArrowRight'); expect(story.index).toBe(step);
      expect(fixture.nativeElement.querySelector('.scene:not(.under) h2')).not.toBeNull();
      if (story.scene.id === 'quiz') {
        const option = fixture.nativeElement.querySelector('.options button') as HTMLButtonElement;
        option.focus(); option.click(); fixture.detectChanges();
        expect(story.guess).toBe(story.options[0]);
      }
    }
    press('ArrowRight'); expect(story.scene.id).toBe('end');
    press(' '); expect(story.paused).toBeTrue();
    press('m'); expect(story.muted).toBeTrue();
  });

  it('moves on when the time of a scene ends', () => {
    make();
    fixture.nativeElement.querySelector('.steps .now').dispatchEvent(new Event('animationend'));
    expect(story.index).toBe(1);
  });

  it('plays the songs that come from YouTube Music with their own address', () => {
    make({ topSongs: [song('v', 5, -20)] });
    expect(music.getYtMusicAudioUrl).toHaveBeenCalledWith('v.mp3');
  });

  it('gives the picture of the year', async () => {
    make();
    const link = spyOn(HTMLAnchorElement.prototype, 'click');
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);
    await story.share();
    expect(link).toHaveBeenCalledTimes(1); expect(story.sharing).toBeFalse();
  });
});
