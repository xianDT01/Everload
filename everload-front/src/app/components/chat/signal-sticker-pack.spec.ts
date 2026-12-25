import { openSignalPack, parseSignalPackLink } from './signal-sticker-pack';

const ID = 'fb535407d2f6497ec074df8b9c51dd1d', KEY = '17'.repeat(32);
const LINK = `https://signal.art/addstickers/#pack_id=${ID}&pack_key=${KEY}`;

async function encrypt(data: Uint8Array): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(0x17), 'HKDF', false, ['deriveBits']);
  const keys = await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(32),info:new TextEncoder().encode('Sticker Pack')}, base, 512);
  const aes = await crypto.subtle.importKey('raw', keys.slice(0,32), 'AES-CBC', false, ['encrypt']);
  const mac = await crypto.subtle.importKey('raw', keys.slice(32), {name:'HMAC',hash:'SHA-256'}, false, ['sign']);
  const iv = new Uint8Array(16).fill(9);
  const signed = new Uint8Array([...iv, ...new Uint8Array(await crypto.subtle.encrypt({name:'AES-CBC',iv}, aes, data))]);
  return new Uint8Array([...signed, ...new Uint8Array(await crypto.subtle.sign('HMAC', mac, signed))]);
}
const block = (field: number, data: number[]) => [field << 3 | 2, data.length, ...data];
const bytes = (value: string) => [...new TextEncoder().encode(value)];

describe('Signal sticker packs', () => {
  it('accepts only complete Signal pack links', () => {
    expect(parseSignalPackLink(' ' + LINK + ' ')).toEqual({id:ID,key:KEY});
    expect(parseSignalPackLink(`sgnl://addstickers/?pack_key=${KEY}&pack_id=${ID}`)).toEqual({id:ID,key:KEY});
    for (const link of ['', 'https://signal.art/addstickers/', LINK.slice(0,-1), LINK.replace('signal.art','signal.art.evil.test'),
      LINK.replace(ID,'../../../etc'), 'https://www.sigstick.com/pack/abc']) expect(parseSignalPackLink(link)).toBeNull();
  });

  it('decrypts the manifest and names stickers in pack order', async () => {
    const manifest = new Uint8Array([...block(1,bytes('Demo')), ...block(3,[8,0]), ...block(4,[8,0,...block(2,bytes('😀'))]), ...block(4,[8,7])]);
    const files: Record<string,Uint8Array> = {'manifest.proto':await encrypt(manifest),'full/7':await encrypt(new Uint8Array([1,2,3]))};
    const request = spyOn(window,'fetch').and.callFake(async url => new Response(files[String(url).split(ID + '/')[1]]));
    const pack = await openSignalPack(LINK);
    expect(pack.size).toBe(2);
    expect(pack.title).toBe('Demo');
    const file = (await pack.sticker(1)).visual;
    expect(file.name).toBe('Demo 002.webp');
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1,2,3]);
    for (const call of request.calls.allArgs()) expect(String(call[0])).not.toContain(KEY);
  });

  it('rejects tampered and missing packs', async () => {
    const data = await encrypt(new Uint8Array(block(4,[8,0]))); data[20] ^= 1;
    const request = spyOn(window,'fetch').and.resolveTo(new Response(data));
    await expectAsync(openSignalPack(LINK)).toBeRejected();
    request.and.resolveTo(new Response('',{status:403}));
    await expectAsync(openSignalPack(LINK)).toBeRejected();
  });
});
