import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { MusicService } from '../../../services/music.service';
import { autoPreamp, EQ_LIMIT_DB, eqResponse, PRO_FREQUENCIES, SIMPLE_FREQUENCIES, SOUND_EFFECTS, SoundEffect } from '../../../services/audio-studio';

export type EqMode = 'simple' | 'pro';
export interface EqPreset { name: string; bands: number[]; }
export interface EqState {
  enabled: boolean;
  mode: EqMode;
  /** Only how it is drawn: both views move the same bands. */
  view: 'curve' | 'sliders';
  simple: number[];
  pro: number[];
  /** Lower the volume before the filters as much as the curve raises it, so nothing distorts. */
  autoPreamp: boolean;
  effect: SoundEffect;
  saved: EqPreset[];
}

export const EQ_PRESETS: { labelKey: string; bands: number[] }[] = [
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_FLAT',       bands: [0, 0, 0, 0, 0] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_BASS',       bands: [6, 4, 1, -1, -2] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_TREBLE',     bands: [-2, -1, 1, 4, 6] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_VOCAL',      bands: [-2, 0, 4, 3, -1] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_LOUDNESS',   bands: [5, 2, 0, 2, 5] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_POP',        bands: [-1, 2, 4, 2, -1] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_ROCK',       bands: [5, 3, -1, 3, 5] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_DANCE',      bands: [6, 4, 1, 3, 4] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_CLUB',       bands: [3, 4, 2, 2, 1] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_LIVE',       bands: [-1, 0, 3, 4, 2] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_SOFT',       bands: [2, 1, 0, 1, 3] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_TECHNO',     bands: [5, 3, 0, 3, 6] },
  { labelKey: 'MUSIC.MODERN_EQ_PRESET_HEADPHONES', bands: [3, 2, 1, 2, 4] },
];

const KEY = 'modern_eq_v1';
const LEGACY_KEY = 'mpl_eq_bands';
const MAX_SAVED = 20;

const converted = new Map<string, number[]>();

/**
 * The 12 gains that sound like a curve of 5 bands. Neighbouring filters add up, so the gains are
 * corrected until their sum, and not each one, matches the original.
 */
export function toPro(simple: readonly number[]): number[] {
  const key = simple.join();
  let pro = converted.get(key);
  if (!pro) {
    const target = PRO_FREQUENCIES.map(frequency => eqResponse(simple, frequency));
    pro = PRO_FREQUENCIES.map(() => 0);
    for (let round = 0; round < 40; round++) {
      const sum = PRO_FREQUENCIES.map(frequency => eqResponse(pro!, frequency));
      pro = pro.map((gain, i) => clamp(gain + (target[i] - sum[i]) * 0.4));
    }
    pro = pro.map(gain => Math.round(gain * 2) / 2 || 0);
    converted.set(key, pro);
  }
  return [...pro];
}

@Injectable({ providedIn: 'root' })
export class ModernEqualizerService {
  private readonly subject = new BehaviorSubject<EqState>(this.read());
  readonly state$ = this.subject.asObservable();
  get state(): EqState { return this.subject.value; }
  get bands(): number[] { return this.state[this.state.mode]; }
  get frequencies(): number[] { return this.state.mode === 'pro' ? PRO_FREQUENCIES : SIMPLE_FREQUENCIES; }
  get preamp(): number {
    if (!this.state.autoPreamp) return 0;
    if (this.peakOf !== this.bands) { this.peakOf = this.bands; this.peak = autoPreamp(this.bands); }
    return this.peak;
  }
  private peakOf?: number[];
  private peak = 0;
  /** Songs that play inside the YouTube player never go through the browser's audio filters. */
  get available(): boolean { return this.music.mainPlayer.supportsAudioEffects; }

  constructor(private readonly music: MusicService) {}

  /** Sends the stored settings to the player. */
  apply(): void {
    const { enabled, effect } = this.state;
    this.music.mainPlayer.setStudio(enabled ? this.bands : this.bands.map(() => 0), enabled ? this.preamp : 0, effect);
  }

  /** Other interfaces have no control to switch an effect off, so it stays inside Modern. */
  leave(): void {
    if (this.state.effect === 'none') return;
    const { enabled } = this.state;
    this.music.mainPlayer.setStudio(enabled ? this.bands : this.bands.map(() => 0), enabled ? this.preamp : 0, 'none');
  }

  setBand(index: number, dB: number): void {
    if (!Number.isFinite(dB) || index < 0 || index >= this.bands.length) return;
    this.setBands(this.bands.map((value, i) => i === index ? dB : value));
  }

  setBands(bands: readonly number[]): void {
    const clean = bands.map(clamp);
    if (clean.length === PRO_FREQUENCIES.length) this.update({ mode: 'pro', pro: clean, enabled: true });
    else if (clean.length === SIMPLE_FREQUENCIES.length) this.update({ mode: 'simple', simple: clean, enabled: true });
  }

  /** Built-in presets are written for 5 bands and follow the mode in use. */
  usePreset(bands: readonly number[]): void {
    this.setBands(this.state.mode === 'pro' ? toPro(bands) : bands);
  }

  setMode(mode: EqMode): void {
    if (mode === this.state.mode) return;
    const untouched = mode === 'pro' && this.state.pro.every(gain => !gain);
    this.update(untouched ? { mode, pro: toPro(this.state.simple) } : { mode });
  }

  setView(view: EqState['view']): void { this.update({ view }); }
  setEnabled(enabled: boolean): void { this.update({ enabled }); }
  setAutoPreamp(on: boolean): void { this.update({ autoPreamp: on }); }
  setEffect(effect: SoundEffect): void { this.update({ effect }); }
  reset(): void { this.setBands(this.bands.map(() => 0)); }

  /** Keeps the current curve under a name; the same name replaces it. */
  save(name: string): boolean {
    name = name.trim().slice(0, 30);
    if (!name) return false;
    const others = this.state.saved.filter(preset => preset.name.toLowerCase() !== name.toLowerCase());
    if (others.length >= MAX_SAVED) return false;
    this.update({ saved: [...others, { name, bands: [...this.bands] }] });
    return true;
  }

  remove(name: string): void { this.update({ saved: this.state.saved.filter(preset => preset.name !== name) }); }

  isActive(bands: readonly number[]): boolean {
    const wanted = bands.length === this.bands.length ? bands : bands.length < this.bands.length ? toPro(bands) : null;
    return !!wanted && wanted.every((gain, i) => Math.abs(gain - this.bands[i]) < 0.01);
  }

  private update(patch: Partial<EqState>): void {
    this.subject.next({ ...this.state, ...patch });
    this.apply();
    try {
      localStorage.setItem(KEY, JSON.stringify(this.state));
      localStorage.setItem(LEGACY_KEY, JSON.stringify(this.state.simple));
    } catch { /* The equaliser still works for this visit. */ }
  }

  private read(): EqState {
    const legacy = gains(this.parse(LEGACY_KEY), SIMPLE_FREQUENCIES.length);
    const raw = this.parse(KEY) as Partial<EqState> | null;
    const saved = Array.isArray(raw?.saved) ? raw!.saved : [];
    return {
      enabled: raw?.enabled !== false,
      mode: raw?.mode === 'pro' ? 'pro' : 'simple',
      view: raw?.view === 'sliders' ? 'sliders' : 'curve',
      simple: gains(raw?.simple, 5) ?? legacy ?? SIMPLE_FREQUENCIES.map(() => 0),
      pro: gains(raw?.pro, 12) ?? PRO_FREQUENCIES.map(() => 0),
      // Who already had a curve keeps hearing it at the same volume.
      autoPreamp: typeof raw?.autoPreamp === 'boolean' ? raw.autoPreamp : !legacy?.some(gain => gain),
      effect: SOUND_EFFECTS.find(effect => effect === raw?.effect) ?? 'none',
      saved: saved.flatMap(preset => {
        const bands = gains(preset?.bands, 5) ?? gains(preset?.bands, 12);
        return bands && typeof preset.name === 'string' && preset.name ? [{ name: preset.name.slice(0, 30), bands }] : [];
      }).slice(0, MAX_SAVED),
    };
  }

  private parse(key: string): unknown {
    try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
  }
}

const clamp = (dB: number) => Math.max(-EQ_LIMIT_DB, Math.min(EQ_LIMIT_DB, dB));
const gains = (value: unknown, length: number): number[] | null =>
  Array.isArray(value) && value.length === length && value.every(gain => Number.isFinite(gain)) ? value.map(clamp) : null;
