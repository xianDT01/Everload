import { animatedType, encodeAnimation, encodeWav, fileKind, stickerImage, stickerSound, videoSticker } from './sticker-media';

const text = (data: Uint8Array, at: number, length = 4) => String.fromCharCode(...data.slice(at, at + length));
const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
function canvas(width: number, height: number, colour: string): HTMLCanvasElement {
  const element = document.createElement('canvas'); element.width = width; element.height = height;
  const context = element.getContext('2d')!; context.fillStyle = colour; context.fillRect(0, 0, width, height);
  return element;
}
const tone = (seconds: number, rate = 44100) => Float32Array.from({length: seconds * rate}, (_, i) => Math.sin(i / 20) / 2);

describe('Sticker media conversion', () => {
  it('recognises files by extension', () => {
    expect(['a.PNG', 'b.mp4', 'c.opus', 'd.wastickers', 'e.tgs'].map(name => fileKind(new File([], name)))).toEqual(['image', 'video', 'audio', 'archive', null]);
  });

  it('writes an animated WebP that the browser can show', async () => {
    const frames = ['red', 'lime', 'blue'].map(colour => ({source: canvas(400, 200, colour), width: 400, height: 200, duration: 100}));
    const image = (await encodeAnimation(frames))!;
    const data = await bytes(image);
    expect(animatedType(data)).toBe('image/webp');
    expect(new DataView(data.buffer).getUint32(4, true)).toBe(data.length - 8);
    const bitmap = await createImageBitmap(image);
    expect([bitmap.width, bitmap.height]).toEqual([320, 160]);
    // Already valid: stored as it is.
    expect(await bytes(await stickerImage(new File([data], 'wrong-extension.png')))).toEqual(data);
  });

  it('shrinks big still images', async () => {
    const big = await new Promise<Blob>(done => canvas(1200, 600, 'teal').toBlob(blob => done(blob!)));
    const image = await stickerImage(new File([big], 'a.png'));
    const bitmap = await createImageBitmap(image);
    expect(image.type).toBe('image/png'); expect([bitmap.width, bitmap.height]).toEqual([512, 256]);
  });

  it('keeps the first ten seconds of a sound as small mono WAV', async () => {
    const data = await bytes(await stickerSound(new File([encodeWav(tone(12), 44100)], 'a.wav')));
    expect(text(data, 0) + text(data, 8)).toBe('RIFFWAVE');
    const view = new DataView(data.buffer);
    expect([view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true)]).toEqual([1, 22050, 16]);
    expect(data.length).toBe(44 + 22050 * 2 * 10);
  });

  it('refuses silence and files that are not audio', async () => {
    await expectAsync(stickerSound(new File([encodeWav(new Float32Array(4000), 22050)], 'a.wav'))).toBeRejected();
    await expectAsync(stickerSound(new File(['not audio'], 'a.mp3'))).toBeRejected();
  });

  it('turns a recorded video into an animated sticker', async () => {
    const element = canvas(160, 120, 'red');
    const recorder = new MediaRecorder(element.captureStream(20), {mimeType: 'video/webm'});
    const parts: Blob[] = []; recorder.ondataavailable = event => parts.push(event.data);
    const stopped = new Promise(done => recorder.onstop = done);
    recorder.start();
    const context = element.getContext('2d')!;
    for (let i = 0; i < 20; i++) { context.fillStyle = i % 2 ? 'red' : 'blue'; context.fillRect(0, 0, 160, 120); await new Promise(done => setTimeout(done, 50)); }
    recorder.stop(); await stopped;
    const {image, sound} = await videoSticker(new File(parts, 'clip.webm'));
    expect(animatedType(await bytes(image))).toBe('image/webp');
    expect(sound).toBeNull();
  }, 20000);
});
