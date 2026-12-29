import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { NasService } from '../../services/nas.service';
import { clearDesktopStorage } from './now-playing-harness.spec';
import { Place } from './xp-explorer-files';
import { XpSavePlaceComponent } from './xp-save-place.component';

describe('Folder where YouTube XP saves', () => {
  let fixture: ComponentFixture<XpSavePlaceComponent>, box: HTMLElement, nas: jasmine.SpyObj<NasService>, saved: Place[];
  const click = (selector: string, text = '') => { Array.from(box.querySelectorAll<HTMLElement>(selector)).find(item => item.textContent!.includes(text))!.click(); draw(); };
  const draw = () => { fixture.detectChanges(); tick(); fixture.detectChanges(); };
  const path = () => box.querySelector('.line .path')!.textContent;

  function begin(inputs: object = {}): void {
    fixture?.destroy(); box?.remove();
    fixture = TestBed.createComponent(XpSavePlaceComponent); box = fixture.nativeElement; saved = [];
    fixture.componentInstance.save.subscribe(place => saved.push(place));
    for (const [name, value] of Object.entries({ user: 'ana', ...inputs })) fixture.componentRef.setInput(name, value);
    document.body.appendChild(box); draw();
  }

  beforeEach(() => {
    clearDesktopStorage();
    nas = jasmine.createSpyObj('nas', { getPaths: of([{ id: 1, name: 'Música' }, { id: 2, name: 'Otra' }]), browse: of([{ name: 'rock', path: 'rock', directory: true }]) });
    TestBed.configureTestingModule({ imports: [XpSavePlaceComponent, TranslateModule.forRoot()], providers: [{ provide: NasService, useValue: nas }] });
  });
  afterEach(() => { fixture.destroy(); box.remove(); clearDesktopStorage(); });

  it('asks for the folder before saving, and remembers it', fakeAsync(() => {
    begin();
    expect(path()).toBe('WINDOWS.YOUTUBE_XP_NO_PLACE');
    click('.save');
    expect(saved).toEqual([]);
    expect(box.querySelector<HTMLButtonElement>('.ok')!.disabled).withContext('My Computer is not a folder').toBeTrue();
    click('.tree .name', 'Música'); click('.tree .name', 'rock'); click('.ok');
    expect(box.querySelector('.dialog')).toBeNull();
    expect(path()).toBe('Música\\rock');
    click('.save');
    expect(saved).toEqual([{ pathId: 1, sub: 'rock' }]);
    begin({ pathId: 2, sub: '' });
    expect(path()).withContext('the chosen one, not the open one').toBe('Música\\rock');
  }));

  it('offers the folder open in NAS Explorer, and leaves it when cancelled', fakeAsync(() => {
    begin({ pathId: 2, sub: 'jazz/80s' });
    expect(path()).toBe('Otra\\jazz\\80s');
    click('.browse'); click('.tree .name', 'Música');
    box.querySelector('.veil')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); draw();
    expect(path()).toBe('Otra\\jazz\\80s');
    expect(document.activeElement).toBe(box.querySelector('.browse'));
  }));

  it('forgets a library that is gone and tries again after an error', fakeAsync(() => {
    localStorage.setItem('np-youtube-place', '{"pathId":9,"sub":""}');
    begin();
    expect(path()).toBe('WINDOWS.YOUTUBE_XP_NO_PLACE');
    localStorage.setItem('np-youtube-place', '{broken');
    nas.getPaths.and.returnValue(throwError(() => new Error()));
    begin();
    nas.getPaths.and.returnValue(of([{ id: 1, name: 'Música' } as any]));
    click('.browse');
    expect(Array.from(box.querySelectorAll('.tree .name')).length).toBe(2);
  }));

  it('keeps the keyboard inside the window', fakeAsync(() => {
    begin({ pathId: 1 }); click('.browse');
    const buttons = Array.from(box.querySelectorAll<HTMLElement>('.dialog button:not(:disabled)')), last = buttons[buttons.length - 1];
    const tab = (shiftKey: boolean) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
    last.focus(); tab(false); expect(document.activeElement).toBe(buttons[0]);
    tab(true); expect(document.activeElement).toBe(last);
  }));
});
