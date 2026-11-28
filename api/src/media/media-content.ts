import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
export type UploadPurpose = 'PROMOTIONAL' | 'RESULT' | 'LEGAL_DOCUMENT' | 'CONSENT_PROOF' | 'AVATAR' | 'REVIEW_PHOTO';
const IMAGE_LIMIT = 8 * 1024 * 1024, DOCUMENT_LIMIT = 10 * 1024 * 1024;
function invalid(): never { throw new BadRequestException('Unsupported or malformed media content'); }
function dimensions(width: number, height: number) {
  if (!width || !height || width > 12000 || height > 12000 || width * height > 24000000) invalid();
  return { width, height };
}
const crcTable = Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ value >>> 1 : value >>> 1;
  return value >>> 0;
});
function crc(bytes: Buffer) { let value = 0xffffffff; for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ value >>> 8; return (value ^ 0xffffffff) >>> 0; }
function png(bytes: Buffer) {
  let offset = 8, width = 0, height = 0, depth = 0, color = -1, interlace = 0, palette = false, ended = false, dataEnded = false;
  const compressed: Buffer[] = [];
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) invalid();
    const length = bytes.readUInt32BE(offset), type = bytes.toString('latin1', offset + 4, offset + 8), end = offset + 12 + length;
    if (end > bytes.length || !/^[A-Za-z]{4}$/.test(type) || crc(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) invalid();
    const data = bytes.subarray(offset + 8, end - 4);
    if (offset === 8 && type !== 'IHDR') invalid();
    if (type === 'IHDR') {
      if (offset !== 8 || length !== 13) invalid();
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); dimensions(width, height); depth = data[8]; color = data[9]; interlace = data[12];
      const validDepths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
      if (!validDepths[color]?.includes(depth) || data[10] !== 0 || data[11] !== 0 || interlace > 1) invalid();
    } else if (type === 'PLTE') { if (palette || compressed.length || !length || length % 3 || length > 768) invalid(); palette = true; }
    else if (type === 'IDAT') { if (dataEnded || (color === 3 && !palette)) invalid(); compressed.push(data); }
    else if (type === 'IEND') { if (length || !compressed.length || end !== bytes.length) invalid(); ended = true; break; }
    else { if (type === 'acTL' || type[0] === type[0].toUpperCase()) invalid(); if (compressed.length) dataEnded = true; }
    offset = end;
  }
  if (!ended) invalid();
  const channels: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }, passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
  const rows = passes.map(([x, y, dx, dy]) => { const w = Math.max(0, Math.ceil((width - x) / dx)), h = Math.max(0, Math.ceil((height - y) / dy)); return { count: w ? h : 0, length: 1 + Math.ceil(w * channels[color] * depth / 8) }; });
  const expected = rows.reduce((sum, row) => sum + row.count * row.length, 0);
  if (!expected || expected > 100 * 1024 * 1024) invalid();
  let decoded: Buffer;
  try {
    const input = Buffer.concat(compressed);
    // Node's info result exposes consumed compressed bytes; decoded length
    // alone would accept arbitrary trailing bytes after the first zlib stream.
    const inflated = inflateSync(input, { maxOutputLength: expected, info: true }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
    if (inflated.engine.bytesWritten !== input.length) invalid();
    decoded = inflated.buffer;
  } catch { invalid(); }
  if (decoded.length !== expected) invalid();
  let cursor = 0; for (const row of rows) for (let n = 0; n < row.count; n++) { if (decoded[cursor] > 4) invalid(); cursor += row.length; }
  return dimensions(width, height);
}
function jpeg(bytes: Buffer) {
  let offset = 2, frame: { width: number; height: number } | undefined, scans = 0, quantization = false, huffman = false;
  const components = new Set<number>();
  while (offset < bytes.length) {
    if (bytes[offset++] !== 255) invalid();
    while (offset < bytes.length && bytes[offset] === 255) offset++;
    if (offset >= bytes.length) invalid(); const marker = bytes[offset++];
    if (marker === 0xd9) { if (!frame || !scans || !quantization || !huffman || offset !== bytes.length) invalid(); return frame; }
    if (marker === 0 || marker === 0xd8 || marker >= 0xd0 && marker <= 0xd7 || offset + 2 > bytes.length) invalid();
    const length = bytes.readUInt16BE(offset), end = offset + length;
    if (length < 2 || end > bytes.length) invalid();
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (frame || length < 11 || bytes[offset + 2] !== 8 || length !== 8 + 3 * bytes[offset + 7]) invalid();
      if (bytes[offset + 7] < 1 || bytes[offset + 7] > 4) invalid();
      for (let n = 0; n < bytes[offset + 7]; n++) {
        const component = bytes[offset + 8 + 3 * n];
        if (components.has(component)) invalid(); components.add(component);
      }
      frame = dimensions(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3));
    } else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) invalid();
    if (marker === 0xdb) { if (length < 67) invalid(); quantization = true; }
    if (marker === 0xc4) { if (length < 19) invalid(); huffman = true; }
    offset = end;
    if (marker === 0xda) {
      const count = bytes[end - length + 2];
      if (!frame || !count || count > components.size || length !== 6 + 2 * count) invalid();
      const selected = new Set<number>();
      for (let n = 0; n < count; n++) {
        const component = bytes[end - length + 3 + 2 * n];
        if (!components.has(component) || selected.has(component)) invalid(); selected.add(component);
      }
      scans++;
      // Entropy-coded bytes escape FF as FF00; restart markers stay in scan.
      let boundary = false;
      while (offset < bytes.length) {
        if (bytes[offset] !== 255) { offset++; continue; }
        const next = bytes[offset + 1];
        if (next === 0 || next >= 0xd0 && next <= 0xd7) { offset += 2; continue; }
        boundary = true; break;
      }
      if (!boundary) invalid();
    }
  }
  invalid();
}
function webp(bytes: Buffer) {
  if (bytes.length < 20 || bytes.readUInt32LE(4) + 8 !== bytes.length) invalid();
  let offset = 12, frame: { width: number; height: number } | undefined, extended: { width: number; height: number } | undefined;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) invalid();
    const type = bytes.toString('latin1', offset, offset + 4), length = bytes.readUInt32LE(offset + 4), start = offset + 8, end = start + length;
    if (end > bytes.length || end + (length & 1) > bytes.length) invalid();
    if (type === 'ANIM' || type === 'ANMF') invalid();
    if (type === 'VP8X') {
      if (extended || offset !== 12 || length !== 10 || bytes[start] & 2) invalid();
      extended = dimensions(bytes.readUIntLE(start + 4, 3) + 1, bytes.readUIntLE(start + 7, 3) + 1);
    } else if (type === 'VP8 ') {
      if (frame || length < 10 || bytes[start] & 1 || bytes.toString('hex', start + 3, start + 6) !== '9d012a') invalid();
      frame = dimensions(bytes.readUInt16LE(start + 6) & 0x3fff, bytes.readUInt16LE(start + 8) & 0x3fff);
    } else if (type === 'VP8L') {
      if (frame || length < 5 || bytes[start] !== 0x2f) invalid(); const bits = bytes.readUInt32LE(start + 1);
      if (bits >>> 29) invalid(); frame = dimensions((bits & 0x3fff) + 1, (bits >>> 14 & 0x3fff) + 1);
    }
    offset = end + (length & 1);
  }
  if (!frame || extended && (frame.width !== extended.width || frame.height !== extended.height)) invalid();
  return frame;
}
// Structural validation and bounded PNG inflation; this is not a malware scan
// or a full JPEG/WebP pixel decoder. Documents/proof are always private and
// served as attachments by the delivery layer, never anonymous executable URLs.
export function inspectMediaContent(bytes: Buffer, declaredMime: string, purpose: UploadPurpose) {
  if (!['PROMOTIONAL', 'RESULT', 'LEGAL_DOCUMENT', 'CONSENT_PROOF', 'AVATAR', 'REVIEW_PHOTO'].includes(purpose) || !Buffer.isBuffer(bytes) || !bytes.length) invalid();
  if (bytes.length > (purpose === 'LEGAL_DOCUMENT' || purpose === 'CONSENT_PROOF' ? DOCUMENT_LIMIT : IMAGE_LIMIT)) throw new PayloadTooLargeException('Media file exceeds size limit');
  let mimeType: string, size: { width: number; height: number } | undefined;
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') { mimeType = 'image/png'; size = png(bytes); }
  else if (bytes[0] === 255 && bytes[1] === 216) { mimeType = 'image/jpeg'; size = jpeg(bytes); }
  else if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') { mimeType = 'image/webp'; size = webp(bytes); }
  else if (/^%PDF-(?:1\.[0-7]|2\.0)(?:\r|\n)/.test(bytes.toString('latin1', 0, 12)) && /%%EOF\s*$/.test(bytes.subarray(-1024).toString('latin1'))) mimeType = 'application/pdf';
  else invalid();
  if (declaredMime !== mimeType || mimeType === 'application/pdf' && !['LEGAL_DOCUMENT', 'CONSENT_PROOF'].includes(purpose)) invalid();
  return { mimeType, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), ...(size ?? {}) };
}
