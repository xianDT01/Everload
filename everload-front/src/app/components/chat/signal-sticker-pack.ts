import { StickerPackSource } from './sticker-import';

/** Reads public Signal sticker packs in the browser. The link carries the key; the CDN only sees the pack id. */
const CDN = 'https://cdn-ca.signal.org/stickers/';
const MAX_ENCRYPTED = 1100000;

export function parseSignalPackLink(link: string): {id: string; key: string} | null {
  const text = link.trim();
  if (!/^(https:\/\/signal\.art\/addstickers\/?|sgnl:\/\/addstickers\/?)[#?]/i.test(text)) return null;
  const params = new URLSearchParams(text.slice(text.search(/[#?]/) + 1));
  const id = params.get('pack_id') || '', key = params.get('pack_key') || '';
  return /^[0-9a-f]{32}$/i.test(id) && /^[0-9a-f]{64}$/i.test(key) ? {id: id.toLowerCase(), key} : null;
}

export async function openSignalPack(link: string): Promise<StickerPackSource> {
  const pack = parseSignalPackLink(link);
  if (!pack) throw new Error('STICKER_LINK');
  const raw = Uint8Array.from(pack.key.match(/../g)!, byte => Number.parseInt(byte, 16));
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits']);
  const keys = await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32),
    info: new TextEncoder().encode('Sticker Pack')}, base, 512);
  const aes = await crypto.subtle.importKey('raw', keys.slice(0, 32), 'AES-CBC', false, ['decrypt']);
  const mac = await crypto.subtle.importKey('raw', keys.slice(32), {name: 'HMAC', hash: 'SHA-256'}, false, ['verify']);

  // Encrypted layout: 16-byte IV, AES-CBC ciphertext, 32-byte HMAC of everything before it.
  const read = async (path: string): Promise<Uint8Array> => {
    const response = await fetch(CDN + pack.id + '/' + path, {credentials: 'omit', referrerPolicy: 'no-referrer'});
    if (!response.ok) throw new Error('STICKER_LINK');
    const data = new Uint8Array(await response.arrayBuffer());
    if (data.length < 64 || data.length > MAX_ENCRYPTED) throw new Error('STICKER_SIZE');
    const signed = data.slice(0, -32);
    if (!await crypto.subtle.verify('HMAC', mac, data.slice(-32), signed)) throw new Error('STICKER_LINK');
    return new Uint8Array(await crypto.subtle.decrypt({name: 'AES-CBC', iv: signed.slice(0, 16)}, aes, signed.slice(16)));
  };

  // Pack: title = 1, stickers = 4 (repeated). Sticker: id = 1, emoji = 2.
  const text = (value?: number | Uint8Array) => value instanceof Uint8Array ? new TextDecoder().decode(value) : '';
  const fields = protobufFields(await read('manifest.proto'));
  const title = text(fields.find(([field]) => field === 1)?.[1]).trim().slice(0, 60) || 'Signal';
  const stickers = fields.filter(([field, value]) => field === 4 && value instanceof Uint8Array).slice(0, 200).map(([, value]) => {
    const sticker = new Map(protobufFields(value as Uint8Array));
    return {id: Number(sticker.get(1) ?? 0), emoji: text(sticker.get(2))};
  });
  if (!stickers.length) throw new Error('STICKER_LINK');
  return {
    title, size: stickers.length,
    sticker: async index => {
      const {id, emoji} = stickers[index];
      const name = `${title} ${String(index + 1).padStart(3, '0')} ${emoji}`.trim();
      return {visual: new File([await read('full/' + id)], name + '.webp', {type: 'image/webp'})};
    }
  };
}

function protobufFields(data: Uint8Array): [number, number | Uint8Array][] {
  const fields: [number, number | Uint8Array][] = [];
  let at = 0;
  const varint = (): number => {
    let value = 0;
    for (let scale = 1; at < data.length && scale < 2 ** 49; scale *= 128) {
      const byte = data[at++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
    throw new Error('STICKER_LINK');
  };
  while (at < data.length) {
    const tag = varint(), type = tag & 7;
    if (type === 0) fields.push([tag >>> 3, varint()]);
    else if (type === 2) {
      const length = varint();
      if (at + length > data.length) throw new Error('STICKER_LINK');
      fields.push([tag >>> 3, data.slice(at, at + length)]);
      at += length;
    } else throw new Error('STICKER_LINK');
  }
  return fields;
}
