/**
 * SKETCH3D — Uncompressed PKZIP Archive Builder
 * ==============================================
 * Pure-JS zero-dependency uncompressed ZIP writer shared across .3MF and .gcode.3mf exporters.
 */

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c;
}

/**
 * Computes IEEE 802.3 CRC-32 checksum over raw bytes.
 * @param {Uint8Array} bytes
 * @returns {number}
 */
export function computeCRC32(bytes) {
  let crc = 0 ^ (-1);
  for (let i = 0; i < bytes.length; i++) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xff];
  }
  return (crc ^ (-1)) >>> 0;
}

/**
 * Builds a valid uncompressed PKZIP ArrayBuffer from an array of file entries.
 * @param {Array<{name: string, data: string|Uint8Array}>} files
 * @returns {ArrayBuffer}
 */
export function buildZipBuffer(files) {
  const enc = new TextEncoder();
  const entries = files.map(f => {
    const nameBytes = enc.encode(f.name);
    const dataBytes = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    return { nameBytes, dataBytes, crc: computeCRC32(dataBytes) };
  });

  let localSize = 0;
  let cdSize = 0;
  entries.forEach(e => {
    localSize += 30 + e.nameBytes.length + e.dataBytes.length;
    cdSize += 46 + e.nameBytes.length;
  });

  const buffer = new ArrayBuffer(localSize + cdSize + 22);
  const view = new DataView(buffer);
  const u8 = new Uint8Array(buffer);
  let offset = 0;
  const localOffsets = [];

  entries.forEach(e => {
    localOffsets.push(offset);
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 0x0800, true);
    view.setUint16(offset + 8, 0, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, 0, true);
    view.setUint32(offset + 14, e.crc, true);
    view.setUint32(offset + 18, e.dataBytes.length, true);
    view.setUint32(offset + 22, e.dataBytes.length, true);
    view.setUint16(offset + 26, e.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);
    offset += 30;
    u8.set(e.nameBytes, offset);
    offset += e.nameBytes.length;
    u8.set(e.dataBytes, offset);
    offset += e.dataBytes.length;
  });

  const cdOffset = offset;
  entries.forEach((e, idx) => {
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, 0, true);
    view.setUint16(offset + 14, 0, true);
    view.setUint32(offset + 16, e.crc, true);
    view.setUint32(offset + 20, e.dataBytes.length, true);
    view.setUint32(offset + 24, e.dataBytes.length, true);
    view.setUint16(offset + 28, e.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true);
    view.setUint16(offset + 32, 0, true);
    view.setUint16(offset + 34, 0, true);
    view.setUint16(offset + 36, 0, true);
    view.setUint32(offset + 38, 0, true);
    view.setUint32(offset + 42, localOffsets[idx], true);
    offset += 46;
    u8.set(e.nameBytes, offset);
    offset += e.nameBytes.length;
  });

  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, entries.length, true);
  view.setUint16(offset + 10, entries.length, true);
  view.setUint32(offset + 12, cdSize, true);
  view.setUint32(offset + 16, cdOffset, true);
  view.setUint16(offset + 20, 0, true);
  return buffer;
}
