import { TestBed } from '@angular/core/testing';
import { convertToParamMap, provideRouter, Router, UrlTree } from '@angular/router';
import { deckOnly } from './nas-music.module';

describe('NAS music route', () => {
  it('keeps the DJ console and sends old library links to Modern', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const run = (params: Record<string, string>) => TestBed.runInInjectionContext(() =>
      deckOnly({ queryParamMap: convertToParamMap(params) } as any));
    expect(run({ mode: 'deck' })).toBeTrue();
    expect(TestBed.inject(Router).serializeUrl(run({}) as UrlTree)).toBe('/modern');
  });
});
