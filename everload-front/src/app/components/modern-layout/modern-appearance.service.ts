import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { THEMES } from './modern-themes';
import { CustomTheme, isDark, MAX_CUSTOM_THEMES, readCustomThemes, themeCss } from './modern-custom-themes';

export const SKINS = ['original', 'compact', 'studio', 'ambient', 'glass'] as const;

export interface ModernAppearance {
  skin: typeof SKINS[number];
  bar: 'bottom' | 'top';
  queueSide: 'right' | 'left';
  queueWidth: number;
  covers: 'default' | 'small' | 'large';
  reducedMotion: boolean;
  background: 'solid' | 'ambient' | 'artwork';
  backgroundIntensity: number;
  navCollapsed: boolean;
}

export const DEFAULT_APPEARANCE: Readonly<ModernAppearance> = {
  skin: 'original', bar: 'bottom', queueSide: 'right', queueWidth: 280,
  covers: 'default', reducedMotion: false, background: 'solid', backgroundIntensity: 55,
  navCollapsed: false,
};
const KEY = 'modern_appearance_v1';
const CUSTOM_KEY = 'modern_custom_themes_v1';
const DEFAULT_THEME = 'gruvbox-classic';

export interface ThemeOption { id: string; label: string; dark: boolean; }

@Injectable({ providedIn: 'root' })
export class ModernAppearanceService {
  private readonly state = new BehaviorSubject<ModernAppearance>(this.read());
  readonly changes$ = this.state.asObservable();
  private customThemes = this.readCustom();
  /** Own themes first, then the built-in ones. */
  themes: ThemeOption[] = this.listThemes();
  private readonly themeState = new BehaviorSubject(this.validTheme(this.get('modern_theme')));
  readonly theme$ = this.themeState.asObservable();
  get value(): ModernAppearance { return this.state.value; }

  update(patch: Partial<ModernAppearance>): void {
    const next = this.validate({ ...this.value, ...patch });
    this.state.next(next);
    this.set(KEY, JSON.stringify(next));
    // Keep existing preference readers compatible.
    this.set('mpl_bar_position', next.bar);
    this.set('mpl_reduce_animations', String(next.reducedMotion));
  }

  setTheme(id: string): void {
    const theme = this.validTheme(id);
    this.themeState.next(theme);
    this.set('modern_theme', theme);
  }

  // ── Own themes ────────────────────────────────────────────────────────────

  get canAddTheme(): boolean { return this.customThemes.length < MAX_CUSTOM_THEMES; }
  customTheme(id: string | null): CustomTheme | null { return this.customThemes.find(theme => theme.id === id) ?? null; }

  addTheme(theme: Omit<CustomTheme, 'id'>): void {
    if (!this.canAddTheme) return;
    const id = 'custom-' + Date.now().toString(36);
    if (this.saveThemes([...this.customThemes, { ...theme, id }]) && this.customTheme(id)) this.setTheme(id);
  }

  updateTheme(id: string, patch: Partial<Omit<CustomTheme, 'id'>>): void {
    this.saveThemes(this.customThemes.map(theme => theme.id === id ? { ...theme, ...patch } : theme));
  }

  removeTheme(id: string): void {
    this.saveThemes(this.customThemes.filter(theme => theme.id !== id));
    if (this.themeState.value === id) this.setTheme(DEFAULT_THEME);
  }

  /** A list with an unreadable colour is refused whole, so a bad edit never loses a theme. */
  private saveThemes(themes: CustomTheme[]): boolean {
    const clean = readCustomThemes(themes);
    if (clean.length !== themes.length) return false;
    this.customThemes = clean;
    this.themes = this.listThemes();
    this.set(CUSTOM_KEY, JSON.stringify(clean));
    return true;
  }

  private readCustom(): CustomTheme[] {
    try { return readCustomThemes(JSON.parse(this.get(CUSTOM_KEY) ?? '[]')); } catch { return []; }
  }

  private listThemes(): ThemeOption[] {
    let style = document.getElementById(CUSTOM_KEY);
    if (!style) {
      style = document.createElement('style');
      style.id = CUSTOM_KEY;
      document.head.appendChild(style);
    }
    style.textContent = this.customThemes.map(themeCss).join('\n');
    return [...this.customThemes.map(theme => ({ id: theme.id, label: theme.label, dark: isDark(theme) })), ...THEMES];
  }

  selectSkin(skin: ModernAppearance['skin']): void {
    if (skin === 'ambient') {
      this.update({ skin, bar: 'bottom', queueSide: 'right', queueWidth: 260,
        covers: 'small', background: 'ambient', backgroundIntensity: 55 });
      this.setTheme('ambient-amber');
    } else if (skin === 'glass') {
      this.update({ skin, background: 'ambient', backgroundIntensity: 80 });
      this.setTheme('liquid-glass');
    } else {
      this.update({ skin });
    }
  }

  reset(): void {
    this.update({ ...DEFAULT_APPEARANCE });
    this.setTheme(DEFAULT_THEME);
  }

  private read(): ModernAppearance {
    try {
      const saved = this.get(KEY);
      if (saved) return this.validate(JSON.parse(saved));
    } catch { /* Invalid preferences must never prevent opening the player. */ }
    return this.validate({ bar: this.get('mpl_bar_position'),
      reducedMotion: this.get('mpl_reduce_animations') === 'true' });
  }

  private validate(raw: unknown): ModernAppearance {
    const p = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    return {
      skin: SKINS.find(skin => skin === p['skin']) ?? 'original',
      bar: p['bar'] === 'top' ? 'top' : 'bottom',
      queueSide: p['queueSide'] === 'left' ? 'left' : 'right',
      queueWidth: typeof p['queueWidth'] === 'number' && Number.isFinite(p['queueWidth'])
        ? Math.min(420, Math.max(240, Math.round(p['queueWidth']))) : 280,
      covers: p['covers'] === 'small' || p['covers'] === 'large' ? p['covers'] : 'default',
      reducedMotion: p['reducedMotion'] === true,
      navCollapsed: p['navCollapsed'] === true,
      background: p['background'] === 'ambient' || p['background'] === 'artwork' ? p['background'] : 'solid',
      backgroundIntensity: typeof p['backgroundIntensity'] === 'number' && Number.isFinite(p['backgroundIntensity'])
        ? Math.min(80, Math.max(0, Math.round(p['backgroundIntensity']))) : 55,
    };
  }

  private get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  private validTheme(id: string | null): string {
    return this.themes.some(theme => theme.id === id) ? id! : DEFAULT_THEME;
  }
  private set(key: string, value: string): void {
    try { localStorage.setItem(key, value); } catch { /* Keep session controls usable if storage is blocked. */ }
  }
}
