import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ApiBaseService } from '../../services/api-base.service';
import { ChatSticker } from './chat-expression-catalog';

@Injectable({providedIn:'root'})
export class PersonalStickersService {
  constructor(private http: HttpClient, private api: ApiBaseService) {}
  private get url(): string { return this.api.withBackend('/api/chat/stickers'); }
  async list(): Promise<ChatSticker[]> {
    return (await firstValueFrom(this.http.get<ChatSticker[]>(this.url)))
      .map(sticker => ({...sticker,src:this.api.withBackend(sticker.src)}));
  }
  remove(id: string): Promise<unknown> { return firstValueFrom(this.http.delete(this.url + '/' + encodeURIComponent(id))); }
  async upload(file: File): Promise<void> {
    if (file.size > 1048576) throw new Error('STICKER_SIZE');
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ext || !['png','webp','gif','jpg','jpeg'].includes(ext)) throw new Error('STICKER_FORMAT');
    let image: Blob = file;
    if (ext !== 'gif') {
      const bitmap = await createImageBitmap(file);
      try {
        if (bitmap.width > 4096 || bitmap.height > 4096) throw new Error('STICKER_DIMENSIONS');
        const scale = Math.min(1,512 / Math.max(bitmap.width,bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1,Math.round(bitmap.width * scale));
        canvas.height = Math.max(1,Math.round(bitmap.height * scale));
        canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height);
        image = await new Promise<Blob>((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('STICKER_FORMAT')),'image/png'));
      } finally { bitmap.close(); }
    }
    if (image.size > 262144) throw new Error('STICKER_SIZE');
    const form = new FormData();
    form.append('file',image,ext === 'gif' ? 'sticker.gif' : 'sticker.png');
    form.append('label',file.name.replace(/\.[^.]+$/,'').replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,80) || 'Sticker');
    await firstValueFrom(this.http.post(this.url,form));
  }
}
