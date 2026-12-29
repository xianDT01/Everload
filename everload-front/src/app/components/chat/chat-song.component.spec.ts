import { ChatSongComponent } from './chat-song.component';
import { chatColor, personColor, sameMessages } from './chat-look';

describe('Song in the chat', () => {
  const song = (extra: object = {}) => ({ id: 1, messageType: 'SONG', content: 'a.mp3', videoId: '2', videoTitle: 'A', channelTitle: 'B', durationSeconds: 61, reactions: [], ...extra } as any);
  let music: any;
  let card: ChatSongComponent;
  beforeEach(() => {
    music = { mainPlayer: { state: { currentTrack: null, pathId: null, playing: false }, togglePlay: jasmine.createSpy() }, setQueue: jasmine.createSpy(), getPlaybackCoverUrl: (_: any, id: number) => `cover/${id}` };
    card = new ChatSongComponent(music, { hasNasAccess: () => false } as any);
  });

  it('plays a song of the library only for who can hear it', () => {
    card.message = song();
    expect([card.cover, card.length, card.allowed, card.label]).toEqual(['cover/2', '1:01 · ', false, 'CHAT.SONG_NO_ACCESS']);
    (card as any).auth.hasNasAccess = () => true;
    card.toggle();
    expect(music.setQueue).toHaveBeenCalledOnceWith(2, [card.track], 0);
    music.mainPlayer.state = { currentTrack: card.track, pathId: 2, playing: true };
    expect([card.playing, card.label]).toEqual([true, 'RADIO.PAUSE']);
    card.toggle();
    expect(music.mainPlayer.togglePlay).toHaveBeenCalledTimes(1);
  });

  it('plays an online song for everybody', () => {
    card.message = song({ videoId: 'ytmusic', content: 'abc', durationSeconds: null });
    expect([card.nas, card.allowed, card.length, card.label]).toEqual([false, true, '', 'COMMON.PLAY']);
  });

  it('gives everybody a colour and falls back to the usual one', () => {
    expect(personColor('Ana')).toBe(personColor('ana'));
    expect(personColor(null)).toMatch(/^#/);
    expect([chatColor('discord').color, chatColor('x').id]).toEqual(['#a5a2ff', 'everload']);
    expect(sameMessages([song()], [song()])).toBeTrue();
    expect(sameMessages([song()], [song({ reactions: [{ emoji: '🔥', users: ['ana'], mine: false }] })])).toBeFalse();
  });
});
