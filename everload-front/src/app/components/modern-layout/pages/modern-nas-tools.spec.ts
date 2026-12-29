import { of, Subject, throwError } from 'rxjs';
import { ModernLibraryComponent } from './library/modern-library.component';
import { ModernAlbumsComponent } from './albums/modern-albums.component';

const translate: any = { instant: (key: string) => key };

describe('Modern library song identification', () => {
  function setup(canManageNas: boolean, response: any) {
    const music: any = { fingerprintTrack: jasmine.createSpy().and.returnValue(response),
      coverOverrideMap: new Map([['a.mp3', 'old']]), invalidateTrackCover: jasmine.createSpy() };
    const state: any = { invalidateOverview: jasmine.createSpy() };
    const notify: any = { showToast: jasmine.createSpy() };
    const component = new ModernLibraryComponent(music, state, {} as any, { canManageNas: () => canManageNas } as any, notify, translate, {} as any);
    component.pathId = 1;
    return { component, music, state, notify, track: { path: 'a.mp3', name: 'a', nasPathId: 7 } as any };
  }
  const click = () => new Event('click');

  it('applies the identified tags and refreshes the cover', () => {
    const { component, music, state, notify, track } = setup(true,
      of({ found: true, title: 'T', artist: 'A', album: '', coverEmbedded: true, tagsUpdated: true }));
    component.identify(track, click());
    expect(music.fingerprintTrack).toHaveBeenCalledOnceWith(7, 'a.mp3');
    expect(track.title).toBe('T');
    expect(track.hasCover).toBeTrue();
    expect(music.coverOverrideMap.size).toBe(0);
    expect(music.invalidateTrackCover).toHaveBeenCalledOnceWith(7, 'a.mp3');
    expect(state.invalidateOverview).toHaveBeenCalledOnceWith(7);
    expect(notify.showToast.calls.mostRecent().args[0]).toBe('success');
    expect(component.identifyingPaths.size).toBe(0);
  });

  it('leaves the track untouched when it is unknown or the request fails', () => {
    for (const [response, type] of [[of({ found: false, error: 'no' }), 'warning'], [throwError(() => ({})), 'error']] as const) {
      const { component, notify, track } = setup(true, response);
      component.identify(track, click());
      expect(track.title).toBeUndefined();
      expect(notify.showToast.calls.mostRecent().args[0]).toBe(type);
      expect(component.identifyingPaths.size).toBe(0);
    }
  });

  it('requires NAS permissions and ignores repeated clicks', () => {
    const denied = setup(false, of({ found: true }));
    denied.component.identify(denied.track, click());
    expect(denied.music.fingerprintTrack).not.toHaveBeenCalled();
    const pending = setup(true, new Subject());
    pending.component.identify(pending.track, click());
    pending.component.identify(pending.track, click());
    expect(pending.music.fingerprintTrack).toHaveBeenCalledTimes(1);
  });
});

describe('Modern album folder cover', () => {
  const album = (...paths: string[]): any => ({ album: 'X', pathId: 1, tracks: paths.map(path => ({ path, nasPathId: 7 })) });
  function setup(canManageNas = true) {
    const nas: any = { uploadFolderCover: jasmine.createSpy().and.returnValue(of({})) };
    const music: any = { invalidateTrackCover: jasmine.createSpy() };
    const notify: any = { showToast: jasmine.createSpy() };
    return { nas, music, notify, component: new ModernAlbumsComponent(music, {} as any, nas,
      { canManageNas: () => canManageNas } as any, notify, translate, {} as any) };
  }
  const pick = (type: string): any => ({ target: { files: [new File(['x'], 'c', { type })], value: 'c' } });

  it('is offered only for albums kept in one folder of their own', () => {
    const { component } = setup();
    expect(component.albumFolder(album('A/X/1.mp3', 'A/X/2.mp3'))).toBe('A/X');
    expect(component.albumFolder(album('A\\X\\1.mp3'))).toBe('A/X');
    expect(component.albumFolder(album('A/X/1.mp3', 'B/2.mp3'))).toBeNull();
    expect(component.albumFolder(album('1.mp3', '2.mp3'))).toBeNull();
    expect(setup(false).component.canChangeCover(album('A/X/1.mp3'))).toBeFalse();
  });

  it('uploads to the album folder and refreshes every track cover', () => {
    const { component, nas, music } = setup();
    component.changeFolderCover(album('A/X/1.mp3', 'A/X/2.mp3'), pick('image/png'));
    expect(nas.uploadFolderCover).toHaveBeenCalledOnceWith(7, 'A/X', jasmine.any(File));
    expect(music.invalidateTrackCover).toHaveBeenCalledTimes(2);
    expect(component.coverUploading).toBeFalse();
  });

  it('rejects unsupported files and users without NAS permissions', () => {
    const valid = setup();
    valid.component.changeFolderCover(album('A/1.mp3'), pick('image/gif'));
    expect(valid.nas.uploadFolderCover).not.toHaveBeenCalled();
    const denied = setup(false);
    denied.component.changeFolderCover(album('A/1.mp3'), pick('image/png'));
    expect(denied.nas.uploadFolderCover).not.toHaveBeenCalled();
  });
});
