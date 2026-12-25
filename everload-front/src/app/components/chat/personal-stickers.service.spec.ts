import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { PersonalStickersService } from './personal-stickers.service';
import { chatSticker } from './chat-expression-catalog';
import { ApiBaseService } from '../../services/api-base.service';

describe('Personal sticker uploads', () => {
  let service: PersonalStickersService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({imports:[HttpClientTestingModule],providers:[
      {provide:ApiBaseService,useValue:{withBackend:(path:string) => 'https://backend.example.test' + path}}
    ]});
    service = TestBed.inject(PersonalStickersService); http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('uses the configured backend for collection metadata and media', async () => {
    const loading = service.list();
    http.expectOne('https://backend.example.test/api/chat/stickers').flush([{id:'custom-123',label:'Example',src:'/api/chat/stickers/media/custom-123'}]);
    expect((await loading)[0].src).toBe('https://backend.example.test/api/chat/stickers/media/custom-123');
  });
  it('adds the sound address only to stickers that have sound', async () => {
    const id = 'sounds-11111111-1111-4111-8111-111111111111';
    const loading = service.list();
    http.expectOne('https://backend.example.test/api/chat/stickers').flush([{id,label:'Loud',src:'/api/chat/stickers/media/' + id}]);
    expect((await loading)[0].sound).toBe('https://backend.example.test/api/chat/stickers/media/' + id + '/sound');
    expect(chatSticker('custom-11111111-1111-4111-8111-111111111111')?.sound).toBeUndefined();
  });
  it('waits and repeats a request the server limits, but not other failures', async () => {
    jasmine.clock().install();
    try {
      const saving = service.move('custom-1', 4);
      const url = 'https://backend.example.test/api/chat/stickers/custom-1/pack';
      http.expectOne(url).flush({}, {status:429,statusText:'Slow down'});
      jasmine.clock().tick(6001);
      const again = http.expectOne(url); expect(again.request.body).toEqual({packId:4}); again.flush({}); await saving;
      const failing = service.move('custom-1', null);
      http.expectOne(url).flush({}, {status:404,statusText:'Missing'}); await expectAsync(failing).toBeRejected();
    } finally { jasmine.clock().uninstall(); }
  });
  it('rejects unsupported Telegram animations and oversized inputs before uploading', async () => {
    for (const name of ['animation.tgs','script.svg','pack.zip','song.mp3']) {
      await expectAsync(service.upload({visual:new File(['x'],name)})).toBeRejected();
    }
    await expectAsync(service.upload({visual:new File([new Uint8Array(10485761)],'huge.png')})).toBeRejected();
  });
  it('uploads GIFs without converting away animation', async () => {
    const file = new File(['GIF89a'],'Example.gif',{type:'image/gif'});
    const saving = service.upload({visual:file}, 7);
    await new Promise(done => setTimeout(done, 50));
    const request = http.expectOne('https://backend.example.test/api/chat/stickers');
    expect(request.request.body instanceof FormData).toBeTrue();
    expect(request.request.body.get('label')).toBe('Example'); expect(request.request.body.get('packId')).toBe('7');
    expect(request.request.body.get('file').type).toBe('image/gif');
    request.flush({}); await saving;
  });
});
