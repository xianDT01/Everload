import { fakeAsync, tick } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { ModernDownloadsComponent } from './modern-downloads.component';

const KEY = 'everload.downloads.destination';
const folder = (path: string, directory = true): any => ({ name: path.split('/').pop(), path, directory });

describe('ModernDownloadsComponent', () => {
  let music: any;
  let nas: any;
  let state: any;
  let page: ModernDownloadsComponent;

  beforeEach(() => {
    localStorage.removeItem(KEY);
    music = jasmine.createSpyObj('MusicService', ['searchYouTube', 'ytDlpQueue', 'ytDlpActiveJobs']);
    music.ytDlpActiveJobs.and.returnValue(of([]));
    nas = jasmine.createSpyObj('NasService', ['browse', 'mkdir']);
    nas.browse.and.returnValue(of([folder('b'), folder('a'), folder('song.mp3', false)]));
    nas.mkdir.and.returnValue(of({}));
    state = { pathId: null, paths: [{ id: 1, name: 'Read', writable: false }, { id: 2, name: 'Music', writable: true }, { id: 3, name: 'More', writable: true }] };
    page = new ModernDownloadsComponent(music, state, { hasNasAccess: () => true } as any, nas, { instant: (k: string) => k } as any);
  });
  afterEach(() => { page.ngOnDestroy(); localStorage.removeItem(KEY); });

  it('searches after a pause and drops the slow answer of an older search', fakeAsync(() => {
    const slow = new Subject<any>();
    music.searchYouTube.and.returnValues(slow,
      of({ items: [{ id: { videoId: 'v' }, snippet: { title: 'T', channelTitle: 'C', thumbnails: { medium: { url: 'u' } } } }, { videoId: 'w', title: 'W' }] }),
      throwError(() => new Error('down')));
    page.query = 'one'; page.onInput(); tick(500);
    page.query = 'two'; page.onInput(); tick(499);
    expect(music.searchYouTube).toHaveBeenCalledTimes(1);
    tick(1);
    slow.next({ items: [] });
    expect(page.results.map(r => r.videoId)).toEqual(['v', 'w']);
    expect(page.results[0]).toEqual({ videoId: 'v', title: 'T', channelTitle: 'C', thumbnail: 'u' });
    page.doSearch();
    expect(page.searching).toBeFalse();
    page.query = ' '; page.onInput(); page.doSearch();
    expect(page.results).toEqual([]);
    expect(music.searchYouTube).toHaveBeenCalledTimes(3);
  }));

  it('queues a song in the chosen folder and follows it until it ends', fakeAsync(() => {
    page.ngOnInit();
    page.subPath = '\\Rock\\..\\ New ';
    music.ytDlpQueue.and.returnValue(of({}));
    page.download({ videoId: 'v', title: 'T' } as any);
    expect(music.ytDlpQueue).toHaveBeenCalledWith('v', 'T', 2, 'Rock/New', 'mp3');
    expect(page.queuedIds.has('v')).toBeTrue();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ pathId: 2, subPath: 'Rock/New' });
    music.ytDlpActiveJobs.and.returnValue(of([{ videoId: 'v', status: 'DONE' }]));
    tick(4000);
    expect(page.queuedIds.has('v')).toBeFalse();
    music.ytDlpActiveJobs.and.returnValue(throwError(() => new Error('down')));
    tick(4000);
    expect(page.activeJobs.length).toBe(1);
    music.ytDlpQueue.and.returnValue(throwError(() => new Error('down')));
    page.download({ videoId: 'x', title: 'X' } as any);
    expect(page.queuedIds.has('x')).toBeFalse();
    page.ngOnDestroy();
  }));

  it('downloads nothing without a folder', () => {
    state.paths = [];
    page.ngOnInit();
    page.download({ videoId: 'v' } as any);
    page.onManualDestinationChange();
    page.openDestinationPicker();
    page.createPickerFolder();
    page.confirmDestination();
    expect(music.ytDlpQueue).not.toHaveBeenCalled();
    expect(nas.browse).not.toHaveBeenCalled();
    expect(page.destinationLabel).toBe('MUSIC.DOWNLOADS_SELECT_FOLDER');
    expect(page.pickerDestinationLabel).toBe('MUSIC.DOWNLOADS_NOT_SELECTED');
    expect(page.pickerBreadcrumbs).toEqual([]);
  });

  it('remembers the last folder only while it can still be written to', () => {
    localStorage.setItem(KEY, JSON.stringify({ pathId: 3, subPath: 'A/B' }));
    page.ngOnInit();
    expect(page.destinationLabel).toBe('More/A/B');
    page.subPath = '';
    page.onManualDestinationChange();
    expect(page.destinationLabel).toBe('More');
    localStorage.setItem(KEY, JSON.stringify({ pathId: 1 }));
    page.ngOnInit();
    expect(page.selectedPathId).toBe(2);
    localStorage.setItem(KEY, '{');
    page.ngOnInit();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('walks the folders of the picker', () => {
    page.ngOnInit();
    page.openDestinationPicker();
    expect(page.pickerFiles.map(f => f.name)).toEqual(['a', 'b']);
    page.selectPickerRoot(2);
    expect(nas.browse).toHaveBeenCalledTimes(1);
    page.openPickerFolder(folder('x.mp3', false));
    page.openPickerFolder(folder('a/b'));
    expect(page.pickerBreadcrumbs).toEqual([{ label: 'Music', subPath: '' }, { label: 'a', subPath: 'a' }, { label: 'b', subPath: 'a/b' }]);
    expect(page.pickerDestinationLabel).toBe('Music/a/b');
    page.goPickerUp();
    expect(page.pickerSubPath).toBe('a');
    page.goPickerBreadcrumb('');
    page.goPickerUp();
    expect(page.pickerDestinationLabel).toBe('Music');
    page.selectPickerRoot(3);
    page.confirmDestination();
    expect(page.selectedPathId).toBe(3);
    expect(page.pickerOpen).toBeFalse();
    page.openDestinationPicker();
    page.closeDestinationPicker();
    expect(page.pickerOpen).toBeFalse();
  });

  it('creates folders and explains what failed', () => {
    page.ngOnInit();
    page.openDestinationPicker();
    page.pickerNewFolder = ' New ';
    page.createPickerFolder();
    expect(nas.mkdir).toHaveBeenCalledWith(2, 'New', '');
    expect(page.pickerNewFolder).toBe('');
    page.pickerNewFolder = 'New';
    nas.mkdir.and.returnValue(throwError(() => ({ error: { error: 'Exists' } })));
    page.createPickerFolder();
    expect(page.pickerError).toBe('Exists');
    nas.browse.and.returnValue(throwError(() => ({})));
    page.goPickerBreadcrumb('');
    expect(page.pickerError).toBe('MUSIC.DOWNLOADS_READ_FOLDER_ERROR');
    expect(page.pickerFiles).toEqual([]);
  });
});
