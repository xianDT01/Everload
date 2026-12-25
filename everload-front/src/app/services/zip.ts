/** The little of the zip format that sticker packs and Winamp skins need. Failures throw the given code. */
export interface ZipEntry { name: string; method: number; packed: number; size: number; at: number; }

export function zipEntries(data: Uint8Array, failure: string): ZipEntry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  let end = data.length - 22;
  while (end >= 0 && end > data.length - 65558 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Error(failure);
  const entries: ZipEntry[] = [];
  let at = view.getUint32(end + 16, true);
  for (let count = Math.min(2000, view.getUint16(end + 10, true)); count > 0; count--) {
    if (at + 46 > data.length || view.getUint32(at, true) !== 0x02014b50) throw new Error(failure);
    const nameLength = view.getUint16(at + 28, true);
    entries.push({name: new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLength)), method: view.getUint16(at + 10, true),
      packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), at: view.getUint32(at + 42, true)});
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

export async function inflate(data: Uint8Array, entry: ZipEntry, failure: string, limit = 52428800): Promise<Blob> {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  if (entry.size > limit || entry.at + 30 > data.length || view.getUint32(entry.at, true) !== 0x04034b50) throw new Error(failure);
  const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true);
  const packed = new Blob([data.slice(start, start + entry.packed)]);
  if (entry.method === 0) return packed;
  if (entry.method !== 8) throw new Error(failure);
  // Count real output: the size a zip declares cannot be trusted.
  const reader = packed.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: BlobPart[] = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) return new Blob(parts);
    if ((size += value.length) > limit) { await reader.cancel(); throw new Error(failure); }
    parts.push(value);
  }
}
