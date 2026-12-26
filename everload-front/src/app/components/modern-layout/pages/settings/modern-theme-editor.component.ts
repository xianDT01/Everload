import { Component, ElementRef } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { ModernAppearanceService } from '../../modern-appearance.service';
import { contrast, CustomTheme, THEME_COLOURS, ThemeColour, toHex } from '../../modern-custom-themes';

/** Variables of the active theme from which a new one starts. */
const SOURCES: Record<ThemeColour, [variable: string, fallback: string]> = {
  background: ['--color-black', '#121212'], text: ['--color-white', '#f0f0f0'],
  accent: ['--color-indigo-400', '#ff375f'], second: ['--color-purple-600', '#bf5af2'],
};

@Component({
  selector: 'app-modern-theme-editor',
  templateUrl: './modern-theme-editor.component.html',
  styleUrls: ['./modern-theme-editor.component.css']
})
export class ModernThemeEditorComponent {
  readonly colours = THEME_COLOURS;
  confirming = '';

  constructor(public appearance: ModernAppearanceService, private readonly host: ElementRef<HTMLElement>, private readonly translate: TranslateService) {}

  create(): void {
    const label = this.translate.instant('MUSIC.THEMES.DEFAULT_NAME');
    const [background, text, accent, second] = THEME_COLOURS.map(colour => this.current(colour));
    this.appearance.addTheme({ label: this.freeName(label), background, text, accent, second });
  }

  paint(id: string, colour: ThemeColour, value: string): void { this.appearance.updateTheme(id, { [colour]: value }); }

  rename(theme: CustomTheme, input: HTMLInputElement): void {
    const label = input.value.trim();
    if (label) this.appearance.updateTheme(theme.id, { label });
    else input.value = theme.label;
  }

  /** The second press deletes. */
  remove(id: string): void {
    if (this.confirming === id) { this.confirming = ''; this.appearance.removeTheme(id); }
    else this.confirming = id;
  }

  hardToRead(theme: CustomTheme): boolean {
    return contrast(theme.text, theme.background) < 4.5 || contrast(theme.accent, theme.background) < 3;
  }

  private current(colour: ThemeColour): string {
    const [variable, fallback] = SOURCES[colour];
    const probe = document.createElement('i');
    probe.style.color = `var(${variable})`;
    this.host.nativeElement.appendChild(probe);
    const hex = toHex(getComputedStyle(probe).color);
    probe.remove();
    return hex ?? fallback;
  }

  private freeName(label: string): string {
    const used = new Set(this.appearance.themes.map(theme => theme.label));
    let name = label;
    for (let i = 2; used.has(name); i++) name = `${label} ${i}`;
    return name;
  }
}
