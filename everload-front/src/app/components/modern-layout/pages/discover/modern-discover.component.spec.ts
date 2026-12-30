import { convertToParamMap } from '@angular/router';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { YtCatalogService } from '../ytmusic/yt-catalog.service';
import { ModernDiscoverComponent } from './modern-discover.component';

describe('Modern Discover', () => {
  let component: ModernDiscoverComponent;
  let music: any;
  let params: BehaviorSubject<any>;
  let router: any;
  const entry = {title:'Song',artist:'Artist',album:'Album',trackPath:'song.mp3',nasPathId:1};
  beforeEach(() => {
    localStorage.removeItem('modern_discover_country');
    params = new BehaviorSubject(convertToParamMap({}));
    music = {getCommunityChart:jasmine.createSpy().and.returnValue(of({tracks:[entry],artists:[entry],albums:[entry],updatedAt:new Date().toISOString()})),
      getRegionalDiscovery:jasmine.createSpy().and.callFake((country:string)=>of({country,updatedAt:new Date().toISOString(),shelves:[]})),
      setQueue:jasmine.createSpy(),getArtistTracks:()=>of([{...entry,path:'song.mp3'}])};
    music.BASE = 'https://everload.example';
    music.getArtistProfiles = jasmine.createSpy().and.returnValue(of([]));
    music.getCoverUrlWithCache = jasmine.createSpy().and.returnValue('/public-cover');
    music.favoriteChanges$ = new Subject();
    music.toYtMusicQueue = (tracks:any[]) => tracks.map(t=>({path:t.videoId,title:t.title,source:'ytmusic'}));
    music.getYtMusicPlaylist = jasmine.createSpy().and.returnValue(of({title:'Trending 20 Spain',tracks:[{videoId:'one',title:'One'},{videoId:'two',title:'Two'}]}));
    music.discoverYtMusicNewReleases = jasmine.createSpy().and.returnValue(of({shelves:[{title:'Albums & singles',items:[{type:'ALBUM',title:'New',browseId:'MPRE'}]},{title:'Empty',items:[]}]}));
    router = {navigate:jasmine.createSpy()};
    component = new ModernDiscoverComponent(music,router,{queryParamMap:params} as any,
      {instant:(s:string)=>s,currentLang:'es'} as any,{selectPath:jasmine.createSpy(),selectArtist:jasmine.createSpy()} as any, new YtCatalogService(music,{currentUser$:of(null)} as any));
  });
  afterEach(()=>{component.ngOnDestroy();localStorage.removeItem('modern_discover_country');});
  it('does not contact YouTube Music until the world tab opens, then caches per country', () => {
    component.ngOnInit(); expect(music.getRegionalDiscovery).not.toHaveBeenCalled();
    params.next(convertToParamMap({tab:'world'}));
    expect(music.getRegionalDiscovery).toHaveBeenCalledOnceWith('ES');
    component.selectCountry('MX'); component.selectCountry('ES');
    expect(music.getRegionalDiscovery).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('modern_discover_country')).toBe('ES');
  });
  it('cancels stale country responses and keeps the selected source separate', () => {
    const es = new Subject<any>(),mx = new Subject<any>();
    music.getRegionalDiscovery.and.callFake((country:string)=>country==='ES'?es:mx);
    component.ngOnInit(); params.next(convertToParamMap({tab:'world'})); component.selectCountry('MX');
    es.next({country:'ES',shelves:[]}); expect(component.regional).toBeUndefined();
    mx.next({country:'MX',shelves:[],updatedAt:new Date().toISOString()}); expect(component.regional!.country).toBe('MX');
  });
  it('retains the last list and date if refresh fails', () => {
    component.ngOnInit(); params.next(convertToParamMap({tab:'world'}));
    const previous = component.regional;
    music.getRegionalDiscovery.and.returnValue(throwError(()=>new Error('Offline')));
    component.loadWorld(true); expect(component.worldError).toBeTrue(); expect(component.regional).toBe(previous);
  });
  it('reloads community periods and plays the actual NAS track', () => {
    component.ngOnInit(); component.selectPeriod('month');
    expect(music.getCommunityChart).toHaveBeenCalledWith('month');
    component.play(entry);
    expect(music.setQueue.calls.mostRecent().args[0]).toBe(1);
    expect(music.setQueue.calls.mostRecent().args[1][0].path).toBe('song.mp3');
  });
  it('opens provider albums and playlists without inventing playable songs', () => {
    component.open({type:'PLAYLIST',title:'Chart',playlistId:'PL-test'},[]);
    expect(router.navigate.calls.mostRecent().args[0]).toEqual([]);
    expect(router.navigate.calls.mostRecent().args[1]).toEqual(jasmine.objectContaining({queryParams:{playlist:'PL-test',album:null,artist:null},queryParamsHandling:'merge'}));
    router.navigate.calls.reset();
    component.open({type:'ARTIST',title:'Unavailable'},[]);
    expect(router.navigate).not.toHaveBeenCalled();
  });
  it('opens an artist inside Discover and keeps the tab and list behind it', () => {
    component.ngOnInit(); params.next(convertToParamMap({tab:'world'}));
    const list = component.regional;
    component.open({type:'ARTIST',title:'Quevedo',channelId:'UC1'},[]);
    expect(router.navigate.calls.mostRecent().args[0]).toEqual([]);
    params.next(convertToParamMap({tab:'world',artist:'UC1'}));
    expect(component.detail).toEqual({kind:'artist',id:'UC1'});
    params.next(convertToParamMap({tab:'world'}));
    expect(component.detail).toBeNull();
    expect(component.regional).toBe(list);
    expect(music.getRegionalDiscovery).toHaveBeenCalledTimes(1);
  });
  it('lists and plays the songs of the main chart of the country', () => {
    music.getRegionalDiscovery.and.callFake((country:string)=>of({country,updatedAt:new Date().toISOString(),shelves:[
      {title:'Video charts',items:[{type:'PLAYLIST',title:'Trending',playlistId:'PL-'+country}]},{title:'Top artists',items:[{type:'ARTIST',title:'A',channelId:'UC1'}]}]}));
    component.ngOnInit(); params.next(convertToParamMap({tab:'world'}));
    expect(music.getYtMusicPlaylist).toHaveBeenCalledOnceWith('PL-ES');
    component.playRegional();
    expect(music.setQueue.calls.mostRecent().args[1].map((t:any)=>t.path)).toEqual(['one','two']);
    expect(component.artistShelf?.title).toBe('Top artists'); expect(component.otherShelves.length).toBe(1);
    component.selectCountry('MX'); component.selectCountry('ES');
    expect(music.getYtMusicPlaylist).toHaveBeenCalledTimes(2);
  });
  it('keeps charts and artists when the song list cannot be read', () => {
    music.getYtMusicPlaylist.and.returnValue(throwError(()=>new Error('Offline')));
    music.getRegionalDiscovery.and.callFake((country:string)=>of({country,updatedAt:new Date().toISOString(),shelves:[{title:'Video charts',items:[{type:'PLAYLIST',title:'T',playlistId:'PL'}]}]}));
    component.ngOnInit(); params.next(convertToParamMap({tab:'world'}));
    expect(component.regionalSongs).toBeUndefined(); expect(component.worldError).toBeFalse(); expect(component.shelves.length).toBe(1);
  });
  it('loads new releases once, only when their tab opens', () => {
    component.ngOnInit(); expect(music.discoverYtMusicNewReleases).not.toHaveBeenCalled();
    params.next(convertToParamMap({tab:'new'})); params.next(convertToParamMap({})); params.next(convertToParamMap({tab:'new'}));
    expect(music.discoverYtMusicNewReleases).toHaveBeenCalledTimes(1);
    expect(component.releases.length).toBe(1);
  });
  it('restores a saved country and distinguishes entries without public artwork', () => {
    localStorage.setItem('modern_discover_country','MX'); component.ngOnInit();
    expect(component.country).toBe('MX');
    params.next(convertToParamMap({tab:'world'}));
    expect(music.getRegionalDiscovery).toHaveBeenCalledOnceWith('MX');
    expect(component.entryKey(0,{...entry,trackPath:''})).not.toBe(component.entryKey(1,{...entry,trackPath:'',artist:'Other'}));
  });
  it('uses the saved artist photo even without a publicly shared song', () => {
    music.getArtistProfiles.and.returnValue(of([{name:'Artist',aliases:'Alias',imageUrl:'/api/artists/image/saved.jpg'}]));
    component.ngOnInit();
    expect(component.artistCover({...entry,trackPath:''})).toBe('https://everload.example/api/artists/image/saved.jpg?w=320');
    expect(component.artistCover({...entry,artist:' ALIAS ',trackPath:''})).toBe('https://everload.example/api/artists/image/saved.jpg?w=320');
    expect(music.getCoverUrlWithCache).not.toHaveBeenCalled();
  });
  it('keeps community results when profiles fail and falls back when a saved photo fails', () => {
    music.getArtistProfiles.and.returnValue(throwError(()=>new Error('Unavailable')));
    component.ngOnInit();
    expect(component.community?.tracks.length).toBe(1);
    expect(component.artistCover(entry)).toBe('/public-cover');
    music.getArtistProfiles.and.returnValue(of([{name:'Artist',aliases:'',imageUrl:'https://images.example/photo.jpg'}]));
    component.loadCommunity();
    expect(component.artistCover(entry)).toBe('https://images.example/photo.jpg');
    const image=document.createElement('img');
    component.artistImageFailed(entry,{target:image} as unknown as Event);
    expect(component.artistCover(entry)).toBe('/public-cover');
    expect(image.hidden).toBeFalse();
    component.artistImageFailed(entry,{target:image} as unknown as Event);
    expect(image.hidden).toBeTrue();
  });
});
