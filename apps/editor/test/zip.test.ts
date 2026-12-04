import { describe, expect, it } from 'vitest';
import { crc32, zip } from '../src/files/zip.ts';

/** The entries of a stored ZIP, read through its central directory. */
function entries(bytes: Uint8Array): { name: string; data: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const found: { name: string; data: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true);
    const data = bytes.subarray(start, start + size);
    expect(crc32(data)).toBe(crc);
    found.push({ name, data });
    at += 46 + nameLength;
  }
  return found;
}

describe('zip', () => {
  it('computes the CRC-32 ZIP uses', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('stores files that read back as they were, in order', async () => {
    const files = [
      { name: 'frame-000.svg', blob: new Blob(['<svg/>']) },
      { name: 'frame-001.png', blob: new Blob([new Uint8Array([137, 80, 78, 71, 0, 255])]) },
      { name: 'empty', blob: new Blob([]) },
    ];
    const archive = await zip(files);
    expect(archive.type).toBe('application/zip');
    const read = entries(new Uint8Array(await archive.arrayBuffer()));
    expect(read.map((entry) => entry.name)).toEqual(files.map((file) => file.name));
    for (const [i, file] of files.entries()) {
      expect([...(read[i]?.data ?? [])]).toEqual([
        ...new Uint8Array(await file.blob.arrayBuffer()),
      ]);
    }
  });
});
