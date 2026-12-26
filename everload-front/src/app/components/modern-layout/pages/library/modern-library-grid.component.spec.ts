import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { MusicService } from '../../../../services/music.service';
import { ModernTrackMenuService } from '../../modern-track-menu.service';
import { ModernLibraryGridComponent } from './modern-library-grid.component';
import { readLibraryView, saveLibraryView } from './modern-library-view';

describe('Library as covers', () => {
  const settle = () => new Promise(resolve => setTimeout(resolve, 120));
  it('fills the width, renders only what is seen and plays the right song', async () => {
    TestBed.configureTestingModule({imports: [ModernLibraryGridComponent, TranslateModule.forRoot()], providers: [{provide: ModernTrackMenuService, useValue: {open: () => false}}, {provide: MusicService, useValue: {
      getCoverUrlWithCache: () => 'data:,', mainPlayer: {state: {currentTrack: {path: '7.mp3'}}}}}]});
    const fixture = TestBed.createComponent(ModernLibraryGridComponent), host = fixture.nativeElement as HTMLElement, grid = fixture.componentInstance;
    Object.assign(host.style, {position: 'fixed', left: '0', top: '0', width: '814px', height: '600px'});
    document.body.appendChild(host);
    try {
      fixture.componentRef.setInput('tracks', Array.from({length: 5000}, (_, i) => ({path: `${i}.mp3`, title: `Song ${i}`})));
      fixture.componentRef.setInput('cover', 180);
      fixture.detectChanges(); await settle(); fixture.detectChanges();
      expect(grid.columns).toBe(4); expect(grid.rows.length).toBe(1250);
      const cards = host.querySelectorAll('article');
      expect(cards.length).toBeGreaterThan(8); expect(cards.length).toBeLessThan(60);
      expect(host.querySelector('.playing strong')!.textContent).toBe('Song 7');
      let played = -1; grid.playAt.subscribe(index => played = index);
      (cards[6].querySelector('.play') as HTMLElement).click(); expect(played).toBe(6);

      grid.viewport.scrollToIndex(100); await settle();
      fixture.componentRef.setInput('cover', 120); fixture.detectChanges(); await settle(); fixture.detectChanges();
      expect(grid.columns).toBe(6);
      const first = Math.round(grid.viewport.measureScrollOffset() / grid.rowHeight) * 6;
      expect(Math.abs(first - 400)).toBeLessThan(7);
    } finally { fixture.destroy(); host.remove(); }
  });
  it('remembers the view and ignores damaged settings', () => {
    const before = localStorage.getItem('modern_library_view');
    try {
      saveLibraryView({mode: 'grid', cover: 200}); expect(readLibraryView()).toEqual({mode: 'grid', cover: 200});
      localStorage.setItem('modern_library_view', '{"mode":"x","cover":9999}'); expect(readLibraryView()).toEqual({mode: 'list', cover: 260});
      localStorage.setItem('modern_library_view', '{'); expect(readLibraryView().mode).toBe('list');
    } finally { if (before === null) localStorage.removeItem('modern_library_view'); else localStorage.setItem('modern_library_view', before); }
  });
});
