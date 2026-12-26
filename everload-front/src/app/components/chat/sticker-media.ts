/** Turns user files into the image and sound formats the server stores. Everything runs in the browser. */
export const MAX_STILL = 262144;
export const MAX_ANIMATED = 524288;
export const MAX_SECONDS = 10;
const RATE = 22050;
const FPS = 8;

export interface StickerFrame { source: CanvasImageSource; width: number; height: number; duration: number; }

type Bytes = Uint8Array;
const ascii = (data: Uint8Array, at: number, length = 4) => String.fromCodePoint(...data.subarray(at, at + length));
const extension = (name: string) => name.split('.').pop()?.toLowerCase() || '';

export function fileKind(file: File): 'image' | 'video' | 'audio' | 'archive' | null {
  const ext = extension(file.name);
  if (['png', 'webp', 'gif', 'jpg', 'jpeg'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'm4v'].includes(ext)) return 'video';
  if (['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac'].includes(ext)) return 'audio';
  return ['zip', 'wastickers'].includes(ext) ? 'archive' : null;
}

// ── Images ───────────────────────────────────────────────────────────────────
export async function stickerImage(file: File): Promise<Blob> {
  if (file.size > 10485760) throw new Error('STICKER_SIZE');
  const data = new Uint8Array(await file.arrayBuffer());
  const animation = animatedType(data);
  if (animation === 'image/gif' && data.length <= MAX_STILL) return new Blob([data], {type: animation});
  if (animation === 'image/webp' && data.length <= MAX_ANIMATED && webpFits(data)) return new Blob([data], {type: animation});
  if (animation) {
    const frames = await decodeFrames(data, animation).catch(() => []);
    try {
      const image = frames.length > 1 ? await encodeAnimation(frames) : null;
      if (image) return image;
    } finally { frames.forEach(frame => (frame.source as ImageBitmap).close()); }
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width > 8192 || bitmap.height > 8192) throw new Error('STICKER_DIMENSIONS');
    return await encodeStill(bitmap, bitmap.width, bitmap.height);
  } finally { bitmap.close(); }
}

/** Looks at the bytes: sticker packs often carry a wrong extension. */
export function animatedType(data: Uint8Array): string | null {
  if (ascii(data, 0, 3) === 'GIF') return 'image/gif';
  if (ascii(data, 0) === 'RIFF' && ascii(data, 8) === 'WEBP') return ascii(data, 12) === 'VP8X' && data[20] & 2 ? 'image/webp' : null;
  if (ascii(data, 1, 3) === 'PNG') {
    for (let at = 8; at + 8 <= data.length;) {
      const type = ascii(data, at + 4);
      if (type === 'acTL') return 'image/png';
      if (type === 'IDAT') return null;
      at += 12 + new DataView(data.buffer, data.byteOffset + at, 4).getUint32(0);
    }
  }
  return null;
}

function webpFits(data: Uint8Array): boolean {
  const side = (at: number) => (data[at] | data[at + 1] << 8 | data[at + 2] << 16) + 1;
  return side(24) <= 512 && side(27) <= 512;
}

async function encodeStill(source: CanvasImageSource, width: number, height: number): Promise<Blob> {
  // Detailed images can exceed the stored limit as PNG: shrink them until they fit.
  for (const side of [512, 416, 320, 240]) {
    const image = await canvasBlob(draw(source, width, height, side), 'image/png');
    if (image.size <= MAX_STILL) return image;
  }
  throw new Error('STICKER_SIZE');
}

function draw(source: CanvasImageSource, width: number, height: number, side: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas'), scale = Math.min(1, side / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('STICKER_FORMAT')), type, quality));
}

/** Uses the browser's own decoder where there is one; elsewhere the caller keeps a still image. */
async function decodeFrames(data: Bytes, type: string): Promise<StickerFrame[]> {
  const Decoder = (window as any).ImageDecoder;
  if (!Decoder || !await Decoder.isTypeSupported(type)) return [];
  const decoder = new Decoder({data, type});
  const frames: StickerFrame[] = [];
  try {
    await decoder.completed;
    const total = decoder.tracks.selectedTrack.frameCount, step = Math.ceil(total / 100);
    let elapsed = 0;
    for (let index = 0; index < total && elapsed < MAX_SECONDS * 1000; index++) {
      const {image} = await decoder.decode({frameIndex: index});
      try {
        const duration = Math.max(20, Math.round((image.duration || 100000) / 1000));
        elapsed += duration;
        if (index % step) { frames[frames.length - 1].duration += duration; continue; }
        const scale = Math.min(1, 320 / Math.max(image.displayWidth, image.displayHeight));
        const source = await createImageBitmap(image, {
          resizeWidth: Math.max(1, Math.round(image.displayWidth * scale)), resizeHeight: Math.max(1, Math.round(image.displayHeight * scale))});
        frames.push({source, width: source.width, height: source.height, duration});
      } finally { image.close(); }
    }
    return frames;
  } catch (error) { frames.forEach(frame => (frame.source as ImageBitmap).close()); throw error; }
  finally { decoder.close(); }
}

/** Null when the browser cannot write WebP (Safari). */
export async function encodeAnimation(frames: StickerFrame[]): Promise<Blob | null> {
  for (const [side, quality] of [[320, .7], [288, .55], [240, .45], [192, .35], [144, .3]]) {
    const parts: Bytes[] = [];
    let width = 0, height = 0, size = 44;
    for (const frame of frames) {
      const canvas = draw(frame.source, frame.width, frame.height, side);
      const blob = await canvasBlob(canvas, 'image/webp', quality);
      if (blob.type !== 'image/webp') return null;
      ({width, height} = canvas);
      parts.push(animationFrame(new Uint8Array(await blob.arrayBuffer()), width, height, frame.duration));
      if ((size += parts[parts.length - 1].length) > MAX_ANIMATED) break;
    }
    if (size <= MAX_ANIMATED) {
      const header = new Uint8Array([0x12, 0, 0, 0, ...int24(width - 1), ...int24(height - 1)]);
      const body = [new TextEncoder().encode('WEBP') as Bytes, chunk('VP8X', header), chunk('ANIM', new Uint8Array(6)), ...parts];
      return new Blob([chunk('RIFF', concat(body))], {type: 'image/webp'});
    }
  }
  throw new Error('STICKER_SIZE');
}

const int24 = (value: number) => [value & 255, value >> 8 & 255, value >> 16 & 255];

function animationFrame(still: Uint8Array, width: number, height: number, duration: number): Bytes {
  const data: Bytes[] = [new Uint8Array([0, 0, 0, 0, 0, 0, ...int24(width - 1), ...int24(height - 1), ...int24(duration), 2])];
  const view = new DataView(still.buffer, still.byteOffset, still.length);
  for (let at = 12; at + 8 <= still.length;) {
    const type = ascii(still, at), size = view.getUint32(at + 4, true);
    if (['ALPH', 'VP8 ', 'VP8L'].includes(type)) data.push(chunk(type, still.slice(at + 8, at + 8 + size)));
    at += 8 + size + size % 2;
  }
  return chunk('ANMF', concat(data));
}

function chunk(type: string, data: Uint8Array): Bytes {
  const out = new Uint8Array(8 + data.length + data.length % 2);
  out.set(new TextEncoder().encode(type));
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

function concat(parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

// ── Sound ────────────────────────────────────────────────────────────────────
export async function stickerSound(file: File): Promise<Blob> {
  if (file.size > 15728640) throw new Error('STICKER_SOUND_SIZE');
  const sound = await decodeSound(file).catch(() => null);
  if (!sound) throw new Error('STICKER_SOUND_FORMAT');
  return sound;
}

/** First seconds as mono WAV; null when there is nothing to hear. */
async function decodeSound(file: File): Promise<Blob | null> {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer());
  const length = Math.min(audio.length, RATE * MAX_SECONDS);
  const mono = new Float32Array(length);
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const data = audio.getChannelData(channel);
    for (let i = 0; i < length; i++) mono[i] += data[i] / audio.numberOfChannels;
  }
  // Soften the cut when the original goes on.
  if (audio.length > length) for (let i = 1; i <= 1100; i++) mono[length - i] *= i / 1100;
  return mono.some(value => Math.abs(value) > .003) ? encodeWav(mono, RATE) : null;
}

export function encodeWav(samples: Float32Array, rate: number): Blob {
  const format = new DataView(new ArrayBuffer(16)), data = new DataView(new ArrayBuffer(samples.length * 2));
  format.setUint16(0, 1, true); format.setUint16(2, 1, true); format.setUint32(4, rate, true);
  format.setUint32(8, rate * 2, true); format.setUint16(12, 2, true); format.setUint16(14, 16, true);
  samples.forEach((value, i) => data.setInt16(i * 2, Math.max(-1, Math.min(1, value)) * 32767, true));
  const body = concat([new TextEncoder().encode('WAVE'), chunk('fmt ', new Uint8Array(format.buffer)), chunk('data', new Uint8Array(data.buffer))]);
  return new Blob([chunk('RIFF', body)], {type: 'audio/wav'});
}

// ── Video ────────────────────────────────────────────────────────────────────
export async function videoSticker(file: File): Promise<{image: Blob; sound: Blob | null}> {
  if (file.size > 52428800) throw new Error('STICKER_VIDEO_SIZE');
  const video = document.createElement('video'), url = URL.createObjectURL(file);
  const frames: StickerFrame[] = [];
  try {
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    await once(video, 'loadeddata', () => { video.src = url; video.load(); });
    // Browser recordings do not state their length until the end has been read.
    if (!Number.isFinite(video.duration)) await once(video, 'seeked', () => video.currentTime = 1e7);
    const seconds = Math.min(MAX_SECONDS, Number.isFinite(video.duration) ? video.duration : MAX_SECONDS);
    const {videoWidth: width, videoHeight: height} = video;
    if (!width || !height) throw new Error('STICKER_FORMAT');
    const count = Math.max(1, Math.round(seconds * FPS));
    for (let index = 0; index < count; index++) {
      await once(video, 'seeked', () => video.currentTime = Math.min(index / FPS + .01, Math.max(0, video.duration - .01)));
      const canvas = draw(video, width, height, 320);
      frames.push({source: canvas, width: canvas.width, height: canvas.height, duration: 1000 / FPS});
    }
    const first = frames[0];
    const image = (frames.length > 1 ? await encodeAnimation(frames) : null) || await encodeStill(first.source, first.width, first.height);
    return {image, sound: await decodeSound(file).catch(() => null)};
  } finally { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); }
}

function once(video: HTMLVideoElement, event: string, start: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer); video.removeEventListener(event, done); video.removeEventListener('error', failed);
      error ? reject(error) : resolve();
    };
    const done = () => finish(), failed = () => finish(new Error('STICKER_FORMAT'));
    const timer = setTimeout(failed, 15000);
    video.addEventListener(event, done); video.addEventListener('error', failed);
    start();
  });
}
