import { normalizeXpSettings, readXpValue, writeXpValues } from './xp-desktop-settings';
import { XpControlPanelComponent } from './xp-control-panel.component';
import { NowPlayingPanelComponent } from './now-playing-panel.component';

describe('Personal XP settings', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());
  it('migrates existing values without writing over legacy or another account', () => {
    localStorage.setItem('everload.windows.sessionSounds','false');
    expect(readXpValue('Alice','everload.windows.sessionSounds')).toBe('false');
    expect(writeXpValues('Alice',{'everload.windows.sessionSounds':'true'})).toBeTrue();
    expect(readXpValue('Alice','everload.windows.sessionSounds')).toBe('true');
    expect(readXpValue('Bob','everload.windows.sessionSounds')).toBe('false');
    expect(localStorage.getItem('everload.windows.sessionSounds')).toBe('false');
  });
  it('recovers malformed saved data and reports quota failures', () => {
    localStorage.setItem('everload.windows.account.Alice','broken');
    expect(writeXpValues('Alice',{skin:'winamp'})).toBeTrue();
    expect(readXpValue('Alice','skin')).toBe('winamp');
    spyOn(Storage.prototype,'setItem').and.throwError('Quota exceeded');
    expect(writeXpValues('Alice',{skin:'wmp'})).toBeFalse();
    expect(readXpValue('Alice','skin')).toBe('winamp');
  });
  it('rejects invalid delays, image URLs, sizes and stored positions', () => {
    const value = normalizeXpSettings({minutes:0,iconScale:8,labelSize:90,customWallpaper:'javascript:alert(1)',wallpaper:'custom',
      positions:{snake:{x:Infinity,y:0},unknown:{x:1,y:1}},hiddenIcons:['snake','snake','settings']});
    expect(value.minutes).toBe(1.5);expect(value.iconScale).toBe(.8);expect(value.labelSize).toBe(11);
    expect(value.wallpaper).toBe('xp');expect(value.customWallpaper).toBe('');expect(value.positions).toEqual({});
    expect(value.hiddenIcons).toEqual(['snake']);
  });
});

describe('XP control panel draft', () => {
  let panel: XpControlPanelComponent;
  beforeEach(() => {panel=new XpControlPanelComponent();panel.value=normalizeXpSettings({});panel.ngOnChanges({value:{} as any});});
  it('previews without mutating its committed input', () => {
    const preview=spyOn(panel.preview,'emit');panel.draft.sounds=false;panel.changed();
    expect(panel.value.sounds).toBeTrue();expect(preview.calls.mostRecent().args[0]!.sounds).toBeFalse();
  });
  it('distinguishes Apply from OK', () => {
    const applied=spyOn(panel.applied,'emit');panel.apply(false);expect(applied.calls.mostRecent().args[0]!.close).toBeFalse();
    panel.apply(true);expect(applied.calls.mostRecent().args[0]!.close).toBeTrue();
  });
  it('resets only the selected section', () => {
    panel.draft.sounds=false;panel.draft.wallpaper='forest';panel.draft.screensaver=false;
    panel.tab='sounds';panel.reset();
    expect(panel.draft.sounds).toBeTrue();expect(panel.draft.wallpaper).toBe('forest');expect(panel.draft.screensaver).toBeFalse();
  });
  it('preserves unsaved values when an error input changes', () => {
    panel.draft.minutes=10;panel.ngOnChanges({error:{} as any});expect(panel.draft.minutes).toBe(10);
  });
  it('does not apply before an image has finished loading', () => {
    const applied=spyOn(panel.applied,'emit');panel.uploading=true;panel.apply(true);expect(applied).not.toHaveBeenCalled();
  });
  it('rejects invalid image bytes before changing the desktop', async () => {
    const preview=spyOn(panel.preview,'emit');
    await panel.upload({files:[new File(['not an image'],'bad.png',{type:'image/png'})],value:'x'} as unknown as HTMLInputElement);
    expect(panel.uploadError).toBeTrue();expect(preview).not.toHaveBeenCalled();expect(panel.uploading).toBeFalse();
  });
});

describe('XP settings integration', () => {
  let desktop: NowPlayingPanelComponent;
  beforeEach(() => {
    localStorage.clear();desktop=Object.create(NowPlayingPanelComponent.prototype);
    Object.assign(desktop,{
      authService:{getCurrentUser:()=>({username:'Alice'})},musicService:{nowPlayingPanelOpen:true},
      desktopSettings:normalizeXpSettings({}),desktopSessionSoundsEnabled:true,
      playerSkin:'wmp',selectedWallpaper:'xp',customWallpaperUrl:'',desktopIconPositions:{snake:{x:18,y:24}},
      defaultDesktopIcons:{snake:{x:18,y:24}},desktopSelectedIcons:new Set(),desktopTaskbarHeight:32,
      desktopPanelPosition:{x:12,y:15},desktopPanelSize:{width:600,height:400},winampScale:1.65,
      desktopSessionSoundsKey:'everload.windows.sessionSounds',skinStorageKey:'everload.windows.playerSkin',
      wallpaperStorageKey:'everload.windows.wallpaper',customWallpaperStorageKey:'everload.windows.customWallpaper',
      screensaverActive:false,screensaverDelay:90000
    });
    spyOnProperty(desktop,'isDesktopWmp','get').and.returnValue(true);
    spyOn<any>(desktop,'fitPlayerWindowToSkin');
  });
  afterEach(() => localStorage.clear());
  it('cancels previewed wallpaper, sounds, icon visibility and geometry without persisting', () => {
    desktop.openControlPanel();
    const draft=normalizeXpSettings({...desktop.settingsValue!,sounds:false,wallpaper:'forest',hiddenIcons:['snake'],skin:'winamp'});
    desktop.previewDesktopSettings(draft);desktop.desktopPanelPosition={x:100,y:100};
    expect(desktop.desktopIconStyle('snake')['display']).toBe('none');
    desktop.cancelDesktopSettings();
    expect(desktop.selectedWallpaper).toBe('xp');expect(desktop.desktopSettings.sounds).toBeTrue();
    expect(desktop.desktopPanelPosition).toEqual({x:12,y:15});expect(desktop.settingsOpen).toBeFalse();expect(localStorage.length).toBe(0);
  });
  it('Apply commits the new cancel baseline and keeps the panel open', () => {
    desktop.openControlPanel();const draft=normalizeXpSettings({...desktop.settingsValue!,minutes:10,wallpaper:'forest'});
    desktop.applyDesktopSettings({value:draft,close:false});expect(desktop.settingsOpen).toBeTrue();
    desktop.previewDesktopSettings({...draft,wallpaper:'sunset'});desktop.cancelDesktopSettings();
    expect(desktop.selectedWallpaper).toBe('forest');
    expect(JSON.parse(readXpValue('Alice','everload.windows.preferences')!).minutes).toBe(10);
    expect(readXpValue('Bob','everload.windows.wallpaper')).toBeNull();
  });
  it('does not close the panel or change its baseline when saving fails', () => {
    desktop.openControlPanel();spyOn(Storage.prototype,'setItem').and.throwError('Quota exceeded');
    desktop.applyDesktopSettings({value:normalizeXpSettings({...desktop.settingsValue!,wallpaper:'forest'}),close:true});
    expect(desktop.settingsError).toBeTrue();expect(desktop.settingsOpen).toBeTrue();desktop.cancelDesktopSettings();
    expect(desktop.selectedWallpaper).toBe('xp');
  });
  it('disables the saver and supports a configurable delay', () => {
    spyOn(Date,'now').and.returnValue(1000000);(desktop as any).lastActivity=0;
    const activate=spyOn<any>(desktop,'activateScreensaver');
    desktop.desktopSettings.screensaver=false;(desktop as any).checkInactivity();expect(activate).not.toHaveBeenCalled();
    desktop.desktopSettings.screensaver=true;desktop.desktopSettings.minutes=30;(desktop as any).checkInactivity();expect(activate).not.toHaveBeenCalled();
    desktop.desktopSettings.minutes=1;(desktop as any).checkInactivity();expect(activate).toHaveBeenCalledTimes(1);
  });
  it('master mute does not create sound effects or change music volume', () => {
    const audio=spyOn(window,'Audio');desktop.desktopSettings.sounds=false;
    (desktop as any).playSound('test.mp3');expect(audio).not.toHaveBeenCalled();
    expect((desktop as any).musicService).toEqual({nowPlayingPanelOpen:true});
  });
  it('respects separate Messenger categories', () => {
    const sound=spyOn<any>(desktop,'playSound');desktop.desktopSettings.messages=false;desktop.playMsnMessageSent();expect(sound).not.toHaveBeenCalled();
    desktop.desktopSettings.messages=true;desktop.playMsnMessageSent();expect(sound).toHaveBeenCalledTimes(1);
    desktop.desktopSettings.buzz=false;(desktop as any).playMessengerBuzzInspired();expect(sound).toHaveBeenCalledTimes(1);
    desktop.desktopSettings.online=false;(desktop as any).playMsnOnline();expect(sound).toHaveBeenCalledTimes(1);
  });
});
