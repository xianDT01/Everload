import { ChangeDetectorRef, ElementRef } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { MusicMetadataDto } from '../../services/music.service';
import { ModernNoticesService } from '../modern-layout/notices/modern-notices.service';
import { NowPlayingPanelComponent } from './now-playing-panel.component';

export function song(path: string, extra: Partial<MusicMetadataDto> = {}): MusicMetadataDto {
  return {
    name: path, path, directory: false, size: 2048, lastModified: '', title: '', artist: '', album: '', duration: 0,
    format: '', bpm: 0, hasCover: false, source: 'nas', ...extra
  } as MusicMetadataDto;
}

/** The desktop with every service replaced: nothing here reaches the network or makes a sound. */
export function desktopHarness() {
  const player$ = new BehaviorSubject<any>({ currentTrack: null, playing: false, currentTime: 0, duration: 0, volume: 1, pathId: null });
  const queue$ = new BehaviorSubject<any>({ tracks: [], pathId: 1, index: -1 });
  const user$ = new BehaviorSubject<any>({ username: 'panel-test', role: 'ADMIN' });
  const groups$ = new BehaviorSubject<any[]>([]);
  const alerts$ = new Subject<any>();
  const player = {
    state$: player$,
    ...jasmine.createSpyObj('player', ['seek', 'setVolume', 'setEqBand', 'setWinampEq', 'setBalance', 'setChannelMode']),
    getFrequencyData: jasmine.createSpy('frequencies').and.returnValue(null),
    getTimeDomainData: jasmine.createSpy('samples').and.returnValue(null)
  };
  const music: any = {
    mainPlayer: player, deckAPlayer: { setChannelMode: jasmine.createSpy() }, deckBPlayer: { setChannelMode: jasmine.createSpy() },
    shuffle$: of(false), repeat$: of('off'), queue$, favoriteChanges$: new Subject<any>(), nowPlayingPanelOpen: true, BASE: 'http://back', coverOverrideMap: new Map(),
    ...jasmine.createSpyObj('music', {
      getFavorites: of([]), setQueue: undefined, updateQueue: undefined, getPlaybackCoverUrl: 'cover.jpg', getCoverUrlWithCache: 'cover.jpg', toggleFavorite: of({ isFavorite: true }),
      getHistory: of([]), getListeningStats: of({ totalPlays: 3, topTracks: [] }), getPlaylists: of([]), getLibraryOverview: of({ tracks: [] }),
      fetchYoutubeMetadata: of({ found: false }), getArtistProfiles: of([]), getArtistImage: of({ found: false }), uploadArtistImageFromUrl: of({}),
      createArtistProfile: of({}), createPlaylist: of({}), deletePlaylist: of({}), renamePlaylist: of({}), addTrackToPlaylist: of({}),
      removeTrackFromPlaylist: of({}), search: of([]), getLyrics: of({ source: 'none' }), fetchCoverIfNeeded: undefined, invalidateTrackCover: undefined,
      refreshMediaSessionMetadata: undefined, invalidateBrowseCache: undefined, browse: of({ items: [] }), ytDlpQueue: of({}), ytDlpJobStatus: of({}), playNextMain: undefined
    })
  };
  const nas = jasmine.createSpyObj('nas', {
    getPaths: of([]), updateMetadata: of({}), uploadTrackCover: of({}), mkdir: of({}), rename: of({}), move: of({}), trashFile: of({}),
    trashItems: of([]), uploadFiles: of({}), copyFile: of({}), downloadFolderZip: of(new Blob()), downloadFile: of(new Blob())
  });
  const chat: any = {
    groups$, newMessageAlert$: alerts$, currentPollGroupId: null, desktopNotices: null,
    ...jasmine.createSpyObj('chat', {
      getActiveUsers: of([]), isGroupUnread: true, sendBuzz: of({}), startPrivateChat: of({}), refreshGroups: undefined
    })
  };
  const auth: any = {
    currentUser$: user$, getCurrentUser: () => user$.value, canManageNas: jasmine.createSpy('canManageNas').and.returnValue(true),
    getAvatarUrl: () => 'avatar.png', logout: jasmine.createSpy('logout')
  };
  const http = jasmine.createSpyObj('http', { get: of() });
  const translate = { instant: (key: string, values?: object) => values ? `${key} ${JSON.stringify(values)}` : key };
  const sanitizer = { bypassSecurityTrustResourceUrl: (url: string) => url } as unknown as DomSanitizer;
  const host = document.createElement('div');
  const notices = new ModernNoticesService(music);
  const desktop = new NowPlayingPanelComponent(music, nas, chat, auth, http, { detectChanges: jasmine.createSpy() } as unknown as ChangeDetectorRef,
    { backendUrl: 'http://back' } as any, sanitizer, translate as any, new ElementRef(host), notices);
  const sound = spyOn<any>(desktop, 'playSound');
  return { desktop, inside: desktop as any, notices, player$, queue$, user$, groups$, alerts$, player, music, nas, chat, auth, http, host, sound };
}

export type DesktopHarness = ReturnType<typeof desktopHarness>;

/** Removes what the desktop keeps in the browser, leaving the rest as it was. */
export function clearDesktopStorage(): void {
  for (const key of Object.keys(localStorage)) if (key.startsWith('everload.windows')) localStorage.removeItem(key);
}
