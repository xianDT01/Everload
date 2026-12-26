import { fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { ModernArtistsComponent } from './modern-artists.component';

const song = (path: string, artist: string, extra: object = {}): any =>
  ({ path, name: path, title: path, artist, album: '', source: 'nas', ...extra });

describe('ModernArtistsComponent page', () => {
  let music: any;
  let state: any;
  let tracks: any[];
  let profiles: any[];
  let allowed: boolean;
  let page: ModernArtistsComponent;
  const names = () => page.artists.map(a => a.artist);
  const find = (name: string) => page.artists.find(a => a.artist === name)!;

  beforeEach(() => {
    localStorage.removeItem('mpl_artist_view');
    localStorage.removeItem('mpl_artist_photo_source');
    tracks = []; profiles = []; allowed = true;
    music = {
      BASE: 'http://backend', getArtistProfiles: () => of(profiles), getArtistTracks: jasmine.createSpy().and.returnValue(of([])),
      loadSavedArtistImages: jasmine.createSpy().and.callFake((list: any[]) => of(list)),
      resolveArtistImages: jasmine.createSpy(), clearArtistImageCacheFailed: jasmine.createSpy(), setQueue: jasmine.createSpy(),
      getCoverUrlWithCache: (id: number, path: string) => `${id}/${path}`,
      createArtistProfile: jasmine.createSpy().and.callFake((name: string) => of({ id: 50, name })),
      updateArtistProfile: jasmine.createSpy().and.callFake((id: number, name: string) => of({ id, name })),
      uploadArtistImage: jasmine.createSpy().and.returnValue(of({})), removeArtistImage: jasmine.createSpy().and.returnValue(of({})),
      deleteArtistProfile: jasmine.createSpy().and.returnValue(of({})), fillYoutubeMetadataBulk: jasmine.createSpy(),
      getArtistImage: jasmine.createSpy(), uploadArtistImageFromUrl: jasmine.createSpy().and.returnValue(of({}))
    };
    state = { pathId$: new BehaviorSubject<number | null>(1), selectedArtistName$: new BehaviorSubject(''),
      getOverview: jasmine.createSpy().and.callFake(() => of({ tracks, indexing: false })) };
    page = new ModernArtistsComponent(music, state, { canManageNas: () => allowed } as any);
  });

  afterEach(() => {
    page.ngOnDestroy();
    localStorage.removeItem('mpl_artist_view');
    localStorage.removeItem('mpl_artist_photo_source');
  });

  it('splits collaborations, joins spellings and reads the artist from the file name', () => {
    tracks = [
      song('a', 'Uno feat. Dos', { album: 'X' }), song('b', 'UNO', { album: 'Y' }), song('b', 'Uno'),
      song('01. Tres - Cosa.mp3', ''), song('Cuatro_(official) - Otra.mp3', 'Unknown'), song('nothing', ''),
      song('Solo', 'Solo'), song('v', 'Pop VEVO')
    ];
    page.ngOnInit();
    expect(names()).toEqual(['Cuatro', 'Desconocido', 'Dos', 'Tres', 'Uno']);
    expect(find('Uno').tracks.length).toBe(2);
    expect(find('Uno').albumCount).toBe(2);
    expect(page.loading).toBeFalse();
  });

  it('keeps together the groups that have a profile, however they are written', () => {
    tracks = [
      song('a', 'Zion & Lennox'), song('b', 'Juan ft. Zion y Lennox, Wisin'), song('c', 'AC/DC'),
      song('d', 'Fito y los Fitipaldis'), song('e', 'Ana & Lennox')
    ];
    profiles = [{ id: 1, name: 'Zion & Lennox' }, { id: 2, name: 'AC/DC', aliases: 'ACDC' },
      { id: 3, name: 'Fito & Fitipaldis', aliases: 'Fito y los Fitipaldis' }];
    page.ngOnInit();
    expect(names()).toEqual(['AC/DC', 'Ana', 'Fito & Fitipaldis', 'Juan', 'Lennox', 'Wisin', 'Zion & Lennox']);
    expect(find('Zion & Lennox').tracks.length).toBe(2);
  });

  it('does not take genres, track numbers or placeholders for artists', () => {
    tracks = [song('a', 'NOARTIST'), song('cumbia - Track 07', 'cumbia'), song('c', '03 Pista 3'), song('Uno - Tema', 'Varios'), song('e', 'Dos vs. Tres')];
    page.ngOnInit();
    expect(names()).toEqual(['Desconocido', 'Dos', 'Tres', 'Uno']);
    expect(find('Desconocido').tracks.length).toBe(3);
  });

  it('uses manual profiles and looks for the songs of the ones without a match', () => {
    tracks = [song('a', 'Alias y Otro')];
    profiles = [{ id: 1, name: 'Uno', aliases: 'Alias', imageUrl: '/uno.jpg' }, { id: 2, name: 'Vacío' },
      { id: 3, name: 'Foto', aliases: 'F1,\nF2', imageUrl: 'https://img/f.jpg' }];
    music.getArtistTracks.and.callFake((_id: number, name: string) =>
      name === 'Foto' ? of([song('f', 'F1', { album: 'Z' }), song('f', 'F2')]) : throwError(() => new Error('down')));
    page.ngOnInit();
    expect(names()).toEqual(['Foto', 'Otro', 'Uno']);
    expect(music.getArtistTracks).toHaveBeenCalledWith(1, 'Foto', ['F1', 'F2'], 1000);
    expect(find('Foto').tracks.length).toBe(1);
    expect(page.cover(find('Uno'))).toBe('http://backend/uno.jpg');
    expect(page.cover(find('Foto'))).toBe('https://img/f.jpg');
  });

  it('does not paint the previous library when its artists answer late', () => {
    const slow = new Subject<any[]>();
    profiles = [{ id: 3, name: 'Foto', imageUrl: '/f.jpg' }];
    music.getArtistTracks.and.returnValues(slow, of([song('new', 'Foto')]));
    page.ngOnInit();
    state.pathId$.next(2);
    slow.next([song('old', 'Foto')]);
    slow.complete();
    expect(find('Foto').pathId).toBe(2);
    expect(find('Foto').tracks.map(t => t.path)).toEqual(['new']);
  });

  it('opens the artist asked for from another page, also by alias', () => {
    tracks = [song('b', 'Uno', { album: 'B' }), song('a', 'Uno', { album: 'A' }), song('c', 'Uno')];
    profiles = [{ id: 1, name: 'Uno', aliases: 'El Primero' }];
    page.ngOnInit();
    state.selectedArtistName$.next('el primero');
    expect(page.selectedArtist?.artist).toBe('Uno');
    expect(page.selectedArtistTracks.map(t => t.path)).toEqual(['c', 'a', 'b']);
    expect(page.artistAlbums.map(a => a.album)).toEqual(['A', 'B', 'Sin álbum']);
    page.playSelectedArtist(1);
    expect(music.setQueue).toHaveBeenCalledWith(1, page.selectedArtistTracks, 1);
    page.closeArtistSongs();
    page.playSelectedArtist();
    page.play({ tracks: [] } as any);
    page.play(find('Uno'));
    expect(music.setQueue).toHaveBeenCalledTimes(2);
    page.setArtistViewOrder('albums');
    expect(localStorage.getItem('mpl_artist_view')).toBe('albums');
  });

  it('chooses the photo by the setting', () => {
    const group: any = { pathId: 1, cover: song('a', 'Uno'), autoImageUrl: 'auto' };
    expect(page.cover(group)).toBe('auto');
    localStorage.setItem('mpl_artist_photo_source', 'album_cover');
    expect(page.cover(group)).toBe('1/a');
    expect(page.cover({ ...group, cover: null })).toBe('auto');
  });

  it('asks for the saved photo of every artist and only looks up the unknown ones', () => {
    tracks = Array.from({ length: 300 }, (_, i) => song(`s${i}`, `Artista ${i}`));
    page.ngOnInit();
    expect(music.loadSavedArtistImages.calls.mostRecent().args[0].length).toBe(300);
    expect(music.resolveArtistImages.calls.mostRecent().args[0].length).toBe(250);
    music.loadSavedArtistImages.and.callFake((list: any[]) => of(list.slice(0, 2)));
    page.ngOnInit();
    expect(music.resolveArtistImages.calls.mostRecent().args[0].length).toBe(2);
    music.loadSavedArtistImages.and.returnValue(throwError(() => new Error('down')));
    page.ngOnInit();
    expect(music.resolveArtistImages.calls.mostRecent().args[0].length).toBe(250);
  });

  it('writes the initials of the artists without photo', () => {
    expect(['Orquesta Cinema', 'Ñengo Flow', "D'Moda", 'aché', '¡!'].map(n => page.initials(n))).toEqual(['OC', 'ÑF', 'DM', 'A', '♪']);
  });

  it('retries the photos that are missing', fakeAsync(() => {
    tracks = [song('a', 'Uno'), song('b', 'Dos')];
    page.ngOnInit();
    find('Uno').autoImageUrl = 'x';
    tick(12000);
    expect(music.clearArtistImageCacheFailed).toHaveBeenCalled();
    expect(music.resolveArtistImages.calls.mostRecent().args[0].map((a: any) => a.artist)).toEqual(['Dos']);
    page.ngOnDestroy();
  }));

  it('keeps what is on screen when the library cannot be read', () => {
    state.getOverview.and.returnValue(throwError(() => new Error('down')));
    page.ngOnInit();
    expect(page.loading).toBeFalse();
  });

  it('creates and edits artists, with or without a photo', () => {
    page.ngOnInit();
    page.openCreate();
    page.saveArtist();
    expect(music.createArtistProfile).not.toHaveBeenCalled();
    page.editName = 'Nuevo';
    page.saveArtist();
    expect(music.createArtistProfile).toHaveBeenCalledWith('Nuevo', '', '');
    expect(page.editorOpen).toBeFalse();

    page.openEdit({ artist: 'Uno', profile: { id: 7, name: 'Uno', aliases: 'x', description: 'd' } } as any);
    const photo = new File(['x'], 'a.png');
    page.onImageSelected({ target: { files: [photo] } } as any);
    page.saveArtist();
    expect(music.updateArtistProfile).toHaveBeenCalledWith(7, 'Uno', 'x', 'd');
    expect(music.uploadArtistImage).toHaveBeenCalledWith(7, photo);
    expect(page.saving).toBeFalse();
  });

  it('explains why an artist could not be saved and keeps the form', () => {
    page.ngOnInit();
    page.openCreate();
    page.editName = 'Nuevo';
    music.createArtistProfile.and.returnValue(throwError(() => ({ error: { error: 'Ya existe' } })));
    page.saveArtist();
    expect(page.error).toBe('Ya existe');
    music.createArtistProfile.and.returnValue(throwError(() => ({})));
    page.saveArtist();
    expect(page.error).toContain('guardar');
    music.createArtistProfile.and.returnValue(of({ id: 1 }));
    music.uploadArtistImage.and.returnValue(throwError(() => ({})));
    page.selectedImage = new File(['x'], 'a.png');
    page.saveArtist();
    expect(page.error).toContain('imagen');
    expect(page.editorOpen).toBeTrue();
    expect(page.saving).toBeFalse();
  });

  it('removes the photo or the artist only when confirmed', () => {
    page.ngOnInit();
    const ask = spyOn(window, 'confirm').and.returnValue(false);
    page.removeImage();
    expect(music.removeArtistImage).not.toHaveBeenCalled();
    page.openEdit({ artist: 'Uno', profile: { id: 7, name: 'Uno' } } as any);
    page.removeImage();
    expect(music.removeArtistImage).toHaveBeenCalledWith(7);
    page.deleteArtist();
    expect(music.deleteArtistProfile).not.toHaveBeenCalled();
    ask.and.returnValue(true);
    page.deleteArtist();
    expect(music.deleteArtistProfile).toHaveBeenCalledWith(7);
    expect(page.editorOpen).toBeFalse();
  });

  it('fills in missing details and tells the result', () => {
    page.ngOnInit();
    const ask = spyOn(window, 'confirm').and.returnValue(false);
    page.fillMissingMetadata();
    expect(music.fillYoutubeMetadataBulk).not.toHaveBeenCalled();
    ask.and.returnValue(true);
    music.fillYoutubeMetadataBulk.and.returnValue(of({ updated: 2, processed: 5 }));
    page.fillMissingMetadata();
    expect(page.bulkStatus).toContain('Actualizadas 2 de 5');
    music.fillYoutubeMetadataBulk.and.returnValue(throwError(() => ({ error: { error: 'Sin red' } })));
    page.fillMissingMetadata();
    expect(page.bulkStatus).toBe('Sin red');
    expect(page.bulkLoading).toBeFalse();
  });

  it('saves only photos from the expected site and counts them', () => {
    tracks = [song('a', 'Uno'), song('b', 'Dos'), song('c', 'Tres'), song('d', 'Cuatro')];
    page.ngOnInit();
    spyOn(window, 'confirm').and.returnValue(true);
    find('Uno').autoImageUrl = 'https://e-cdns.dzcdn.net/uno.jpg';
    find('Uno').profile = { id: 9, name: 'Uno' } as any;
    music.getArtistImage.and.callFake((name: string) => name === 'Dos' ? of({ found: true, imageUrl: 'https://cdn.dzcdn.net/dos.jpg' })
      : name === 'Tres' ? of({ found: true, imageUrl: 'https://other.example/x.jpg' }) : throwError(() => new Error('down')));
    page.downloadArtistPhotos();
    expect(music.uploadArtistImageFromUrl.calls.allArgs()).toEqual(jasmine.arrayWithExactContents([
      [9, 'https://e-cdns.dzcdn.net/uno.jpg'], [50, 'https://cdn.dzcdn.net/dos.jpg']]));
    expect(page.bulkStatus).toContain('2/4');
    page.artists = [];
    page.downloadArtistPhotos();
    expect(page.bulkStatus).toContain('ya tienen foto');
  });

  it('gives no editing options to who cannot manage the library', () => {
    page.ngOnInit();
    allowed = false;
    page.openCreate();
    page.openEdit({ artist: 'Uno' } as any);
    page.removeImage(); page.deleteArtist(); page.fillMissingMetadata(); page.downloadArtistPhotos();
    expect(page.editorOpen).toBeFalse();
    expect(page.bulkLoading).toBeFalse();
  });
});
