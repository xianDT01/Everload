import { sizedPhoto } from '../../../../services/photo-size';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { CommunityChart, CommunityChartEntry, MusicMetadataDto, MusicService, RegionalDiscovery, YtMusicDiscoverItemDto, YtMusicDiscoverShelfDto } from '../../../../services/music.service';
import { ModernStateService } from '../../modern-state.service';
import { YtCatalogService, YtDetailRef, detailFromParams, detailOfItem, detailParams } from '../ytmusic/yt-catalog.service';

type Tab = 'community' | 'world' | 'new';
interface RegionalSongs { title: string; tracks: MusicMetadataDto[]; }

@Component({selector:'app-modern-discover',templateUrl:'./modern-discover.component.html',styleUrls:['./modern-discover.component.css']})
export class ModernDiscoverComponent implements OnInit, OnDestroy {
  tab: Tab = 'community';
  /** Artist, album or playlist open over the lists. */
  detail: YtDetailRef | null = null;
  period: 'week' | 'month' | 'all' = 'week';
  country = 'ES';
  readonly countries = ['ES','PT','FR','GB','DE','IT','US','MX','AR','BR','ZZ'];
  community?: CommunityChart;
  regional?: RegionalDiscovery;
  loadingCommunity = false;
  loadingWorld = false;
  communityError = false;
  worldError = false;
  actionError = false;
  /** Songs of the country's main chart, in the order the chart gives them. */
  regionalSongs?: RegionalSongs;
  releases: YtMusicDiscoverShelfDto[] = [];
  loadingNew = false;
  newError = false;
  private releasesAt = 0;
  private newSub?: Subscription;
  private songsSub?: Subscription;
  private readonly songsCache = new Map<string, RegionalSongs>();
  private actionSub?: Subscription;
  private communitySub?: Subscription;
  private worldSub?: Subscription;
  private routeSub?: Subscription;
  private profilesSub?: Subscription;
  private readonly artistPhotos = new Map<string, string>();
  private readonly failedArtistPhotos = new Set<string>();
  private readonly regionalCache = new Map<string, RegionalDiscovery>();

  constructor(public music: MusicService, private readonly router: Router, private readonly route: ActivatedRoute,
              private readonly translate: TranslateService, private readonly state: ModernStateService, private readonly catalog: YtCatalogService) {}

  ngOnInit(): void {
    try { const saved = localStorage.getItem('modern_discover_country'); if (saved && this.countries.includes(saved)) this.country = saved; } catch {}
    this.loadCommunity();
    this.routeSub = this.route.queryParamMap.subscribe(params => {
      const tab = params.get('tab');
      this.tab = tab === 'world' || tab === 'new' ? tab : 'community';
      this.detail = detailFromParams(params);
      this.actionError = false;
      if (this.detail) return; // The list behind loads when the detail closes.
      if (this.tab === 'world') this.loadWorld();
      else if (this.tab === 'new') this.loadNew();
    });
  }

  ngOnDestroy(): void { this.communitySub?.unsubscribe(); this.worldSub?.unsubscribe(); this.routeSub?.unsubscribe(); this.actionSub?.unsubscribe(); this.profilesSub?.unsubscribe(); this.newSub?.unsubscribe(); this.songsSub?.unsubscribe(); }

  selectPeriod(period: 'week' | 'month' | 'all'): void {
    if (period === this.period) return;
    this.period = period; this.loadCommunity();
  }

  loadCommunity(): void {
    this.communitySub?.unsubscribe(); this.loadingCommunity = true; this.communityError = false; this.community = undefined;
    this.communitySub = this.music.getCommunityChart(this.period).subscribe({
      next: result => { this.community = result; this.loadingCommunity = false; this.loadArtistPhotos(); },
      error: () => { this.communityError = true; this.loadingCommunity = false; }
    });
  }

  selectCountry(country: string): void {
    if (!this.countries.includes(country) || country === this.country) return;
    this.country = country;
    try { localStorage.setItem('modern_discover_country',country); } catch {}
    this.loadWorld();
  }

  loadWorld(force = false): void {
    this.worldSub?.unsubscribe(); this.worldError = false;
    const cached = this.regionalCache.get(this.country);
    this.regional = cached;
    this.songsSub?.unsubscribe(); this.regionalSongs = this.songsCache.get(this.country);
    if (!force && cached && Date.now() - Date.parse(cached.updatedAt) < 600000) { this.loadingWorld = false; this.loadRegionalSongs(); return; }
    this.loadingWorld = true;
    this.worldSub = this.music.getRegionalDiscovery(this.country).subscribe({
      next: result => { this.regionalCache.set(this.country,result); this.regional = result; this.loadingWorld = false; this.loadRegionalSongs(force); },
      error: () => { this.worldError = true; this.loadingWorld = false; }
    });
  }

  private loadRegionalSongs(force = false): void {
    const country = this.country, chart = this.chartItems[0];
    if (!chart?.playlistId || (!force && this.songsCache.has(country))) return;
    this.songsSub?.unsubscribe();
    this.songsSub = this.music.getYtMusicPlaylist(chart.playlistId).subscribe({
      next: playlist => {
        const tracks = this.music.toYtMusicQueue(playlist.tracks);
        if (!tracks.length) return;
        this.regionalSongs = {title:playlist.title || chart.title,tracks};
        this.songsCache.set(country, this.regionalSongs);
      }, error: () => { /* The charts and artists are still useful without the song list. */ }
    });
  }

  loadNew(force = false): void {
    if (!force && this.releases.length && Date.now() - this.releasesAt < 600000) return;
    this.newSub?.unsubscribe(); this.newError = false; this.loadingNew = true;
    this.newSub = this.music.discoverYtMusicNewReleases().subscribe({
      next: result => { this.releases = (result.shelves || []).filter(s => s.items?.length); this.releasesAt = Date.now(); this.loadingNew = false; },
      error: () => { this.newError = true; this.loadingNew = false; }
    });
  }

  countryName(code = this.country): string {
    if (code === 'ZZ') return this.translate.instant('DISCOVER.GLOBAL');
    try { return new Intl.DisplayNames([this.translate.currentLang || 'es'], {type:'region'}).of(code) || code; }
    catch { return code; }
  }

  get shelves(): YtMusicDiscoverShelfDto[] { return this.regional?.shelves.filter(s => s.items?.length) || []; }

  get chartItems(): YtMusicDiscoverItemDto[] { return this.shelves.find(s => s.items[0].type === 'PLAYLIST')?.items || []; }
  get artistShelf(): YtMusicDiscoverShelfDto | undefined { return this.shelves.find(s => s.items[0].type === 'ARTIST'); }
  get otherShelves(): YtMusicDiscoverShelfDto[] { return this.shelves.filter(s => s !== this.artistShelf); }

  shelfTitle(shelf: YtMusicDiscoverShelfDto): string {
    const key = shelf.title === 'Video charts' ? 'DISCOVER.REGIONAL_CHARTS'
      : shelf.title === 'Top artists' ? 'DISCOVER.REGIONAL_ARTISTS' : null;
    return key ? this.translate.instant(key) : shelf.title;
  }

  cover(entry: CommunityChartEntry): string { return entry.trackPath ? this.music.getCoverUrlWithCache(entry.nasPathId,entry.trackPath,'nas') : ''; }

  private artistKey(value: string): string {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  }

  private loadArtistPhotos(): void {
    this.profilesSub?.unsubscribe();
    if (!this.community?.artists.length) return;
    this.profilesSub = this.music.getArtistProfiles().subscribe({
      next: profiles => {
        this.artistPhotos.clear();
        for (const profile of profiles) {
          if (!profile.imageUrl) continue;
          const url = profile.imageUrl.startsWith('http') ? profile.imageUrl : `${this.music.BASE}${profile.imageUrl}`;
          for (const name of [profile.name,...(profile.aliases || '').split(/[\n,]+/)]) {
            const key = this.artistKey(name);
            if (key) this.artistPhotos.set(key,url);
          }
        }
      }, error: () => { /* Keep the chart and its public cover fallback available. */ }
    });
  }

  artistCover(entry: CommunityChartEntry): string {
    const photo = this.artistPhotos.get(this.artistKey(entry.artist));
    return photo && !this.failedArtistPhotos.has(photo) ? sizedPhoto(photo) : this.cover(entry);
  }

  artistImageFailed(entry: CommunityChartEntry, event: Event): void {
    const photo = this.artistPhotos.get(this.artistKey(entry.artist));
    if (photo && !this.failedArtistPhotos.has(photo)) this.failedArtistPhotos.add(photo);
    else (event.target as HTMLImageElement).hidden = true;
  }

  private track(entry: CommunityChartEntry): MusicMetadataDto {
    return {name:entry.title,path:entry.trackPath,title:entry.title,artist:entry.artist,album:entry.album,nasPathId:entry.nasPathId,
      source:'nas',directory:false,size:0,lastModified:'',duration:0,format:'',bpm:0,hasCover:true};
  }

  play(entry: CommunityChartEntry): void { this.music.setQueue(entry.nasPathId,[this.track(entry)],0); }
  playTop(): void {
    const first = this.community?.tracks[0];
    if (!first) return;
    const tracks = this.community!.tracks.map(t => this.track(t));
    this.music.setQueue(first.nasPathId,tracks,0);
  }

  openArtist(entry: CommunityChartEntry): void {
    if (this.state.pathId !== entry.nasPathId) this.state.selectPath(entry.nasPathId);
    this.state.selectArtist(entry.artist);
    this.router.navigate(['/modern/artists']);
  }

  playAlbum(entry: CommunityChartEntry): void {
    this.actionSub?.unsubscribe(); this.actionError = false;
    this.actionSub = this.music.getArtistTracks(entry.nasPathId,entry.artist,[],1000).subscribe({
      next: tracks => {
        const album = tracks.filter(t => t.album?.trim().toLocaleLowerCase() === entry.album.trim().toLocaleLowerCase());
        if (album.length) this.music.setQueue(entry.nasPathId,album,0);
        else this.actionError = true;
      }, error: () => { this.actionError = true; }
    });
  }

  /** Songs play; artists, albums and playlists open here, without leaving Discover. */
  open(item: YtMusicDiscoverItemDto, items: YtMusicDiscoverItemDto[]): void {
    if (item.type === 'SONG') { this.catalog.playItem(item, items); return; }
    const ref = detailOfItem(item);
    if (ref) this.show(ref);
  }

  openArtistName(name: string): void {
    this.actionSub?.unsubscribe(); this.actionError = false;
    this.actionSub = this.music.resolveYtMusicArtist(name).subscribe({
      next: result => { if (result.channelId) this.show({kind:'artist',id:result.channelId}); else this.actionError = true; },
      error: () => { this.actionError = true; }
    });
  }

  private show(ref: YtDetailRef): void {
    this.router.navigate([], {relativeTo:this.route,queryParams:detailParams(ref),queryParamsHandling:'merge'});
  }

  playRegional(): void { this.catalog.play(this.regionalSongs?.tracks || []); }
  entryKey(_index: number, entry: CommunityChartEntry): string { return JSON.stringify([entry.nasPathId,entry.trackPath,entry.artist,entry.album,entry.title]); }
}
