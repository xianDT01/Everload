import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { PersonalStickersService } from './personal-stickers.service';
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
  it('rejects unsupported Telegram animations and oversized inputs before uploading', async () => {
    for (const name of ['animation.tgs','video.webm','script.svg','pack.zip']) {
      await expectAsync(service.upload(new File(['x'],name))).toBeRejected();
    }
    await expectAsync(service.upload(new File([new Uint8Array(1048577)],'huge.png'))).toBeRejected();
  });
  it('uploads GIFs without converting away animation', async () => {
    const file = new File(['GIF89a'],'Example.gif',{type:'image/gif'});
    const saving = service.upload(file);
    const request = http.expectOne('https://backend.example.test/api/chat/stickers');
    expect(request.request.body instanceof FormData).toBeTrue();
    expect(request.request.body.get('label')).toBe('Example');
    expect(request.request.body.get('file').type).toBe('image/gif');
    request.flush({}); await saving;
  });
});
