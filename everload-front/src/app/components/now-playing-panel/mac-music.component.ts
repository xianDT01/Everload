import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import { TranslateModule } from '@ngx-translate/core';
import { MusicMetadataDto, MusicService } from '../../services/music.service';
import { Album, albumsOf, Artist, DesktopLibrary, fold } from './desktop-library';
import { DesktopPlayer, Place, PlaceKind } from './desktop-player';
import { PlayerMenuComponent } from './player-menu.component';

const DARK_KEY = 'everload.windows.macDark';
const ROW = 28;

/** Music as a Mac shows it: a sidebar, the display with the controls on top and the library below. */
@Component({
  selector: 'app-mac-music', standalone: true, changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, ScrollingModule, TranslateModule, PlayerMenuComponent],
  templateUrl: './mac-music.component.html', styleUrls: ['./mac-music.component.css'],
  host: { '[class.dark]': 'dark' }
})
export class MacMusicComponent extends DesktopPlayer {
  @ViewChild('list') list?: CdkVirtualScrollViewport;
  dark = false;
  side: 'queue' | 'lyrics' | null = null;
  /** How many covers are drawn; more come when the end is near. */
  shown = 60;
  albums: Album[] = [];
  artists: Artist[] = [];
  album?: Album;
  artist?: Artist;
  artistAlbums: Album[] = [];
  loose: MusicMetadataDto[] = [];
  private back: Place[] = [];
  readonly libraryPlaces: { kind: PlaceKind; label: string; icon: string }[] = [
    { kind: 'recent', label: 'XPM.RECENT', icon: 'schedule' }, { kind: 'artists', label: 'XPM.ARTISTS', icon: 'mic' }, { kind: 'albums', label: 'XPM.ALBUMS', icon: 'album' },
    { kind: 'songs', label: 'XPM.SONGS', icon: 'music_note' }, { kind: 'liked', label: 'XPM.LIKED', icon: 'star' }];

  constructor(music: MusicService, library: DesktopLibrary, changes: ChangeDetectorRef) {
    super(music, library, changes);
    this.place = { kind: 'home' };
    try { this.dark = localStorage.getItem(DARK_KEY) === '1'; } catch { /* Light. */ }
  }

  get heading(): string {
    const { kind, id } = this.place;
    if (kind === 'playlist') return this.library.playlists.find(list => String(list.id) === id)?.name ?? '';
    return this.libraryPlaces.find(item => item.kind === kind)?.label ?? 'XPM.HOME';
  }
  get auto() { return this.place.kind === 'auto' ? this.library.autos.find(auto => this.autoKey(auto) === this.place.id) : undefined; }
  get canReturn(): boolean { return this.back.length > 0; }

  override go(kind: PlaceKind, id?: string): void {
    if (!this.isAt(kind, id)) this.back = [...this.back, this.place].slice(-20);
    this.shown = 60; super.go(kind, id); this.list?.scrollToIndex(0);
  }
  return(): void { const place = this.back.pop(); if (place) { const rest = this.back; this.go(place.kind, place.id); this.back = rest; } }

  override fill(): void {
    // Looking for something from the start, an album or a list looks in everything.
    super.fill();
    const word = fold(this.query.trim()), { library, place } = this, has = (text: string) => !word || fold(text).includes(word);
    this.albums = place.kind === 'albums' ? library.albums.filter(album => has(album.name + ' ' + album.artist)) : [];
    this.artists = place.kind === 'artists' || place.kind === 'artist' ? library.artists.filter(artist => has(artist.name)) : [];
    this.album = place.kind === 'album' ? library.albums.find(album => album.key === place.id) : undefined;
    if (place.kind === 'artist') this.artist = library.artists.find(artist => artist.key === place.id);
    else this.artist = place.kind === 'artists' ? this.artists[0] : undefined;
    this.artistAlbums = this.artist ? albumsOf(this.artist.songs) : [];
    this.loose = this.artist ? this.artist.songs.filter(song => !song.album) : [];
  }
  override find(text: string): void {
    if (text && ['home', 'album', 'auto'].includes(this.place.kind)) this.go('songs');
    super.find(text);
    this.shown = 60;
  }
  /** The album of the whole library, not only the songs of one artist. */
  openAlbum(album?: Album): void { if (album) this.go('album', album.key); }
  more(event: Event): void { const at = event.target as HTMLElement; if (at.scrollTop + at.clientHeight > at.scrollHeight - 500 && this.shown < Math.max(this.albums.length, this.artistAlbums.length)) this.shown += 60; }
  reveal = (index: number): void => {
    const view = this.list; if (!view) return;
    const top = view.measureScrollOffset(), size = view.getViewportSize();
    if (index * ROW < top) view.scrollToIndex(index); else if ((index + 1) * ROW > top + size) view.scrollToOffset((index + 1) * ROW - size);
  };

  open(side: 'queue' | 'lyrics'): void { this.side = this.side === side ? null : side; this.songChanged(); }
  protected override songChanged(): void { if (this.side === 'lyrics') this.panel.loadLyricsForTrack(); }
  tone(): void { this.dark = !this.dark; try { localStorage.setItem(DARK_KEY, this.dark ? '1' : '0'); } catch { /* Not remembered. */ } }
  options(event: MouseEvent): void {
    const { panel } = this;
    this.openMenu(event, [
      { label: 'XPM.REFRESH', run: () => this.library.load(true) }, { label: 'XPM.NEW_LIST', run: () => { this.newList = ''; this.changes.markForCheck(); } }, {},
      { label: 'XPM.DARK', checked: this.dark, run: () => { this.tone(); this.changes.markForCheck(); } }, { label: 'XPM.WHOLE_SCREEN', checked: panel.isFullscreen, run: () => panel.toggleFullscreen() }, { label: 'WINDOWS.EQUALIZER', run: () => panel.openEqualizer() }, {},
      { label: 'XPM.SKIN', items: this.skinMenu() }], 'options');
  }
}
