/** The CRC-32 table (the polynomial ZIP uses, reflected). */
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

/** The CRC-32 of `bytes`, as ZIP stores it. */
export function crc32(bytes: Uint8Array): number {
  let c = ~0;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return ~c >>> 0;
}

// 1980-01-01 00:00, the earliest time a ZIP entry has: entries carry no real time.
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;
// Flag bit 11: names are UTF-8.
const UTF8 = 0x0800;

/**
 * A ZIP archive of `files`, stored without compression (frames are PNG, compressed already, or
 * small SVG). Names are paths inside the archive, each at most 65 535 bytes as UTF-8. At most
 * 65 534 files, their entries (headers and data) under 4 GiB in all, as is their central
 * directory: no ZIP64, whose markers these limits keep clear of.
 */
export async function zip(files: readonly { name: string; blob: Blob }[]): Promise<Blob> {
  if (files.length >= 0xffff)
    throw new RangeError(`A ZIP holds at most 65534 files, not ${files.length}.`);
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: BlobPart[] = [];
  let offset = 0;
  for (const file of files) {
    const data = new Uint8Array(await file.blob.arrayBuffer());
    const name = encoder.encode(file.name);
    if (name.length > 0xffff)
      throw new RangeError(`A ZIP name is at most 65535 bytes, not ${name.length}.`);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, UTF8, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, DOS_TIME, true);
    local.setUint16(12, DOS_DATE, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, UTF8, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, DOS_TIME, true);
    entry.setUint16(14, DOS_DATE, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    // Extra field, comment, disk, attributes: none (zeros).
    entry.setUint32(42, offset, true);
    parts.push(local, name, data);
    central.push(entry, name);
    offset += 30 + name.length + data.length;
    if (offset >= 0xffffffff) throw new RangeError('A ZIP without ZIP64 holds under 4 GiB.');
  }
  const size = central.reduce((sum, part) => sum + (part as ArrayBufferView).byteLength, 0);
  if (size >= 0xffffffff)
    throw new RangeError('A ZIP without ZIP64 has a central directory under 4 GiB.');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
