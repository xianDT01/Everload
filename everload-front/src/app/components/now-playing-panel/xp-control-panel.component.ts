import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { A11yModule } from '@angular/cdk/a11y';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { normalizeXpSettings, XP_SETTINGS_DEFAULTS, XpDesktopSettings } from './xp-desktop-settings';

@Component({selector:'app-xp-control-panel',standalone:true,
  imports:[CommonModule,FormsModule,MatIconModule,TranslateModule,A11yModule,DragDropModule],
  templateUrl:'./xp-control-panel.component.html',styleUrls:['./xp-control-panel.component.css']})
export class XpControlPanelComponent implements OnChanges, OnDestroy {
  @Input() value!: XpDesktopSettings;
  @Input() error = false;
  @Output() preview = new EventEmitter<XpDesktopSettings>();
  @Output() applied = new EventEmitter<{value:XpDesktopSettings; close:boolean}>();
  @Output() cancelled = new EventEmitter<void>();
  draft = normalizeXpSettings({});
  tab = 'display';
  uploading = false;
  uploadError = false;
  private destroyed = false;
  readonly tabs = [{id:'display',icon:'desktop_windows'},{id:'sounds',icon:'volume_up'},
    {id:'appearance',icon:'palette'},{id:'desktop',icon:'dashboard'}];
  readonly wallpapers = ['xp','midnight','sunset','forest'];
  readonly skins = [['wmp','Windows Media Player'],['winamp','Winamp Classic'],['winamp-legacy','Winamp'],['macos','macOS Music'],['foobar','foobar2000']];
  readonly icons = [['explorer','NAS Explorer'],['music','WINDOWS.MY_MUSIC'],['manager','WINDOWS.MANAGER_TITLE'],['player','WINDOWS.MEDIA_PLAYER'],
    ['calculator','WINDOWS.CALCULATOR'],['notepad','WINDOWS.NOTEPAD'],['paint','Paint'],['equalizer','WINDOWS.EQUALIZER'],['snake','Snake'],['xp','Mi PC'],
    ['messenger','Messenger'],['youtube','YouTube XP'],['browser','WINDOWS.BROWSER'],['minesweeper','WINDOWS.MINESWEEPER'],['wallpaper','WINDOWS.WALLPAPER_START'],['recycle','WINDOWS.BIN'],['rooms','ROOMS.TITLE'],['bpm','BPM Studio']];
  ngOnChanges(changes: SimpleChanges): void { if (changes['value']) this.draft = structuredClone(normalizeXpSettings(this.value)); }
  ngOnDestroy(): void { this.destroyed = true; }
  changed(): void { this.preview.emit(structuredClone(normalizeXpSettings(this.draft))); }
  apply(close: boolean): void { if (!this.uploading) this.applied.emit({value:structuredClone(normalizeXpSettings(this.draft)),close}); }
  toggleIcon(id: string, visible: boolean): void {
    this.draft.hiddenIcons = visible ? this.draft.hiddenIcons.filter(item => item !== id) : [...this.draft.hiddenIcons,id]; this.changed();
  }
  reset(): void {
    const defaults = XP_SETTINGS_DEFAULTS;
    const keys: Record<string,(keyof XpDesktopSettings)[]> = {
      display:['screensaver','minutes'],sounds:['sounds','sessionSounds','messages','online','buzz'],
      appearance:['wallpaper','customWallpaper','skin','iconScale','labelSize'],desktop:['hiddenIcons','positions','balloons']
    };
    for (const key of keys[this.tab]) Object.assign(this.draft,{[key]:structuredClone(defaults[key])});
    this.changed();
  }
  tabKey(event: KeyboardEvent, index: number): void {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? 3 : (index + (event.key === 'ArrowRight' ? 1 : 3)) % 4;
    this.tab = this.tabs[next].id;
    (event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next].focus();
  }
  async upload(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0]; input.value = ''; this.uploadError = false;
    if (!file) return;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 2000000) { this.uploadError = true; return; }
    this.uploading = true;
    try {
      const bitmap = await createImageBitmap(file);
      const validSize = bitmap.width <= 8192 && bitmap.height <= 8192 && bitmap.width * bitmap.height <= 33554432;
      bitmap.close();
      if (!validSize) throw new Error('Image dimensions too large');
      const data = await new Promise<string>((resolve,reject) => {const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file);});
      if (this.destroyed) return;
      const normalized = normalizeXpSettings({...this.draft,wallpaper:'custom',customWallpaper:data});
      if (!normalized.customWallpaper) throw new Error('Invalid image');
      this.draft = normalized; this.changed();
    } catch { if (!this.destroyed) this.uploadError = true; }
    finally { this.uploading = false; }
  }
}
