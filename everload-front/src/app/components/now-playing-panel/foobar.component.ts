import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import { TranslateModule } from '@ngx-translate/core';
import { MusicMetadataDto, MusicService } from '../../services/music.service';
import { albumsOf, compareText, DesktopLibrary, fold } from './desktop-library';
import { DesktopPlayer, PlaceKind } from './desktop-player';
import { MenuEntry, PlayerMenuComponent } from './player-menu.component';
import { PlayerVisualComponent } from './player-visual.component';

interface Line { song?: MusicMetadataDto; index: number; group?: string; year?: string; }
interface Node { level: number; label: string; plain?: boolean; count: number; key: string; kind: PlaceKind; id?: string; opens: boolean; }
interface Tab { kind: PlaceKind; id?: string; label: string; plain?: boolean; }

/** foobar2000 with its usual layout: the album list, tabs of playlists and plain columns. */
@Component({
  selector: 'app-foobar', standalone: true, changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, ScrollingModule, TranslateModule, PlayerMenuComponent, PlayerVisualComponent],
  templateUrl: './foobar.component.html', styleUrls: ['./foobar.component.css'], host: { '(document:click)': 'menu = null' }
})
export class FoobarComponent extends DesktopPlayer {
  @ViewChild('list') list?: CdkVirtualScrollViewport;
  readonly menus = ['FILE', 'VIEW', 'PLAY_MENU', 'LIBRARY_SHORT', 'HELP'];
  lines: Line[] = [];
  nodes: Node[] = [];
  tabs: Tab[] = [];
  filter = '';
  protected override usual = null;
  private readonly unfolded = new Set(['all']);
  /** What was chosen in the album list has a tab of its own. */
  private viewed?: Tab;

  constructor(music: MusicService, library: DesktopLibrary, changes: ChangeDetectorRef) { super(music, library, changes); this.place = { kind: 'queue' }; }

  get format(): string { return [this.song?.format?.toUpperCase(), this.song?.bpm ? `${Math.round(this.song.bpm)} BPM` : '', this.music.mainPlayer.channelMode].filter(Boolean).join(' | '); }

  override fill(): void {
    super.fill();
    this.tabs = [{ kind: 'queue', label: 'XPM.QUEUE' }, { kind: 'songs', label: 'XPM.LIBRARY_SHORT' }, { kind: 'liked', label: 'XPM.LIKED' }, ...(this.viewed ? [this.viewed] : []),
      ...this.library.playlists.map(list => ({ kind: 'playlist' as const, id: String(list.id), label: list.name, plain: true }))];
    this.group(); this.grow();
  }
  /** Songs of one album in a row share a heading. */
  private group(): void {
    const lines: Line[] = []; let before = '';
    this.rows.forEach((song, index) => {
      const group = song.album ? [song.artist, song.album].filter(Boolean).join(' - ') : '';
      if (!this.sort && group !== before && (group || before)) lines.push({ index: -1, group: group || '—' });
      before = group; lines.push({ song, index });
    });
    this.lines = lines;
  }
  protected override songsHere(): MusicMetadataDto[] {
    const songs = super.songsHere();
    // Whole library by artist and album, as the original does, unless a column rules.
    return this.place.kind === 'songs' || this.place.kind === 'artist' ? [...songs].sort((a, b) => compareText(a.artist || '\uffff', b.artist || '\uffff') || compareText(a.album || '\uffff', b.album || '\uffff') || compareText(a.path, b.path)) : songs;
  }

  grow(): void {
    const word = fold(this.filter.trim()), artists = this.library.artists.filter(artist => !word || fold(artist.name).includes(word) || artist.songs.some(song => song.album && fold(song.album).includes(word)));
    const nodes: Node[] = [{ level: 0, label: 'XPM.ALL_MUSIC', count: this.library.songs.length, key: 'all', kind: 'songs', opens: true }];
    if (this.unfolded.has('all')) for (const artist of artists) {
      const key = 'a|' + artist.key;
      nodes.push({ level: 1, label: artist.name, plain: true, count: artist.songs.length, key, kind: 'artist', id: artist.key, opens: artist.songs.some(song => song.album) });
      if (this.unfolded.has(key)) nodes.push(...albumsOf(artist.songs).map(album => ({ level: 2, label: album.name, plain: true, count: album.songs.length, key: key + album.key, kind: 'album' as const, id: album.key, opens: false })));
    }
    this.nodes = nodes;
  }
  unfold(node: Node, event: Event): void { event.stopPropagation(); if (!this.unfolded.delete(node.key)) this.unfolded.add(node.key); this.grow(); }
  opened(node: Node): boolean { return this.unfolded.has(node.key); }
  view(node: Node): void { this.viewed = node.kind === 'songs' ? undefined : { kind: node.kind, id: node.id, label: node.label, plain: true }; this.go(node.kind, node.id); }
  override go(kind: PlaceKind, id?: string): void { super.go(kind, id); this.list?.scrollToIndex(0); }

  reveal = (index: number): void => {
    const view = this.list, at = this.lines.findIndex(line => line.index === index); if (!view || at < 0) return;
    const top = view.measureScrollOffset(), size = view.getViewportSize();
    if (at * 18 < top) view.scrollToOffset(Math.max(0, at - 1) * 18); else if ((at + 1) * 18 > top + size) view.scrollToOffset((at + 1) * 18 - size);
  };
  protected override songChanged(): void { const at = this.rows.findIndex(song => this.sounds(song)); if (at >= 0) setTimeout(() => this.reveal(at)); }
  random(): void { const { tracks } = this.music.queueSnapshot; if (tracks.length) this.music.playQueueIndex(Math.floor(Math.random() * tracks.length)); }
  setOrder(order: string): void {
    const { music } = this;
    if (music.shuffle !== (order === 'shuffle')) music.toggleShuffle();
    if (order !== 'shuffle') for (let i = 0; i < 3 && music.repeat !== order; i++) music.toggleRepeat();
  }

  bar(name: string, event: MouseEvent): void { this.openMenu(event, this.entries(name), name); }
  over(name: string, event: MouseEvent): void { if (this.menu?.name && this.menu.name !== name) this.bar(name, event); }
  private entries(name: string): MenuEntry[] {
    const { panel } = this;
    switch (name) {
      case 'FILE': return [{ label: 'XPM.OPEN', run: () => panel.openExplorerWindow() }, { label: 'XPM.NEW_LIST', run: () => { this.newList = ''; this.changes.markForCheck(); } }, {}, { label: 'XP_SETTINGS.TITLE', run: () => panel.openControlPanel() }, {}, { label: 'XPM.CLOSE', run: () => panel.closePlayerWindow() }];
      case 'VIEW': return [{ label: 'XPM.WHOLE_SCREEN', checked: panel.isFullscreen, run: () => panel.toggleFullscreen() }, { label: 'WINDOWS.EQUALIZER', run: () => panel.openEqualizer() }, { label: 'WINDOWS.MANAGER_TITLE', off: !panel.canManageNas, run: () => panel.openMusicManager() }, {}, { label: 'XPM.SKIN', items: this.skinMenu() }];
      case 'PLAY_MENU': return this.playMenu();
      case 'LIBRARY_SHORT': return [{ label: 'XPM.REFRESH', run: () => this.library.load(true) }, {}, { label: 'XPM.RECENT', run: () => { this.viewed = { kind: 'recent', label: 'XPM.RECENT' }; this.go('recent'); } }, { label: 'XPM.LIKED', run: () => this.go('liked') }];
      default: return [{ label: 'XPM.ABOUT', run: () => { this.about = true; this.changes.markForCheck(); } }];
    }
  }
}
