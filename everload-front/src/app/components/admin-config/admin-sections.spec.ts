import { HttpClient, HttpEventType, HttpResponse } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { AdminConfigComponent } from './admin-config.component';

describe('Admin sections', () => {
  const HOST = 'http://test-backend';
  let page: AdminConfigComponent;
  let http: HttpTestingController;
  let nas: any;
  let auth: any;
  let android: any;
  let confirmed: jasmine.Spy;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    http = TestBed.inject(HttpTestingController);
    const translate = { setDefaultLang: () => {}, use: () => {}, currentLang: 'es',
      instant: (key: string, params?: object) => params ? `${key} ${Object.values(params).join(' ')}` : key };
    nas = { getPaths: jasmine.createSpy().and.returnValue(of([{ id: 1, name: 'Music' }])),
      createPath: jasmine.createSpy().and.returnValue(of({})), deletePath: jasmine.createSpy().and.returnValue(of({})) };
    auth = { getCurrentUser: () => ({ username: 'ana' }), updateStoredUser: jasmine.createSpy() };
    android = { getRelease: jasmine.createSpy().and.returnValue(of({ versionName: '2.0', versionCode: '20' })),
      uploadRelease: jasmine.createSpy(), deleteRelease: jasmine.createSpy().and.returnValue(of({})) };
    confirmed = spyOn(window, 'confirm').and.returnValue(true);
    page = new (AdminConfigComponent as any)(TestBed.inject(HttpClient), translate, nas, { backendUrl: HOST }, auth, android);
  });

  afterEach(() => { http.verify(); localStorage.clear(); });

  const ask = (path: string, method = 'GET') =>
    http.expectOne(request => request.method === method && request.urlWithParams === `${HOST}/api/admin/${path}`);
  const ok = (path: string, body: any = {}, method = 'GET') => ask(path, method).flush(body);
  const fail = (path: string, method = 'GET', body: any = null) => ask(path, method).flush(body, { status: 500, statusText: 'Error' });

  it('refreshes only the open tab and stops when leaving', fakeAsync(() => {
    page.ngOnInit();
    ok('dashboard'); ok('config', { clientId: 'c' });
    expect(page.config.clientId).toBe('c');
    tick(10_000);
    page.activeTab = 'logs'; tick(10_000);
    ok('logs?lines=100&filter=', ['line']);
    page.activeTab = 'history'; tick(10_000);
    ok('dashboard'); ok('historial', []);
    page.ngOnDestroy();
    tick(60_000);
    expect(page.logs).toEqual(['line']);
  }));

  it('remembers the chosen theme', () => {
    page.toggleThemePicker();
    page.applyTheme('ocean');
    expect([page.showThemePicker, page.currentTheme, localStorage.getItem('admin_theme')]).toEqual([true, 'ocean', 'ocean']);
  });

  it('saves the settings and tells how it went', () => {
    page.guardarCambios(); ok('config', {}, 'POST');
    expect([page.mensaje, page.cargando]).toEqual(['ADMIN.FORM_SAVE_SUCCESS', false]);
    page.guardarCambios(); fail('config', 'POST');
    expect([page.mensaje, page.cargando]).toEqual(['ADMIN.FORM_SAVE_ERROR', false]);
    page.actualizarYtDlp(); ok('update-yt-dlp', 'done', 'POST');
    expect(page.mensaje).toContain('done');
    page.actualizarYtDlp(); fail('update-yt-dlp', 'POST', 'no space');
    expect(page.mensaje).toBe('❌ no space');
  });

  it('offers each sign-in image once', () => {
    page.config.authHeroImages = 'a.jpg\nb.jpg';
    page.loadAuthHeroImages(); ok('config/avatar-images', { images: ['b.jpg', 'c.jpg'] });
    expect(page.availableAuthHeroImages).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
    page.selectAuthHeroSlot(9);
    expect(page.selectedAuthHeroSlot).toBe(5);
    page.selectAuthHeroSlot(1);
    expect(page.isAuthHeroImageSelected('b.jpg')).toBeTrue();
    page.loadAuthHeroImages(); fail('config/avatar-images');
    expect(page.availableAuthHeroImages).toEqual(['a.jpg', 'b.jpg']);
    expect(page.authHeroPreviewImages().length).toBe(6);
  });

  describe('Android app', () => {
    const choose = (name: string) => {
      const input = { files: [new File(['x'], name)], value: name };
      page.onAndroidApkSelected({ target: input } as any);
      return input;
    };

    it('accepts only APK files', () => {
      page.uploadAndroidApk();
      expect(page.androidMsg).toContain('APP_SELECT_FILE');
      expect(choose('photo.png').value).toBe('');
      expect(page.androidApkFile).toBeNull();
      choose('app.APK');
      expect(page.androidApkFile).not.toBeNull();
      page.onAndroidApkSelected({ target: { files: [] } } as any);
      expect(page.androidMsg).toBe('');
    });

    it('uploads a version showing the progress', () => {
      page.loadAndroidRelease();
      expect(page.androidVersionName).toBe('2.0');
      choose('app.apk');
      android.uploadRelease.and.returnValue(of({ type: HttpEventType.UploadProgress, loaded: 1, total: 2 }));
      page.uploadAndroidApk();
      expect(page.androidUploadProgress).toBe(50);
      expect(android.uploadRelease.calls.mostRecent().args[0].get('versionCode')).toBe('20');
      android.uploadRelease.and.returnValue(of(new HttpResponse({ body: { versionName: '3' } })));
      page.uploadAndroidApk();
      expect([page.androidUploading, page.androidRelease?.versionName, page.androidApkFile]).toEqual([false, '3', null]);
      choose('app.apk');
      android.uploadRelease.and.returnValue(throwError(() => ({ error: { error: 'Firma' } })));
      page.uploadAndroidApk();
      expect(page.androidMsg).toBe('❌ Firma');
    });

    it('deletes the version only after confirming', () => {
      confirmed.and.returnValue(false);
      page.deleteAndroidRelease();
      expect(android.deleteRelease).not.toHaveBeenCalled();
      confirmed.and.returnValue(true);
      page.deleteAndroidRelease();
      expect(android.getRelease).toHaveBeenCalled();
      android.deleteRelease.and.returnValue(throwError(() => 0));
      page.deleteAndroidRelease();
      expect(page.androidMsg).toContain('APP_DELETE_ERROR');
      android.getRelease.and.returnValue(throwError(() => 0));
      page.loadAndroidRelease();
      expect(page.androidMsg).toContain('APP_LOAD_ERROR');
    });
  });

  it('shows logs and history, and empties them', fakeAsync(() => {
    page.logContainer = { nativeElement: { scrollTop: 0, scrollHeight: 90 } } as any;
    page.filtroLog = 'ERROR';
    page.cargarLogs(); ok('logs?lines=100&filter=ERROR', null);
    tick(50);
    expect([page.logs, page.logContainer.nativeElement.scrollTop]).toEqual([[], 90]);
    page.cargarLogs(); fail('logs?lines=100&filter=ERROR');
    expect(page.logs[0]).toContain('LOG_LOAD_ERROR');
    page.limpiarLog(); ok('logs/clear', 'clean', 'POST'); ok('logs?lines=100&filter=ERROR', []); tick(50);
    page.limpiarLog(); fail('logs/clear', 'POST');
    expect(page.mensajeLogLimpio).toBe('ADMIN.LOG_CLEAR_ERROR');
    const entry = { title: 'T', type: 'music', platform: 'YouTube', createdAt: 'now' };
    page.cargarHistorial(); ok('historial', [entry]);
    expect(page.historial).toEqual([{ titulo: 'T', tipo: 'music', plataforma: 'YouTube', usuario: '', fecha: 'now' }]);
    expect(page.trackByHistorial(0, page.historial[0])).toBe('T-now');
    page.cargarHistorial(); fail('historial');
    expect(page.historial[0].titulo).toContain('Error');
    page.limpiarTemporales(); ok('limpiarTemp', 'done'); ok('historial', []);
    page.limpiarTemporales(); fail('limpiarTemp');
    expect(page.mensajeLimpieza).toBe('ADMIN.TEMP_CLEAN_ERROR');
    page.vaciarHistorial(); ok('historial/vaciar', 'empty', 'DELETE'); ok('historial', []);
    page.vaciarHistorial(); fail('historial/vaciar', 'DELETE');
    expect(page.mensajeVaciarHistorial).toBe('ADMIN.HISTORY_CLEAR_ERROR');
  }));

  it('checks each platform on its own', () => {
    page.comprobarApis();
    ok('test-api/youtube', { status: 'ok', platform: 'YouTube' });
    ok('test-api/spotify', { status: 'error' });
    ok('test-api/tiktok', null);
    fail('test-api/facebook'); fail('test-api/instagram');
    expect(page.apiEstados).toEqual({ youtube: 'API_OK YouTube', spotify: 'API_ERROR spotify', tiktok: 'API_ERROR tiktok',
      facebook: 'API_ERROR facebook', instagram: 'API_ERROR instagram' });
  });

  it('keeps the open section in the address and comes back to it', () => {
    const before = location.pathname + location.search;
    try {
      page.openTab('nas'); expect(nas.getPaths).toHaveBeenCalled(); expect(location.search).toBe('?tab=nas'); expect(page.sectionTitle).toBe('ADMIN.TAB_NAS');
      page.activeTab = 'overview'; page.ngOnInit(); ok('dashboard'); ok('config'); expect(page.activeTab as string).toBe('nas'); page.ngOnDestroy();
      page.openTab('overview'); expect(location.search).toBe('');
      history.replaceState(null, '', '?tab=toString'); page.ngOnInit(); ok('dashboard'); ok('config'); expect(page.activeTab as string).toBe('overview'); page.ngOnDestroy();
    } finally { history.replaceState(null, '', before); }
  });
  it('takes the name and folder from the picker, respecting a name written by hand', () => {
    page.onNasFolder({ path: 'Rock', name: 'Rock', readable: true, test: null }); page.onNasFolder({ path: 'Jazz', name: 'Jazz', readable: true, test: null });
    expect([page.newNasName, page.newNasPath]).toEqual(['Jazz', 'Jazz']);
    page.newNasName = 'Mía'; page.onNasFolder({ path: 'Pop', name: 'Pop', readable: true, test: null }); expect([page.newNasName, page.newNasPath]).toEqual(['Mía', 'Pop']);
  });
  it('offers the least powerful role first and asks before creating another administrator', () => {
    expect(page.newUserRoles[0]).toBe('BASIC_USER'); confirmed.and.returnValue(false);
    page.approveUser({ id: 5, username: 'eva' } as any, 'ADMIN'); expect(confirmed).toHaveBeenCalled(); http.expectNone(() => true);
  });

  describe('people', () => {
    const eva = () => ({ id: 5, username: 'eva', role: 'BASIC_USER' } as any);

    it('approves, rejects, revokes and deletes, and reloads the lists it changes', () => {
      page.approveUser(eva(), 'NAS_USER');
      const approve = ask('users/5', 'PUT');
      expect(approve.request.body).toEqual({ role: 'NAS_USER', status: 'ACTIVE' });
      approve.flush({}); ok('users/pending', [eva()]); ok('users/active', [eva()]); ok('dashboard');
      expect([page.pendingUsers.length, page.activeUsers.length]).toEqual([1, 1]);
      page.rejectUser(eva()); ok('users/5', {}, 'PUT'); fail('users/pending'); fail('users');
      page.revokeUser(eva()); ok('users/5/revoke', {}, 'POST'); fail('users/active'); ok('users', []);
      page.deleteUser(eva()); ok('users/5', {}, 'DELETE'); ok('users/pending', []); ok('users/active', []); ok('users', []);
      expect(page.userMsg).toBe('ADMIN.USER_DELETED_SUCCESS eva');
    });

    it('does nothing without confirmation and tells every failure', () => {
      confirmed.and.returnValue(false);
      page.revokeUser(eva()); page.deleteUser(eva());
      confirmed.and.returnValue(true);
      const failures: [() => void, string, string, string][] = [
        [() => page.approveUser(eva(), 'ADMIN'), 'users/5', 'PUT', 'USER_APPROVE_ERROR'],
        [() => page.reactivateUser(eva()), 'users/5', 'PUT', 'USER_REACTIVATE_ERROR'],
        [() => page.rejectUser(eva()), 'users/5', 'PUT', 'USER_REJECT_ERROR'],
        [() => page.changeRole(eva(), 'ADMIN'), 'users/5', 'PUT', 'USER_ROLE_ERROR'],
        [() => page.revokeUser(eva()), 'users/5/revoke', 'POST', 'USER_REVOKE_ERROR'],
        [() => page.deleteUser(eva()), 'users/5', 'DELETE', 'USER_DELETE_ERROR'],
      ];
      for (const [run, path, method, message] of failures) { run(); fail(path, method); expect(page.userMsg).toContain(message); }
    });

    it('updates the session only when the person changes their own role', () => {
      const other = eva();
      page.changeRole(other, 'ADMIN'); ok('users/5', {}, 'PUT');
      expect(other.role).toBe('ADMIN');
      expect(auth.updateStoredUser).not.toHaveBeenCalled();
      page.changeRole({ id: 1, username: 'ana' } as any, 'NAS_USER'); ok('users/1', {}, 'PUT');
      expect(auth.updateStoredUser).toHaveBeenCalledOnceWith({ role: 'NAS_USER' });
    });
  });

  it('adds and removes NAS folders', () => {
    page.addNasPath();
    expect(nas.createPath).not.toHaveBeenCalled();
    page.newNasName = 'Music';
    page.addNasPath();
    expect(nas.createPath).toHaveBeenCalledOnceWith({ name: 'Music', path: '.', description: '' });
    expect([page.newNasName, page.nasPaths.length]).toEqual(['', 1]);
    nas.createPath.and.returnValue(throwError(() => ({ error: { error: 'Ya existe' } })));
    page.newNasName = 'Music'; page.addNasPath();
    expect([page.nasMsg, page.newNasName]).toEqual(['❌ Ya existe', 'Music']);
    page.removeNasPath(1);
    expect(page.nasMsg).toBe('ADMIN.NAS_PATH_DELETED');
    nas.deletePath.and.returnValue(throwError(() => 0));
    page.removeNasPath(1);
    expect(page.nasMsg).toContain('NAS_ERROR_DELETE');
    confirmed.and.returnValue(false);
    page.removeNasPath(1);
    expect(nas.deletePath).toHaveBeenCalledTimes(2);
  });

  it('moderates chat groups but never deletes the announcements', () => {
    const group = (id: number, name: string, type: string, createdAt: string) => ({ id, name, type, createdAt, messageCount: 3 } as any);
    const event = { stopPropagation: () => {} } as any;
    page.loadChatGroups();
    ok('chat/groups', [group(1, 'Old', 'GROUP', '2025'), group(2, 'New', 'PRIVATE', '2026')]);
    expect(page.chatGroups.map(item => item.name)).toEqual(['New', 'Old']);
    page.chatGroupSearch = 'priv';
    expect(page.filteredChatGroups.map(item => item.name)).toEqual(['New']);
    page.deleteChatGroup(group(3, 'News', 'ANNOUNCEMENT', ''), event);
    page.deleteChatGroup(page.chatGroups[1], event); ok('chat/groups/1', {}, 'DELETE'); fail('chat/groups');
    expect(page.chatMsg).toContain('CHAT_ERROR_LOAD');
    page.deleteChatGroup(page.chatGroups[1], event); fail('chat/groups/1', 'DELETE');
    expect(page.chatMsg).toContain('CHAT_ERROR_DELETE_GROUP');
    page.clearChatGroupMessages(page.chatGroups[1]); fail('chat/groups/1/messages', 'DELETE');
    expect(page.chatGroups[1].messageCount).toBe(3);
    confirmed.and.returnValue(false);
    page.clearChatGroupMessages(page.chatGroups[1]); page.deleteChatGroup(page.chatGroups[1], event);
    expect(new Set(['PRIVATE', 'ANNOUNCEMENT', 'GROUP'].map(type => page.getGroupTypeBadge(type))).size).toBe(3);
  });

  it('pages, searches and empties the audit log', () => {
    const body = (number: number) => ({ content: [{ id: number }], number, totalPages: 2, totalElements: 60 });
    page.auditPrevPage();
    page.loadAuditLogs(); ok('audit?page=0&size=50', body(0));
    page.auditNextPage(); ok('audit?page=1&size=50', body(1));
    page.auditNextPage();
    page.auditPrevPage(); ok('audit?page=0&size=50', body(0));
    page.auditSearch = ' ana '; page.onAuditSearchChange(); fail('audit?page=0&size=50&search=ana');
    expect(page.auditLoading).toBeFalse();
    page.clearAuditLogs(); fail('audit', 'DELETE');
    expect([page.auditMessageError, page.auditLogs.length]).toEqual([true, 1]);
    page.clearAuditLogs(); ok('audit', { deleted: 60 }, 'DELETE');
    expect([page.auditMessage, page.auditLogs.length, page.auditSearch]).toEqual(['ADMIN.AUDIT_CLEAR_SUCCESS 60', 0, '']);
    confirmed.and.returnValue(false);
    page.clearAuditLogs();
  });

  it('writes when somebody was last seen', () => {
    const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
    expect(page.formatLastSeen()).toBe('—');
    expect(page.formatLastSeen(ago(5))).toBe('ADMIN.LAST_SEEN_MOMENT');
    expect(page.formatLastSeen(ago(125))).toBe('ADMIN.LAST_SEEN_MIN 2');
    expect(page.formatLastSeen(ago(7300))).toBe('ADMIN.LAST_SEEN_HOUR 2');
    expect(page.formatLastSeen('2026-01-05T12:00:00Z')).toContain('26');
    expect(page.getFullAvatarUrl(null)).toBe('');
    expect(page.getFullAvatarUrl('/a.png')).toBe(`${HOST}/a.png`);
    expect(page.getFullAvatarUrl('http://x/a.png')).toBe('http://x/a.png');
    expect(page.getIconPath('YouTube')).toContain('youtube');
    expect(page.getIconPath('Other')).toBe('');
    expect([0, 65, 3700, 90000].map(seconds => page.formatUptime(seconds))).toEqual(['—', '1m 5s', '1h 1m', '1d 1h 0m']);
  });

  describe('system', () => {
    it('turns maintenance on and off with its message', () => {
      page.onSistemaTab();
      ok('maintenance', { active: false, message: 'Hola' }); ok('backup', []); ok('backup/config', { retention: 4 }); ok('system/info', { appVersion: '1' });
      expect([page.maintenanceNewMessage, page.backupConfig.retention, page.systemInfo?.appVersion]).toEqual(['Hola', 4, '1']);
      page.toggleMaintenance();
      const request = ask('maintenance', 'PUT');
      expect(request.request.body).toEqual({ active: true, message: 'Hola' });
      request.flush({ active: true, message: 'Hola' });
      expect(page.maintenanceMsg).toBe('ADMIN.MAINTENANCE_TOGGLE_ON');
      page.toggleMaintenance(); fail('maintenance', 'PUT');
      expect([page.maintenance.active, page.maintenanceMsg]).toEqual([true, 'ADMIN.MAINTENANCE_TOGGLE_ERROR']);
      page.maintenanceNewMessage = 'Luego';
      page.saveMaintenance(); ok('maintenance', { active: true, message: 'Luego' }, 'PUT');
      expect(page.maintenance.message).toBe('Luego');
      page.saveMaintenance(); fail('maintenance', 'PUT');
      expect([page.maintenanceMsg, page.maintenanceLoading]).toEqual(['ADMIN.MAINTENANCE_SAVE_ERROR', false]);
    });

    it('creates, restores and deletes copies only when chosen', () => {
      const copy = { name: 'a b.zip', sizeFormatted: '1 MB' } as any;
      page.restoreBackup(); page.deleteBackup();
      page.createBackup(); ok('backup', copy, 'POST'); ok('backup', [copy]);
      expect(page.backups.length).toBe(1);
      page.createBackup('COMPLETE_APP'); fail('backup', 'POST', { error: 'Sin espacio' });
      expect(page.backupMsg).toBe('❌ Sin espacio');
      page.confirmRestore(copy); page.restoreBackup();
      const restore = ask('backup/restore', 'POST');
      expect(restore.request.body).toEqual({ filename: 'a b.zip' });
      restore.flush({ message: 'Lista' }); fail('backup');
      page.confirmRestore(copy); page.restoreBackup(); fail('backup/restore', 'POST');
      expect(page.backupMsg).toContain('BACKUP_RESTORE_ERROR');
      page.confirmDelete(copy); page.deleteBackup(); ok('backup/a%20b.zip', {}, 'DELETE'); ok('backup', []);
      page.confirmDelete(copy); page.deleteBackup(); fail('backup/a%20b.zip', 'DELETE');
      expect(page.backupMsg).toContain('BACKUP_DELETE_ERROR');
      page.saveBackupConfig(); ok('backup/config', {}, 'PUT');
      expect(page.backupMsg).toBe('ADMIN.BACKUP_CONFIG_SUCCESS');
      page.saveBackupConfig(); fail('backup/config', 'PUT');
      expect(page.backupMsg).toBe('ADMIN.BACKUP_CONFIG_ERROR');
      expect(page.getBackupTypeLabel()).toBe('ADMIN.BACKUP_TYPE_LEGACY_DATABASE');
    });

    it('explains the result of looking for a new version', () => {
      const answers: [object, string][] = [
        [{ checkConfigured: false }, 'ADMIN.UPDATE_NOT_CONFIGURED'],
        [{ checkConfigured: true, error: 'x' }, '❌ ADMIN.UPDATE_ERROR x'],
        [{ checkConfigured: true, updateAvailable: true, latestVersion: '2' }, 'ADMIN.UPDATE_AVAILABLE 2'],
        [{ checkConfigured: true, currentVersion: '1' }, 'ADMIN.UPDATE_UP_TO_DATE_VER 1'],
      ];
      for (const [answer, message] of answers) {
        page.checkUpdate(); ok('system/check-update', answer);
        expect(page.systemMsg).toBe(message);
      }
      page.checkUpdate(); fail('system/check-update');
      expect(page.systemMsg).toContain('UPDATE_CONNECT_ERROR');
      page.loadSystemInfo(); fail('system/info');
      expect(page.systemLoading).toBeFalse();
      page.warnMaintenance(); fail('system/warn-maintenance', 'POST');
      expect(page.prepareUpdateHasError).toBeTrue();
      page.prepareUpdate(); ok('system/prepare-update', { success: true, message: 'Lista' }, 'POST'); fail('maintenance'); ok('backup', []);
      expect([page.prepareUpdateHasError, page.prepareUpdateMsg]).toEqual([false, 'Lista']);
    });

    it('tells what each cleanup removed', () => {
      const answers: [object, string][] = [
        [{ artistImageCacheCleared: 2, directoryListingCacheCleared: 3 }, 'Imágenes: 2'],
        [{ historyRemoved: 1, historyTotal: 4, favoritesRemoved: 0, favoritesTotal: 2 }, 'Historial: 1 de 4'],
        [{ removed: 1 }, '✅ 1 registro eliminado.'],
        [{ removed: 2, total: 5, imagesRemoved: 2 }, '✅ 2 registros eliminados de 5. 2 imágenes de artista borradas'],
        [{}, 'Completado'],
      ];
      for (const [answer, message] of answers) {
        page.runCleanup('x', { days: '90' }); ok('cleanup/x?days=90', answer, 'POST');
        expect(page.cleanupMsg['x']).toContain(message);
      }
      page.runCleanup('x'); fail('cleanup/x', 'POST');
      expect(page.cleanupMsg['x']).toContain('Error');
      page.toggleCleanupInfo('x');
      expect(page.cleanupInfo['x']).toBeTrue();
    });
  });
});
