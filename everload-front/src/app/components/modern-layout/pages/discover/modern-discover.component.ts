import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { CommunityChart, CommunityChartEntry, MusicMetadataDto, MusicService, RegionalDiscovery, YtMusicDiscoverItemDto, YtMusicDiscoverShelfDto } from '../../../../services/music.service';
import { ModernStateService } from '../../modern-state.service';

@Component({selector:'app-modern-discover',templateUrl:'./modern-discover.component.html',styleUrls:['./modern-discover.component.css']})
export class ModernDiscoverComponent implements OnInit, OnDestroy {
  tab: 'community' | 'world' = 'community';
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
  private actionSub?: Subscription;
  private communitySub?: Subscription;
  private worldSub?: Subscription;
  private routeSub?: Subscription;
  private profilesSub?: Subscription;
  private artistPhotos = new Map<string, string>();
  private failedArtistPhotos = new Set<string>();
  private regionalCache = new Map<string, RegionalDiscovery>();

  constructor(public music: MusicService, private router: Router, private route: ActivatedRoute,
              private translate: TranslateService, private state: ModernStateService) {}

  ngOnInit(): void {
    try { const saved = localStorage.getItem('modern_discover_country'); if (saved && this.countries.includes(saved)) this.country = saved; } catch {}
    this.loadCommunity();
    this.routeSub = this.route.queryParamMap.subscribe(params => {
      this.tab = params.get('tab') === 'world' ? 'world' : 'community';
      if (this.tab === 'world') this.loadWorld();
    });
  }

  ngOnDestroy(): void { this.communitySub?.unsubscribe(); this.worldSub?.unsubscribe(); this.routeSub?.unsubscribe(); this.actionSub?.unsubscribe(); this.profilesSub?.unsubscribe(); }

  selectTab(tab: 'community' | 'world'): void {
    this.router.navigate([], {relativeTo:this.route,queryParams:{tab:tab === 'world' ? 'world' : null},queryParamsHandling:'merge'});
  }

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
    if (!force && cached && Date.now() - Date.parse(cached.updatedAt) < 600000) { this.loadingWorld = false; return; }
    this.loadingWorld = true;
    this.worldSub = this.music.getRegionalDiscovery(this.country).subscribe({
      next: result => { this.regionalCache.set(this.country,result); this.regional = result; this.loadingWorld = false; },
      error: () => { this.worldError = true; this.loadingWorld = false; }
    });
  }

  countryName(code = this.country): string {
    if (code === 'ZZ') return this.translate.instant('DISCOVER.GLOBAL');
    try { return new Intl.DisplayNames([this.translate.currentLang || 'es'], {type:'region'}).of(code) || code; }
    catch { return code; }
  }

  get shelves(): YtMusicDiscoverShelfDto[] { return this.regional?.shelves.filter(s => s.items?.length) || []; }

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
    return photo && !this.failedArtistPhotos.has(photo) ? photo : this.cover(entry);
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

  openRegional(item: YtMusicDiscoverItemDto): void {
    if (item.type === 'SONG' && item.track) this.music.setQueue(-20,this.music.toYtMusicQueue([item.track]),0);
    else {
      const queryParams = item.playlistId ? {playlist:item.playlistId} : item.browseId ? {album:item.browseId} : item.channelId ? {artist:item.channelId} : null;
      if (queryParams) this.router.navigate(['/modern/ytmusic'],{queryParams});
    }
  }

  playable(item: YtMusicDiscoverItemDto): boolean { return !!(item.track || item.playlistId || item.browseId || item.channelId); }
  entryKey(_index: number, entry: CommunityChartEntry): string { return JSON.stringify([entry.nasPathId,entry.trackPath,entry.artist,entry.album,entry.title]); }
  itemKey(_index: number, item: YtMusicDiscoverItemDto): string { return item.playlistId || item.browseId || item.channelId || item.track?.videoId || item.title; }
}
