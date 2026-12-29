"use strict";
/*
 * Checks an uploaded image without decoding it: its real type (from the bytes, not the name),
 * its size in pixels, and strips what it says about where and when it was taken (EXIF, GPS,
 * XMP, comments). Used for the photos and logos team managers upload (managers.js).
 *
 * JPEG: APP1–APP15 (except APP14, which some JPEGs need for their colours) and comments are
 * dropped. PNG: text and EXIF chunks are dropped. WebP: EXIF and XMP chunks are dropped and the
 * header flags fixed. The picture data itself is copied unchanged.
 */
const { UserError } = require("./util.js");

const bad = (message) => new UserError("BAD_IMAGE", message, 400);

function typeOf(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return "png";
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

// ---------------------------------------------------------------- JPEG
function jpeg(b) {
  const out = [b.subarray(0, 2)];
  let i = 2;
  let size = null;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) throw bad("This JPEG file is damaged.");
    const marker = b[i + 1];
    if (marker === 0xff) { i += 1; continue; } // fill byte
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) throw bad("This JPEG file is damaged.");
    const seg = b.subarray(i, i + 2 + len);
    // SOF0–SOF15 (not DHT C4, JPG C8, DAC CC) carry the picture size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && len >= 7) {
      size = { height: seg.readUInt16BE(5), width: seg.readUInt16BE(7) };
    }
    const metadata = (marker >= 0xe1 && marker <= 0xef && marker !== 0xee) || marker === 0xfe;
    if (!metadata) out.push(seg);
    i += 2 + len;
    if (marker === 0xda) { out.push(b.subarray(i)); break; } // start of scan: the rest is picture data
  }
  if (!size) throw bad("This JPEG file is damaged.");
  return { data: Buffer.concat(out), ...size };
}

// ---------------------------------------------------------------- PNG
const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);
function png(b) {
  const out = [b.subarray(0, 8)];
  let i = 8;
  let size = null;
  let ended = false;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i);
    const type = b.toString("ascii", i + 4, i + 8);
    if (i + 12 + len > b.length) throw bad("This PNG file is damaged.");
    if (type === "IHDR") size = { width: b.readUInt32BE(i + 8), height: b.readUInt32BE(i + 12) };
    if (!PNG_DROP.has(type)) out.push(b.subarray(i, i + 12 + len));
    i += 12 + len;
    if (type === "IEND") { ended = true; break; }
  }
  if (!size || !ended) throw bad("This PNG file is damaged.");
  return { data: Buffer.concat(out), ...size };
}

// ---------------------------------------------------------------- WebP
function webp(b) {
  const chunks = [];
  let i = 12;
  let size = null;
  let vp8x = null;
  while (i + 8 <= b.length) {
    const type = b.toString("ascii", i, i + 4);
    const len = b.readUInt32LE(i + 4);
    const end = i + 8 + len + (len % 2);
    if (i + 8 + len > b.length) throw bad("This WebP file is damaged.");
    const chunk = Buffer.from(b.subarray(i, Math.min(end, b.length)));
    const body = chunk.subarray(8);
    if (type === "VP8X" && len >= 10) {
      vp8x = chunk;
      size = { width: 1 + body.readUIntLE(4, 3), height: 1 + body.readUIntLE(7, 3) };
    } else if (type === "VP8 " && len >= 10 && !size) {
      size = { width: body.readUInt16LE(6) & 0x3fff, height: body.readUInt16LE(8) & 0x3fff };
    } else if (type === "VP8L" && len >= 5 && !size) {
      const bits = body.readUInt32LE(1);
      size = { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (type !== "EXIF" && type !== "XMP ") chunks.push(chunk);
    i = end;
  }
  if (!size) throw bad("This WebP file is damaged.");
  if (vp8x) vp8x[8] &= ~(0x08 | 0x04); // the EXIF and XMP flags
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "ascii");
  return { data: Buffer.concat([head, body]), ...size };
}

/**
 * Checks and cleans an image. Returns { type: "jpg" | "png" | "webp", data, width, height }, or
 * throws a BAD_IMAGE error with a plain message.
 */
function cleanImage(buffer, { maxSide = 4096 } = {}) {
  const type = typeOf(buffer);
  if (!type) throw bad("Use a JPEG, PNG or WebP image.");
  const r = type === "jpg" ? jpeg(buffer) : type === "png" ? png(buffer) : webp(buffer);
  if (!r.width || !r.height) throw bad("This image file is damaged.");
  if (r.width > maxSide || r.height > maxSide) throw bad(`Use an image up to ${maxSide} pixels on each side.`);
  return { type, ...r };
}

module.exports = { cleanImage, typeOf };
