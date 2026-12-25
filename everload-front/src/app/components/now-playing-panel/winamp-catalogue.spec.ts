import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { browseCatalogue, downloadSkin } from './winamp-catalogue';
import { WinampSkinsComponent } from './winamp-skins.component';

describe('Winamp skin catalogue', () => {
  const md5 = (n: number) => n.toString(16).padStart(32, '0');
  const node = (n: number, more = {}) => ({ md5: md5(n), filename: `Skin_${n}.wsz`, nsfw: false, ...more });
  const answer = (data: unknown) => new Response(JSON.stringify({ data }));
  let calls: jasmine.Spy;
  beforeEach(() => calls = spyOn(window, 'fetch'));

  it('leaves out adult skins and never takes addresses from the answer', async () => {
    calls.and.resolveTo(answer({ skins: { count: 105916, nodes: [node(1, { download_url: 'https://evil.test/x' }), node(2, { nsfw: true }), node(3, { md5: '../x' }), node(4, { nsfw: null }), null] } }));
    const page = await browseCatalogue('', 0);
    expect(page.skins).toEqual([{ id: md5(1), name: 'Skin 1', picture: `https://r2.webampskins.org/screenshots/${md5(1)}.png`, file: `https://r2.webampskins.org/skins/${md5(1)}.wsz` }]);
    expect(page.total).toBe(105916); expect(page.more).toBeFalse();
    const [, options] = calls.calls.mostRecent().args;
    expect(options.credentials).toBe('omit'); expect(options.headers.Authorization).toBeUndefined();
  });

  it('reports errors of the catalogue and refuses huge files', async () => {
    calls.and.resolveTo(new Response('{"errors":[]}'));
    await expectAsync(browseCatalogue('mario', 0)).toBeRejectedWithError('SKIN_CATALOGUE');
    calls.and.resolveTo(new Response('x', { headers: { 'Content-Length': '99999999' } }));
    await expectAsync(downloadSkin({ id: '', name: 'a', picture: '', file: 'https://r2.webampskins.org/a' })).toBeRejectedWithError('SKIN_SIZE');
  });

  it('searches, loads more without repeating and keeps only the last search', async () => {
    await TestBed.configureTestingModule({ imports: [WinampSkinsComponent, TranslateModule.forRoot()] }).compileComponents();
    const component = TestBed.createComponent(WinampSkinsComponent).componentInstance;
    calls.and.resolveTo(answer({ skins: { count: 60, nodes: Array.from({ length: 30 }, (_, n) => node(n)) } }));
    await component.load();
    expect(component.skins.length).toBe(30); expect(component.more).toBeTrue();
    calls.and.resolveTo(answer({ skins: { count: 60, nodes: [node(29), node(30)] } }));
    await component.load();
    expect(component.skins.length).toBe(31); expect(component.more).toBeFalse();

    let slow!: (value: Response) => void;
    calls.and.returnValues(new Promise<Response>(resolve => slow = resolve), Promise.resolve(answer({ search_classic_skins: [node(8)] })));
    component.look('first'); component.look('second');
    slow(answer({ search_classic_skins: [node(7)] }));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(component.skins.map(skin => skin.id)).toEqual([md5(8)]);
    calls.and.rejectWith(new TypeError('offline'));
    component.look('third'); await new Promise(resolve => setTimeout(resolve, 20));
    expect(component.failed).toBeTrue(); expect(component.loading).toBeFalse();
  });
});
