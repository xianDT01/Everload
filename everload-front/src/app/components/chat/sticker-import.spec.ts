import { cleanName, openArchive, pairFiles } from './sticker-import';

const file = (name: string) => new File(['x'], name);

/** Minimal zip writer; names ending in "!" are stored compressed. */
async function zip(entries: Record<string, string>, declared?: number): Promise<Blob> {
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(entries)) {
    const label = new TextEncoder().encode(name), raw = new TextEncoder().encode(content), deflate = content.length > 20;
    const data = deflate ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : raw;
    const header = (signature: number, size: number, shift: number) => {
      const view = new DataView(new ArrayBuffer(size)); view.setUint32(0, signature, true);
      view.setUint16(8 + shift, deflate ? 8 : 0, true); view.setUint32(18 + shift, data.length, true);
      view.setUint32(22 + shift, declared ?? raw.length, true); view.setUint16(26 + shift, label.length, true); return view;
    };
    const entry = header(0x02014b50, 46, 2); entry.setUint32(42, at, true);
    central.push(new Uint8Array(entry.buffer), label);
    parts.push(new Uint8Array(header(0x04034b50, 30, 0).buffer), label, data);
    at += 30 + label.length + data.length;
  }
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, Object.keys(entries).length, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)]);
}

describe('Sticker import sources', () => {
  it('pairs audio by name, or the only audio with the only image', () => {
    const [cat, dog, meow, song, note] = ['Cat.png', 'dog.mp4', 'cat.mp3', 'song.mp3', 'note.txt'].map(file);
    expect(pairFiles([cat, dog, meow])).toEqual({stickers: [{visual: cat, audio: meow}, {visual: dog}], unused: 0});
    expect(pairFiles([cat, song])).toEqual({stickers: [{visual: cat, audio: song}], unused: 0});
    expect(pairFiles([cat, dog, song, note]).unused).toBe(2);
    expect(pairFiles([song])).toEqual({stickers: [], unused: 1});
  });

  it('reads a WhatsApp pack in order, without its icon', async () => {
    const data = await zip({'title.txt': ' Os meus\nmemes ', 'author.txt': 'Eu', 'tray.png': 'icon', '10.webp': 'ten', '2.webp': 'two'.repeat(50), '2.mp3': 'sound'});
    const pack = await openArchive(new File([data], 'export.wastickers'));
    expect([pack.title, pack.size]).toEqual(['Os meus memes', 2]);
    const first = await pack.sticker(0);
    expect([first.visual.name, await first.visual.text(), await first.audio!.text()]).toEqual(['2.webp', 'two'.repeat(50), 'sound']);
    expect(await pack.sticker(1).then(item => item.audio)).toBeUndefined();
  });

  it('reads ordinary zips with folders and names them after the file', async () => {
    const pack = await openArchive(new File([await zip({'gatos/a.png': 'a', '__MACOSX/gatos/._a.png': 'x', 'gatos/b.gif': 'b'})], 'Gatos.zip'));
    expect([pack.title, pack.size, (await pack.sticker(1)).visual.name]).toEqual(['Gatos', 2, 'b.gif']);
  });

  it('rejects damaged, empty and oversized archives', async () => {
    await expectAsync(openArchive(new File(['PK not a zip'], 'a.zip'))).toBeRejected();
    await expectAsync(openArchive(new File([await zip({'readme.txt': 'hi'})], 'a.zip'))).toBeRejected();
    const bomb = await openArchive(new File([await zip({'a.png': 'a'}, 60000000)], 'a.zip'));
    await expectAsync(bomb.sticker(0)).toBeRejected();
  });

  it('cleans pack names', () => expect(cleanName('  a\u0000\n b ' + 'x'.repeat(90)).length).toBe(60));
});
