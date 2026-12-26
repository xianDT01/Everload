import { inflate, zipEntries } from './zip';

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw' as CompressionFormat));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** One file, as any compressor would write it. */
function zip(name: string, packed: Uint8Array, method: number, size: number): Uint8Array {
  const title = new TextEncoder().encode(name);
  const out = new Uint8Array(30 + title.length + packed.length + 46 + title.length + 22);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x04034b50, true); view.setUint16(8, method, true); view.setUint16(26, title.length, true);
  out.set(title, 30); out.set(packed, 30 + title.length);
  const directory = 30 + title.length + packed.length;
  view.setUint32(directory, 0x02014b50, true); view.setUint16(directory + 10, method, true);
  view.setUint32(directory + 20, packed.length, true); view.setUint32(directory + 24, size, true); view.setUint16(directory + 28, title.length, true);
  out.set(title, directory + 46);
  const end = directory + 46 + title.length;
  view.setUint32(end, 0x06054b50, true); view.setUint16(end + 10, 1, true); view.setUint32(end + 16, directory, true);
  return out;
}

describe('zip files', () => {
  const text = new TextEncoder().encode('hola '.repeat(200));

  it('reads stored and compressed files', async () => {
    const packed = await deflate(text);
    for (const [body, method] of [[text, 0], [packed, 8]] as const) {
      const data = zip('ñ.txt', body, method, text.length);
      const [entry] = zipEntries(data, 'BAD');
      expect(entry).toEqual({ name: 'ñ.txt', method, packed: body.length, size: text.length, at: 0 });
      expect(await (await inflate(data, entry, 'BAD')).text()).toBe('hola '.repeat(200));
    }
  });

  it('refuses damaged files and unknown methods', async () => {
    expect(() => zipEntries(new Uint8Array(100), 'BAD')).toThrowError('BAD');
    expect(() => zipEntries(new Uint8Array(3), 'BAD')).toThrowError('BAD');
    const data = zip('a', text, 9, text.length);
    const [entry] = zipEntries(data, 'BAD');
    await expectAsync(inflate(data, entry, 'BAD')).toBeRejectedWithError('BAD');
    await expectAsync(inflate(data, { ...entry, at: 5 }, 'BAD')).toBeRejectedWithError('BAD');
    data[31 + text.length] = 0;
    expect(() => zipEntries(data, 'BAD')).toThrowError('BAD');
  });

  it('stops at the limit even when the file lies about its size', async () => {
    const data = zip('a', await deflate(new Uint8Array(100000)), 8, 10);
    const [entry] = zipEntries(data, 'BAD');
    await expectAsync(inflate(data, entry, 'BAD', 1000)).toBeRejectedWithError('BAD');
    await expectAsync(inflate(data, { ...entry, size: 2000 }, 'BAD', 1000)).toBeRejectedWithError('BAD');
  });
});
