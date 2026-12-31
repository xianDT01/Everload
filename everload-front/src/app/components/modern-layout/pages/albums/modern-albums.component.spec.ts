import { of } from 'rxjs';
import { ModernAlbumsComponent } from './modern-albums.component';

describe('Modern albums page', () => {
  const song = (album: string, title: string, artist = 'A') =>
    ({ path: `${album}/${title}.mp3`, name: title, title, artist, album }) as any;

  function open(...tracks: any[]) {
    const music: any = { getPlaylists: () => of([]) };
    const state: any = { pathId$: of(1), getOverview: () => of({ tracks }) };
    const component = new ModernAlbumsComponent(music, state, {} as any, {} as any, {} as any, {} as any, {} as any);
    component.ngOnInit();
    return component;
  }
  const names = (component: ModernAlbumsComponent) => component.visibleAlbums.map(g => g.album);

  it('leaves out loose songs until they are asked for', () => {
    const component = open(song('Disc', '1'), song('Disc', '2'), song('Disc', '3'), song('Single', 'x'));
    expect(names(component)).toEqual(['Disc']);
    expect(component.incompleteCount).toBe(1);
    component.showIncomplete = true;
    expect(names(component)).toEqual(['Disc', 'Single']);
  });

  it('counts the copies of a song once', () => {
    const component = open(song('Disc', '1'), song('Disc', '2'), song('Disc', '3'),
      song('Copies', 'x'), song('Copies', 'X '), song('Copies', 'x'));
    expect(names(component)).toEqual(['Disc']);
  });

  it('shows the loose songs when there is nothing else', () => {
    const component = open(song('Single', 'x'));
    expect(names(component)).toEqual(['Single']);
    expect(component.incompleteCount).toBe(0);
  });

  it('tells a compilation from an album with guests', () => {
    const component = open(song('Hits', '1', 'A'), song('Hits', '2', 'B'), song('Hits', '3', 'C'),
      song('Solo', '1', 'A'), song('Solo', '2', 'A, B'), song('Solo', '3', 'A feat. C'));
    expect(component.albums.map(g => !!g.variousArtists)).toEqual([true, false]);
  });
});
