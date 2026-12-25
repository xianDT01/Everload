import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, discardPeriodicTasks, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { PartyComponent } from './party.component';

describe('PartyComponent', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<PartyComponent>;
  const song = (id: string) => ({ id, title: id, votes: 0, voted: false, mine: false });
  const view = (left = 3) => ({ room: 'R', emoji: '🎉', name: 'Antía', current: null, queue: [song('q1')], left });

  beforeEach(() => {
    sessionStorage.removeItem('ev_party_abc');
    TestBed.configureTestingModule({ imports: [PartyComponent, HttpClientTestingModule, TranslateModule.forRoot()],
      providers: [{ provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ code: 'abc' }) } } }] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PartyComponent);
  });

  function enter() {
    fixture.detectChanges(); tick(0);
    http.expectNone(() => true);
    fixture.componentInstance.name = ' Antía ';
    fixture.componentInstance.enter();
    const pass = http.expectOne('/api/party/abc');
    expect(pass.request.body).toEqual({ name: 'Antía' });
    pass.flush({ token: 'tk' });
    http.expectOne(request => request.url === '/api/party/abc' && request.params.get('token') === 'tk').flush(view());
    fixture.detectChanges();
  }

  it('enters with a name, looks in the library and then online, and adds a song', fakeAsync(() => {
    enter();
    const party = fixture.componentInstance;
    party.query = 'mar'; party.typed('mar'); tick(500);
    http.expectOne(request => request.params.get('online') === 'false').flush([song('own')]);
    tick(750);
    http.expectOne(request => request.params.get('online') === 'true').flush([song('yt')]);
    expect(party.results.map(found => found.id)).toEqual(['own', 'yt']);
    party.add(party.results[1]); party.add(party.results[1]);
    http.expectOne(request => request.url === '/api/party/abc/queue/yt').flush(view(2));
    expect(party.view!.left).toBe(2);
    discardPeriodicTasks();
  }));

  it('lets the song be added again when the server refuses it, and says when the party ends', fakeAsync(() => {
    enter();
    const party = fixture.componentInstance, found = song('own') as any;
    party.add(found);
    http.expectOne(request => request.url.endsWith('/queue/own')).flush({}, { status: 500, statusText: 'x' });
    expect(found.added).toBeFalse();
    expect(party.error).toBe('ROOMS.FAILED');
    tick(6000);
    http.expectOne(request => request.url === '/api/party/abc').flush({}, { status: 404, statusText: 'x' });
    expect(party.over).toBeTrue();
    discardPeriodicTasks();
  }));
});
