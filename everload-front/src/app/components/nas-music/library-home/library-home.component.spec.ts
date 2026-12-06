import { CommonModule } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { MusicService } from '../../../services/music.service';
import { LibraryHomeComponent } from './library-home.component';
import { PlaylistArtworkComponent } from '../playlist-artwork/playlist-artwork.component';
import { EverwaveRevealDirective } from './everwave-reveal.directive';

describe('EverWave home layout', () => {
  let fixture: ComponentFixture<LibraryHomeComponent>;
  let component: LibraryHomeComponent;
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [LibraryHomeComponent], imports: [CommonModule, TranslateModule.forRoot(), PlaylistArtworkComponent, EverwaveRevealDirective],
      providers: [{ provide: MusicService, useValue: { getCoverUrlWithCache: () => '' } }]
    }).compileComponents();
    fixture = TestBed.createComponent(LibraryHomeComponent);
    component = fixture.componentInstance;
    component.albums = Array.from({ length: 6 }, (_, i) => ({ album: `Album ${i}`, artist: 'Artist', pathId: 1, track: { path: `${i}.mp3` } as any }));
    component.continueAlbums = component.albums;
    component.artists = [{ artist: 'Artist', pathId: 1, tracks: [component.albums[0].track] }];
    component.recent = [{ name: 'Recent', path: 'recent.mp3', nasPathId: 1, duration: 90 } as any];
    component.playlists = [{ id: 8, name: 'My playlist', tracks: [] }];
    fixture.detectChanges();
  });
  const clickFilter = (fixture: ComponentFixture<LibraryHomeComponent>, index: number) => {
    fixture.nativeElement.querySelectorAll('.ew-filters button')[index].click();
    fixture.detectChanges();
  };

  it('shows four albums, artists and recent songs in the overview', () => {
    expect(fixture.nativeElement.querySelectorAll('.ew-continue-grid .ew-album').length).toBe(4);
    expect(fixture.nativeElement.querySelectorAll('.ew-playlists .ew-album').length).toBe(1);
    expect(fixture.nativeElement.querySelectorAll('.ew-artist').length).toBe(1);
    expect(fixture.nativeElement.querySelectorAll('.ew-track').length).toBe(1);
  });
  it('filters albums, artists and playlists without navigation or playback', () => {
    const play = spyOn(component.albumPlay, 'emit');
    clickFilter(fixture, 1);
    expect(fixture.nativeElement.querySelectorAll('.ew-album').length).toBe(6);
    expect(fixture.nativeElement.querySelector('.ew-recent')).toBeNull();
    clickFilter(fixture, 2);
    expect(fixture.nativeElement.querySelectorAll('.ew-artist').length).toBe(1);
    clickFilter(fixture, 3);
    expect(fixture.nativeElement.querySelector('.ew-album').textContent).toContain('My playlist');
    expect(play).not.toHaveBeenCalled();
  });
  it('emits the actual album, artist, playlist and recent track on activation', () => {
    const album = spyOn(component.albumPlay, 'emit');
    const artist = spyOn(component.artistPlay, 'emit');
    const track = spyOn(component.trackPlay, 'emit');
    const playlist = spyOn(component.playlistOpen, 'emit');
    fixture.nativeElement.querySelector('.ew-album').click();
    fixture.nativeElement.querySelector('.ew-artist').click();
    fixture.nativeElement.querySelector('.ew-track').click();
    clickFilter(fixture, 3);
    fixture.nativeElement.querySelector('.ew-album').click();
    expect(album).toHaveBeenCalledWith(component.albums[0]);
    expect(artist).toHaveBeenCalledWith(component.artists[0]);
    expect(track).toHaveBeenCalledWith(component.recent[0]);
    expect(playlist).toHaveBeenCalledWith(component.playlists[0]);
  });
  it('keeps a placeholder when a cover fails', () => {
    const image: HTMLImageElement = fixture.nativeElement.querySelector('.ew-artwork img');
    image.dispatchEvent(new Event('error'));
    expect(image.hidden).toBeTrue();
    expect(fixture.nativeElement.querySelector('.ew-artwork .ew-placeholder')).not.toBeNull();
    image.dispatchEvent(new Event('load'));
    expect(image.hidden).toBeFalse();
  });
  it('exposes folder navigation independently from filters', () => {
    const folders = spyOn(component.foldersOpen, 'emit');
    fixture.nativeElement.querySelector('.ew-folder-button').click();
    expect(folders).toHaveBeenCalled();
    expect(component.filter).toBe('all');
  });
  it('formats missing and valid durations consistently', () => {
    expect(component.duration(0)).toBe('--:--');
    expect(component.duration(NaN)).toBe('--:--');
    expect(component.duration(185)).toBe('3:05');
  });
  it('does not truncate the overview to five artists and opens the complete artist view', () => {
    fixture.componentRef.setInput('artists', Array.from({ length: 65 }, (_, i) => ({ artist: `Artist ${i}`, pathId: 1, tracks: [component.albums[0].track] })));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.ew-artists-overview .ew-artist').length).toBe(48);
    fixture.nativeElement.querySelector('.ew-artists').closest('section').querySelector('.ew-see-all').click();
    fixture.detectChanges();
    expect(component.filter).toBe('artists');
    expect(fixture.nativeElement.querySelector('.ew-artists-overview')).toBeNull();
    fixture.nativeElement.querySelector('.ew-more').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.ew-artist').length).toBe(65);
  });
  it('opens the actual playlist directly from the overview without starting playback', () => {
    const playlist = spyOn(component.playlistOpen, 'emit');
    const album = spyOn(component.albumPlay, 'emit');
    fixture.nativeElement.querySelector('.ew-playlists .ew-album').click();
    expect(playlist).toHaveBeenCalledWith(component.playlists[0]);
    expect(album).not.toHaveBeenCalled();
  });
  it('opens the full album collection from its overview shortcut', () => {
    fixture.nativeElement.querySelector('.ew-continue-grid').closest('section').querySelector('.ew-see-all').click();
    fixture.detectChanges();
    expect(component.filter).toBe('albums');
    expect(fixture.nativeElement.querySelectorAll('.ew-album').length).toBe(6);
  });
  it('changes the featured album without playing until the play button is pressed', () => {
    const play = spyOn(component.albumPlay, 'emit');
    fixture.nativeElement.querySelectorAll('.ew-feature-navigation button')[1].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.ew-feature h2').textContent).toBe('Album 1');
    expect(play).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('.ew-feature-play').click();
    expect(play).toHaveBeenCalledWith(component.albums[1]);
  });
  it('wraps featured navigation and supports an empty or fallback library', () => {
    component.changeFeatured(-1);
    expect(component.featuredAlbum).toBe(component.albums[5]);
    fixture.componentRef.setInput('continueAlbums', []);
    fixture.detectChanges();
    expect(component.featuredAlbum).toBe(component.albums[5]);
    fixture.componentRef.setInput('albums', []);
    fixture.detectChanges();
    component.changeFeatured(1);
    expect(component.featuredAlbum).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.ew-feature')).toBeNull();
  });
  it('plays real albums from the discovery shelf', () => {
    const play = spyOn(component.albumPlay, 'emit');
    fixture.nativeElement.querySelectorAll('.ew-shelf .ew-album')[2].click();
    expect(play).toHaveBeenCalledWith(component.albums[2]);
  });
  it('skips missing feature covers and removes the feature if none are available', () => {
    component.featuredCoverFailed(component.albums[0]);
    expect(component.featuredAlbum).toBe(component.albums[1]);
    component.albums.forEach(album => component.featuredCoverFailed(album));
    fixture.componentRef.setInput('coverRevision', 1);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.ew-feature')).toBeNull();
  });
  const imageEvent = (src: string) => ({ target: { currentSrc: src, src } } as unknown as Event);
  it('retains the decoded cover until the next cover finishes its transition', () => {
    component.featuredImageLoaded(component.albums[0], imageEvent('first.jpg'));
    component.changeFeatured(1);
    expect(component.previousFeaturedFrame?.src).toBe('first.jpg');
    expect(component.loadedFeaturedKey).toBe('');
    component.featuredImageLoaded(component.albums[1], imageEvent('second.jpg'));
    component.featuredTransitionEnded(component.albums[0]);
    expect(component.previousFeaturedFrame?.src).toBe('first.jpg');
    component.featuredTransitionEnded(component.albums[1]);
    expect(component.previousFeaturedFrame).toBeUndefined();
  });
  it('ignores stale image loads and preserves the visible cover during rapid navigation', () => {
    component.featuredImageLoaded(component.albums[0], imageEvent('first.jpg'));
    component.changeFeatured(1);
    component.changeFeatured(1);
    component.featuredImageLoaded(component.albums[1], imageEvent('late.jpg'));
    expect(component.loadedFeaturedKey).toBe('');
    expect(component.previousFeaturedFrame?.src).toBe('first.jpg');
    component.featuredImageLoaded(component.albums[2], imageEvent('third.jpg'));
    expect(component.loadedFeaturedKey).toBe(component.albumKey(0, component.albums[2]));
  });
  it('removes the previous cover immediately when reduced motion is enabled', () => {
    component.featuredImageLoaded(component.albums[0], imageEvent('first.jpg'));
    component.changeFeatured(1);
    spyOn(window, 'matchMedia').and.returnValue({ matches: true } as MediaQueryList);
    component.featuredImageLoaded(component.albums[1], imageEvent('second.jpg'));
    expect(component.previousFeaturedFrame).toBeUndefined();
  });
});
