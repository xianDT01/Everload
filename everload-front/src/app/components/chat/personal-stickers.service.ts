import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, Observable, retry, throwError, timer } from 'rxjs';
import { ApiBaseService } from '../../services/api-base.service';
import { ChatSticker, chatSticker } from './chat-expression-catalog';
import { openSignalPack } from './signal-sticker-pack';
import { cleanName, openArchive, StickerPackSource, StickerSource } from './sticker-import';
import { fileKind, stickerImage, stickerSound, videoSticker } from './sticker-media';

export interface StickerPack { id: number; name: string; shared: boolean; stickers: string[]; }

@Injectable({providedIn:'root'})
export class PersonalStickersService {
  constructor(private readonly http: HttpClient, private readonly api: ApiBaseService) {}
  private get url(): string { return this.api.withBackend('/api/chat/stickers'); }

  async list(): Promise<ChatSticker[]> {
    return (await this.send(this.http.get<ChatSticker[]>(this.url))).map(sticker => this.resolve(sticker));
  }
  packs(): Promise<StickerPack[]> { return this.send(this.http.get<StickerPack[]>(this.url + '/packs')); }
  createPack(name: string, shared: boolean): Promise<StickerPack> {
    return this.send(this.http.post<StickerPack>(this.url + '/packs', {name: cleanName(name), shared}));
  }
  changePack(id: number, change: {name?: string; shared?: boolean; position?: number}): Promise<StickerPack> {
    return this.send(this.http.put<StickerPack>(this.url + '/packs/' + id, change));
  }
  removePack(id: number): Promise<unknown> { return this.send(this.http.delete(this.url + '/packs/' + id)); }
  move(id: string, packId: number | null): Promise<unknown> { return this.send(this.http.put(this.item(id) + '/pack', {packId})); }
  remove(id: string): Promise<unknown> { return this.send(this.http.delete(this.item(id))); }

  async changeSound(id: string, audio: File | null): Promise<ChatSticker> {
    if (!audio) return this.resolve(await this.send(this.http.delete<ChatSticker>(this.item(id) + '/sound')));
    const form = new FormData();
    form.append('sound', await stickerSound(audio), 'sound.wav');
    return this.resolve(await this.send(this.http.post<ChatSticker>(this.item(id) + '/sound', form)));
  }

  openPack(link: string): Promise<StickerPackSource> { return openSignalPack(link); }
  openArchive(file: File): Promise<StickerPackSource> { return openArchive(file); }

  async upload({visual, audio}: StickerSource, packId: number | null = null): Promise<ChatSticker> {
    const kind = fileKind(visual);
    if (kind !== 'image' && kind !== 'video') throw new Error('STICKER_FORMAT');
    const media: {image: Blob; sound: Blob | null} = kind === 'video' ? await videoSticker(visual) : {image: await stickerImage(visual), sound: null};
    if (audio) media.sound = await stickerSound(audio);
    const form = new FormData();
    form.append('file', media.image, 'sticker.' + media.image.type.split('/')[1]);
    if (media.sound) form.append('sound', media.sound, 'sound.wav');
    if (packId !== null) form.append('packId', String(packId));
    form.append('label', visual.name.replace(/\.[^.]+$/,'').replace(/[\x00-\x1f\x7f-\x9f]/g,'').trim().slice(0,80).trim() || 'Sticker');
    return this.send(this.http.post<ChatSticker>(this.url, form));
  }

  private item(id: string): string { return this.url + '/' + encodeURIComponent(id); }
  private resolve(sticker: ChatSticker): ChatSticker {
    const sound = chatSticker(sticker.id)?.sound;
    return {...sticker, src: this.api.withBackend(sticker.src), ...(sound && {sound: this.api.withBackend(sound)})};
  }
  /** A big pack can use up the per-minute request allowance: wait for it instead of losing stickers. */
  private send<T>(request: Observable<T>): Promise<T> {
    return firstValueFrom(request.pipe(retry({count: 12, delay: error => error?.status === 429 ? timer(6000) : throwError(() => error)})));
  }
}
