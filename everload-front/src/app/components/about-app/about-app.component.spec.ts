import { TestBed } from '@angular/core/testing';
import { MatIconModule } from '@angular/material/icon';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslateModule } from '@ngx-translate/core';
import { InfoHeaderComponent } from '../info-pages/info-header.component';
import { AboutAppComponent } from './about-app.component';

describe('AboutAppComponent', () => {
  it('tells what Everload does and links to the project and the downloads', () => {
    TestBed.configureTestingModule({
      declarations: [AboutAppComponent],
      imports: [MatIconModule, RouterTestingModule, TranslateModule.forRoot(), InfoHeaderComponent]
    });
    const fixture = TestBed.createComponent(AboutAppComponent);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelectorAll('.three .card').length).toBe(6);
    expect(Array.from(page.querySelectorAll('.sites a')).map(a => a.getAttribute('href'))).toContain('/youtube-downloads');
    expect(page.querySelector('.buttons a')?.getAttribute('href')).toBe('https://github.com/xianDT01/Everload');
  });
});
