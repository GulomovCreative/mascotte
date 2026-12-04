import { describe, expect, it } from 'vitest';
import { crc32, zip } from '../src/files/zip.ts';

/**
 * The entries of a stored ZIP, read through its central directory, each checked against its local
 * header, with its flags.
 */
function entries(bytes: Uint8Array): { name: string; data: Uint8Array; flags: number }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  expect(view.getUint16(end + 8, true)).toBe(count);
  const directory = view.getUint32(end + 16, true);
  // The central directory runs from its offset to the end record.
  expect(view.getUint32(end + 12, true)).toBe(end - directory);
  let at = directory;
  const found: { name: string; data: Uint8Array; flags: number }[] = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const flags = view.getUint16(at + 8, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const local = view.getUint32(at + 42, true);
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    expect(view.getUint16(local + 6, true)).toBe(flags);
    // Stored: method 0, both sizes the data's.
    expect(view.getUint16(at + 10, true)).toBe(0);
    expect(view.getUint16(local + 8, true)).toBe(0);
    expect(view.getUint32(at + 20, true)).toBe(size);
    expect(view.getUint32(local + 14, true)).toBe(crc);
    expect(view.getUint32(local + 18, true)).toBe(view.getUint32(at + 20, true));
    expect(view.getUint32(local + 22, true)).toBe(size);
    expect(view.getUint16(local + 26, true)).toBe(nameLength);
    const start = local + 30 + nameLength;
    const data = bytes.subarray(start, start + size);
    expect(crc32(data)).toBe(crc);
    found.push({ name, data, flags });
    at += 46 + nameLength;
  }
  expect(at).toBe(end);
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

  it('marks names as UTF-8, so a name beyond ASCII reads back', async () => {
    const name = 'кадры/frame-ü-000.svg';
    const [entry] = entries(
      new Uint8Array(await (await zip([{ name, blob: new Blob(['x']) }])).arrayBuffer()),
    );
    expect(entry?.name).toBe(name);
    expect((entry?.flags ?? 0) & 0x0800).toBe(0x0800);
  });

  it('refuses a name longer than 65535 bytes', async () => {
    await expect(zip([{ name: 'a'.repeat(0x10000), blob: new Blob([]) }])).rejects.toThrow(
      /at most 65535 bytes, not 65536/,
    );
  });
});
