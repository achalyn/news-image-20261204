// THE WORLD IN ONE DAY — Friday 4 December 2026
// make.fun news-image entry. Node 22 stdlib only. Own PNG encoder, own fonts.
// Run: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as crypto from 'node:crypto';

// ---------------------------------------------------------------- PNG encoder
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0; // filter: none
    rgba.copy(raw, y * (1 + w * 4) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- Canvas
const W = 1024, H = 1024;
const px = Buffer.alloc(W * H * 4);
function rgb(r, g, b) { return (r << 16) | (g << 8) | b; }
function setPixel(x, y, c, a = 255) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  px[i] = (c >> 16) & 255; px[i + 1] = (c >> 8) & 255; px[i + 2] = c & 255; px[i + 3] = a;
}
function fillRect(x, y, w, h, c) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  const x1 = Math.min(W, x + w), y1 = Math.min(H, y + h);
  for (let yy = y0; yy < y1; yy++) {
    let i = (yy * W + x0) * 4;
    for (let xx = x0; xx < x1; xx++) {
      px[i] = (c >> 16) & 255; px[i + 1] = (c >> 8) & 255; px[i + 2] = c & 255; px[i + 3] = 255;
      i += 4;
    }
  }
}
function fillCircle(cx, cy, r, c) {
  cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) setPixel(x, y, c);
    }
  }
}
function drawLine(x0, y0, x1, y1, c, th = 1) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy, x = x0, y = y0;
  for (let n = 0; n < 4000; n++) {
    fillRect(x - Math.floor(th / 2), y - Math.floor(th / 2), th, th, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
}
function fillTriangle(x0, y0, x1, y1, x2, y2, c) {
  const minY = Math.max(0, Math.ceil(Math.min(y0, y1, y2)));
  const maxY = Math.min(H - 1, Math.floor(Math.max(y0, y1, y2)));
  const d = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
  if (d === 0) return;
  for (let y = minY; y <= maxY; y++) {
    const minX = Math.max(0, Math.ceil(Math.min(x0, x1, x2)));
    const maxX = Math.min(W - 1, Math.floor(Math.max(x0, x1, x2)));
    for (let x = minX; x <= maxX; x++) {
      const a = ((y1 - y2) * (x - x2) + (x2 - x1) * (y - y2)) / d;
      const b = ((y2 - y0) * (x - x2) + (x0 - x2) * (y - y2)) / d;
      const cc = 1 - a - b;
      if (a >= 0 && b >= 0 && cc >= 0) setPixel(x, y, c);
    }
  }
}

// ---------------------------------------------------------------- Body font (5x7 bitmap)
// Each glyph: 7 rows, 5 bits each (MSB = left column).
const BODY = {
  'A': [14, 17, 17, 31, 17, 17, 17], 'B': [30, 17, 17, 30, 17, 17, 30],
  'C': [14, 17, 16, 16, 16, 17, 14], 'D': [30, 17, 17, 17, 17, 17, 30],
  'E': [31, 16, 16, 30, 16, 16, 31], 'F': [31, 16, 16, 30, 16, 16, 16],
  'G': [14, 17, 16, 23, 17, 17, 15], 'H': [17, 17, 17, 31, 17, 17, 17],
  'I': [14, 4, 4, 4, 4, 4, 14], 'J': [7, 2, 2, 2, 2, 18, 12],
  'K': [17, 18, 20, 24, 20, 18, 17], 'L': [16, 16, 16, 16, 16, 16, 31],
  'M': [17, 27, 21, 21, 17, 17, 17], 'N': [17, 25, 21, 19, 17, 17, 17],
  'O': [14, 17, 17, 17, 17, 17, 14], 'P': [30, 17, 17, 30, 16, 16, 16],
  'Q': [14, 17, 17, 17, 21, 18, 13], 'R': [30, 17, 17, 30, 20, 18, 17],
  'S': [15, 16, 16, 14, 1, 1, 30], 'T': [31, 4, 4, 4, 4, 4, 4],
  'U': [17, 17, 17, 17, 17, 17, 14], 'V': [17, 17, 17, 17, 17, 10, 4],
  'W': [17, 17, 17, 21, 21, 27, 17], 'X': [17, 17, 10, 4, 10, 17, 17],
  'Y': [17, 17, 10, 4, 4, 4, 4], 'Z': [31, 1, 2, 4, 8, 16, 31],
  'a': [0, 0, 14, 1, 15, 17, 15], 'b': [16, 16, 30, 17, 17, 17, 30],
  'c': [0, 0, 14, 16, 16, 17, 14], 'd': [1, 1, 15, 17, 17, 17, 15],
  'e': [0, 0, 14, 17, 31, 16, 14], 'f': [6, 9, 8, 30, 8, 8, 8],
  'g': [0, 15, 17, 17, 15, 1, 14], 'h': [16, 16, 30, 17, 17, 17, 17],
  'i': [0, 4, 0, 12, 4, 4, 14], 'j': [0, 2, 0, 6, 2, 2, 18],
  'k': [16, 16, 18, 20, 24, 20, 18], 'l': [12, 4, 4, 4, 4, 4, 14],
  'm': [0, 0, 26, 21, 21, 21, 21], 'n': [0, 0, 30, 17, 17, 17, 17],
  'o': [0, 0, 14, 17, 17, 17, 14], 'p': [0, 30, 17, 17, 30, 16, 16],
  'q': [0, 15, 17, 17, 15, 1, 1], 'r': [0, 0, 22, 20, 16, 16, 16],
  's': [0, 0, 15, 16, 14, 1, 30], 't': [8, 8, 30, 8, 8, 8, 7],
  'u': [0, 0, 17, 17, 17, 17, 15], 'v': [0, 0, 17, 17, 17, 10, 4],
  'w': [0, 0, 17, 17, 21, 21, 10], 'x': [0, 0, 17, 10, 4, 10, 17],
  'y': [0, 0, 17, 17, 15, 1, 14], 'z': [0, 0, 31, 2, 4, 8, 31],
  '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 6, 8, 16, 31], '3': [31, 2, 4, 6, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14], '9': [14, 17, 17, 15, 1, 2, 12],
  '.': [0, 0, 0, 0, 0, 12, 12], ',': [0, 0, 0, 0, 12, 4, 8],
  ':': [0, 12, 0, 0, 0, 12, 0], ';': [0, 12, 0, 0, 12, 4, 8],
  '!': [4, 4, 4, 4, 4, 0, 4], '?': [14, 17, 1, 6, 4, 0, 4],
  "'": [4, 4, 8, 0, 0, 0, 0], '"': [10, 10, 10, 0, 0, 0, 0],
  '-': [0, 0, 0, 14, 0, 0, 0], '—': [0, 0, 0, 31, 0, 0, 0],
  '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8],
  '/': [1, 1, 2, 4, 8, 16, 16], '&': [12, 18, 20, 8, 21, 18, 13],
  '%': [17, 18, 2, 4, 8, 19, 17], '$': [4, 15, 20, 14, 5, 30, 4],
  '#': [10, 10, 31, 10, 31, 10, 10], '@': [14, 17, 23, 21, 23, 16, 14],
  '+': [0, 4, 4, 31, 4, 4, 0], '=': [0, 0, 31, 0, 31, 0, 0],
  '*': [0, 4, 21, 14, 21, 4, 0], '×': [0, 17, 10, 4, 10, 17, 0],
  '°': [14, 17, 17, 14, 0, 0, 0], '·': [0, 0, 0, 12, 12, 0, 0],
  '_': [0, 0, 0, 0, 0, 0, 31], '<': [2, 4, 8, 16, 8, 4, 2],
  '>': [8, 4, 2, 1, 2, 4, 8], '•': [0, 0, 12, 12, 12, 0, 0],
  '€': [14, 17, 16, 30, 16, 17, 14], ' ': [0, 0, 0, 0, 0, 0, 0],
};
function bodyCharWidth(ch, scale) { return (ch === ' ' ? 3 : 6) * scale; }
function bodyTextWidth(s, scale = 1) {
  let w = 0;
  for (const ch of s) w += bodyCharWidth(ch, scale);
  return w - scale; // no trailing advance
}
function drawBodyChar(ch, x, y, c, scale = 1) {
  const g = BODY[ch];
  if (g === undefined) throw new Error('body font missing glyph: ' + JSON.stringify(ch));
  for (let r = 0; r < 7; r++) {
    for (let col = 0; col < 5; col++) {
      if (g[r] & (1 << (4 - col))) fillRect(x + col * scale, y + r * scale, scale, scale, c);
    }
  }
}
function drawBodyText(s, x, y, c, scale = 1) {
  let cx = x;
  for (const ch of s) { drawBodyChar(ch, cx, y, c, scale); cx += bodyCharWidth(ch, scale); }
  return cx;
}
// Greedy word wrap for the body font. Returns lines that fit maxW px.
function wrapBody(s, maxW, scale = 1) {
  const words = s.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const trial = cur ? cur + ' ' + w : w;
    if (bodyTextWidth(trial, scale) <= maxW || !cur) cur = trial;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---------------------------------------------------------------- Serif font (9x12 grid, rect-based)
// Each glyph: list of [x, y, w, h] rects. Cap height rows 0-10, feet row 11.
// Lowercase x-height rows 4-10; descenders reach row 11.
const SERIF = {
  'A': [[3,0,3,2],[2,2,2,2],[5,2,2,2],[1,4,2,7],[6,4,2,7],[1,6,7,2],[0,11,3,1],[6,11,3,1]],
  'B': [[0,0,2,11],[0,0,6,2],[0,5,6,2],[0,9,6,2],[6,1,2,3],[6,6,2,3],[0,11,8,1]],
  'C': [[2,0,6,2],[0,2,2,7],[6,1,2,2],[6,8,2,2],[2,9,6,2],[1,1,2,1],[1,8,2,1]],
  'D': [[0,0,2,11],[0,0,6,2],[0,9,6,2],[6,1,2,3],[7,3,2,4],[6,7,2,2],[0,11,8,1]],
  'E': [[0,0,2,11],[0,0,8,2],[0,5,6,2],[0,9,8,2],[0,11,8,1]],
  'F': [[0,0,2,11],[0,0,8,2],[0,5,6,2],[0,11,3,1]],
  'G': [[2,0,6,2],[0,2,2,7],[1,9,2,1],[2,9,6,2],[6,5,2,5],[4,5,4,2],[6,1,2,2]],
  'H': [[0,0,2,11],[7,0,2,11],[0,5,9,2],[0,11,3,1],[6,11,3,1]],
  'I': [[1,0,7,2],[3,2,3,9],[1,11,7,1]],
  'J': [[6,0,2,9],[4,9,4,2],[1,8,3,2],[0,6,2,2],[2,11,5,1]],
  'K': [[0,0,2,11],[7,0,2,2],[5,2,2,2],[3,4,2,2],[2,6,2,2],[4,7,2,2],[6,9,2,2],[0,11,3,1],[6,11,3,1]],
  'L': [[0,0,2,11],[0,9,8,2],[0,11,9,1]],
  'M': [[0,0,2,11],[7,0,2,11],[0,0,9,2],[2,2,2,3],[5,2,2,3],[3,5,3,2],[0,11,3,1],[6,11,3,1]],
  'N': [[0,0,2,11],[7,0,2,11],[0,0,9,2],[2,2,2,2],[4,4,2,2],[5,6,2,2],[0,11,3,1],[6,11,3,1]],
  'O': [[2,0,5,2],[0,2,2,7],[7,2,2,7],[2,9,5,2],[1,1,2,2],[6,1,2,2],[1,8,2,2],[6,8,2,2]],
  'P': [[0,0,2,11],[0,0,6,2],[0,5,6,2],[6,1,2,4],[0,11,3,1]],
  'Q': [[2,0,5,2],[0,2,2,7],[7,2,2,7],[2,9,5,2],[1,1,2,2],[6,1,2,2],[1,8,2,2],[6,8,2,2],[5,7,3,2],[6,9,3,2]],
  'R': [[0,0,2,11],[0,0,6,2],[0,5,6,2],[6,1,2,4],[3,6,2,2],[5,8,2,2],[6,9,2,2],[0,11,3,1],[6,11,3,1]],
  'S': [[2,0,6,2],[0,1,2,3],[1,4,2,2],[2,5,5,2],[6,7,2,3],[2,9,6,2],[0,8,2,2],[6,1,2,2]],
  'T': [[0,0,9,2],[3,2,3,9],[2,11,5,1]],
  'U': [[0,0,2,9],[7,0,2,9],[0,9,9,2],[1,8,2,2],[6,8,2,2],[0,11,3,1],[6,11,3,1]],
  'V': [[0,0,2,6],[1,5,2,3],[3,8,3,2],[6,5,2,3],[7,0,2,6],[2,10,2,1],[5,10,2,1]],
  'W': [[0,0,2,9],[7,0,2,9],[2,6,2,3],[5,6,2,3],[3,8,3,2],[0,9,9,2],[0,11,3,1],[6,11,3,1]],
  'X': [[0,0,2,3],[2,3,2,2],[5,3,2,2],[7,0,2,3],[0,8,2,3],[2,7,2,2],[5,7,2,2],[7,8,2,3],[3,5,3,2],[0,11,3,1],[6,11,3,1]],
  'Y': [[0,0,2,4],[1,4,2,2],[3,6,3,2],[5,4,2,2],[7,0,2,4],[3,8,3,3],[2,11,5,1]],
  'Z': [[0,0,9,2],[7,1,2,2],[5,3,2,2],[3,5,3,2],[1,7,2,2],[0,9,9,2],[0,11,9,1]],
  'a': [[2,4,5,2],[0,6,2,4],[2,9,5,2],[7,4,2,7],[1,5,2,1],[6,5,2,1],[6,11,3,1]],
  'b': [[0,0,2,11],[0,4,6,2],[0,9,6,2],[6,5,2,4],[0,11,3,1]],
  'c': [[2,4,5,2],[0,6,2,4],[6,5,2,2],[6,8,2,2],[2,9,5,2],[1,5,2,1],[1,8,2,1]],
  'd': [[7,0,2,11],[2,4,5,2],[0,6,2,4],[2,9,5,2],[1,5,2,1],[6,5,2,1],[6,11,3,1]],
  'e': [[2,4,5,2],[0,5,2,4],[0,6,7,2],[2,9,5,2],[6,8,2,1],[1,8,2,1]],
  'f': [[3,0,3,2],[2,1,2,2],[2,2,2,9],[0,4,6,2],[1,11,4,1]],
  'g': [[2,4,5,2],[0,6,2,4],[2,9,5,2],[7,5,2,5],[5,10,3,2],[3,11,3,1]],
  'h': [[0,0,2,11],[0,4,7,2],[7,5,2,6],[0,11,3,1],[6,11,3,1]],
  'i': [[3,1,3,2],[3,4,3,7],[2,11,5,1]],
  'j': [[5,1,3,2],[5,4,3,6],[2,9,4,2],[1,11,3,1]],
  'k': [[0,0,2,11],[7,4,2,2],[5,6,2,2],[3,7,2,2],[4,8,2,2],[6,9,2,2],[0,11,3,1],[6,11,3,1]],
  'l': [[3,0,3,11],[2,11,5,1]],
  'm': [[0,4,2,7],[0,4,9,2],[4,6,2,5],[7,6,2,5],[0,11,3,1],[6,11,3,1]],
  'n': [[0,4,2,7],[0,4,7,2],[7,5,2,6],[0,11,3,1],[6,11,3,1]],
  'o': [[2,4,5,2],[0,6,2,4],[7,6,2,4],[2,9,5,2],[1,5,2,1],[6,5,2,1],[1,8,2,1],[6,8,2,1]],
  'p': [[0,4,2,8],[0,4,6,2],[0,9,6,2],[6,5,2,4],[0,11,3,1]],
  'q': [[7,4,2,8],[2,4,5,2],[0,6,2,4],[2,9,5,2],[1,5,2,1],[6,5,2,1],[6,11,3,1]],
  'r': [[0,4,2,7],[0,4,6,2],[5,5,2,2],[0,11,3,1]],
  's': [[2,4,6,2],[0,5,2,2],[1,6,2,2],[2,7,5,1],[6,8,2,2],[2,9,6,2],[6,5,2,1],[0,8,2,1]],
  't': [[3,0,3,2],[3,2,3,9],[0,6,7,2],[2,11,4,1]],
  'u': [[0,4,2,6],[7,4,2,6],[0,9,7,2],[1,8,2,1],[6,8,2,1],[0,11,3,1],[6,11,3,1]],
  'v': [[0,4,2,4],[1,8,2,2],[3,9,3,1],[5,8,2,2],[7,4,2,4]],
  'w': [[0,4,2,6],[1,8,2,2],[3,9,3,1],[5,8,2,2],[7,4,2,6],[0,11,3,1],[6,11,3,1]],
  'x': [[0,4,2,3],[2,6,2,2],[5,6,2,2],[7,4,2,3],[0,8,2,3],[2,8,2,2],[5,8,2,2],[7,8,2,3],[3,7,3,1]],
  'y': [[0,4,2,4],[1,8,2,2],[3,9,3,1],[5,8,2,2],[7,4,2,4],[5,10,3,2],[3,11,3,1]],
  'z': [[0,4,9,2],[6,5,2,2],[3,7,3,1],[1,8,2,2],[0,9,9,2],[0,11,9,1]],
  '0': [[2,0,5,2],[0,2,2,7],[7,2,2,7],[2,9,5,2],[1,1,2,2],[6,1,2,2],[1,8,2,2],[6,8,2,2]],
  '1': [[3,0,3,2],[5,1,2,2],[4,3,3,8],[2,11,6,1]],
  '2': [[2,0,5,2],[6,1,2,3],[5,4,2,2],[3,6,3,2],[1,8,2,1],[0,9,9,2],[0,11,9,1]],
  '3': [[0,0,7,2],[6,1,2,3],[2,4,5,2],[6,6,2,3],[0,9,7,2],[0,11,8,1]],
  '4': [[5,0,2,6],[3,2,2,3],[1,4,2,3],[0,6,9,2],[5,7,2,4],[4,11,4,1]],
  '5': [[0,0,8,2],[0,1,2,4],[0,5,6,2],[6,6,2,3],[2,9,5,2],[1,8,2,1],[0,11,7,1]],
  '6': [[2,0,5,2],[0,2,2,7],[1,8,2,1],[2,9,5,2],[6,6,2,3],[0,5,7,2],[1,4,2,2]],
  '7': [[0,0,9,2],[6,2,2,3],[4,5,2,3],[2,8,2,3],[1,11,4,1]],
  '8': [[2,0,5,2],[0,2,2,3],[7,2,2,3],[2,4,5,2],[0,6,2,3],[7,6,2,3],[2,9,5,2],[1,8,2,1],[6,8,2,1]],
  '9': [[2,0,5,2],[0,2,2,3],[7,2,2,7],[2,4,5,2],[6,5,2,2],[2,9,5,2],[6,8,2,1],[4,11,3,1]],
  '.': [[3,9,3,2]], ',': [[3,9,3,2],[2,11,3,1]],
  ':': [[3,2,3,2],[3,8,3,2]], ';': [[3,2,3,2],[3,8,3,2],[2,11,3,1]],
  '!': [[3,0,3,7],[3,9,3,2]],
  '?': [[2,0,5,2],[6,1,2,2],[6,3,2,2],[4,5,2,2],[3,7,3,1],[3,9,3,2]],
  "'": [[3,0,3,3]], '"': [[2,0,2,3],[5,0,2,3]],
  '-': [[1,6,7,2]], '—': [[0,6,9,2]],
  '(': [[4,0,2,2],[2,2,2,3],[1,4,2,4],[2,8,2,2],[4,10,2,1]],
  ')': [[2,0,2,2],[4,2,2,3],[5,4,2,4],[4,8,2,2],[2,10,2,1]],
  '/': [[7,0,2,3],[5,3,2,3],[3,6,2,3],[1,9,2,2]],
  '%': [[1,0,3,3],[6,8,3,3],[7,1,2,3],[5,4,2,3],[3,7,2,3]],
  '$': [[3,0,3,11],[1,1,7,2],[0,4,2,3],[1,6,6,2],[6,8,2,2],[1,9,7,2]],
  '#': [[2,0,2,11],[6,0,2,11],[0,3,9,2],[0,7,9,2]],
  '+': [[3,2,3,7],[1,5,7,2]], '=': [[0,4,9,2],[0,8,9,2]],
  '·': [[3,5,3,3]], '°': [[2,0,5,2],[0,2,2,3],[7,2,2,3],[2,4,5,2]],
  '×': [[0,0,2,3],[2,3,2,2],[5,3,2,2],[7,0,2,3],[0,8,2,3],[2,7,2,2],[5,7,2,2],[7,8,2,3],[3,5,3,2]],
  ' ': [],
};
const SERIF_W = 9, SERIF_H = 12;
// Per-glyph advance: normalize each glyph to its ink bounding box with a
// 1-unit side bearing, so narrow glyphs (i, l, r, t, f) don't leave gaps.
const SERIF_ADV = {};
for (const [ch, g] of Object.entries(SERIF)) {
  let mn = 99, mx = 0;
  for (const [rx, , rw] of g) { mn = Math.min(mn, rx); mx = Math.max(mx, rx + rw); }
  if (g.length === 0) { SERIF_ADV[ch] = 4; continue; }
  const shift = 1 - mn;
  for (const r of g) r[0] += shift;
  SERIF_ADV[ch] = (mx - mn) + 2;
}
SERIF_ADV[' '] = 4;
function serifCharWidth(ch, scale) { return (ch === ' ' ? 4 : (SERIF_ADV[ch] ?? SERIF_W + 1)) * scale; }
function serifTextWidth(s, scale = 1) {
  let w = 0;
  for (const ch of s) w += serifCharWidth(ch, scale);
  return w - scale;
}
function drawSerifChar(ch, x, y, c, scale = 1) {
  const g = SERIF[ch];
  if (g === undefined) throw new Error('serif font missing glyph: ' + JSON.stringify(ch));
  for (const [rx, ry, rw, rh] of g) {
    fillRect(x + Math.round(rx * scale), y + Math.round(ry * scale),
      Math.max(1, Math.round(rw * scale)), Math.max(1, Math.round(rh * scale)), c);
  }
}
function drawSerifText(s, x, y, c, scale = 1) {
  let cx = x;
  for (const ch of s) { drawSerifChar(ch, cx, y, c, scale); cx += serifCharWidth(ch, scale); }
  return cx;
}
function wrapSerif(s, maxW, scale = 1) {
  const words = s.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const trial = cur ? cur + ' ' + w : w;
    if (serifTextWidth(trial, scale) <= maxW || !cur) cur = trial;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---------------------------------------------------------------- Palette
const PAPER = rgb(246, 241, 229);
const NAVY = rgb(22, 35, 63);
const NAVY2 = rgb(29, 47, 82);
const INK = rgb(28, 26, 23);
const RED = rgb(179, 38, 30);
const RED_DK = rgb(140, 28, 22);
const MUTED = rgb(111, 106, 94);
const CARD = rgb(255, 255, 255);
const BORDER = rgb(217, 210, 189);
const CREAM2 = rgb(238, 232, 214);
const BADGE = {
  green: rgb(26, 122, 61), blue: rgb(29, 78, 216), red: rgb(179, 38, 30),
  amber: rgb(180, 83, 9), purple: rgb(109, 40, 217),
};
const WHITE = rgb(255, 255, 255);

// Overflow warnings collected during render; printed at the end.
const WARNS = [];
function checkFit(name, lines, maxLines) {
  if (lines.length > maxLines) WARNS.push(`${name}: ${lines.length} lines, budget ${maxLines}`);
  return lines.slice(0, maxLines);
}

function drawBadge(x, y, label, color) {
  const w = bodyTextWidth(label, 1) + 10;
  fillRect(x, y, w, 13, color);
  drawBodyText(label, x + 5, y + 3, WHITE, 1);
  return w;
}
function drawPinNum(x, y, n) {
  // numbered red circle, radius 7, white number
  fillCircle(x, y, 7, RED);
  fillCircle(x, y, 6, rgb(196, 48, 40));
  const s = String(n);
  const w = bodyTextWidth(s, 1);
  drawBodyText(s, x - Math.floor(w / 2), y - 3, WHITE, 1);
}
function drawTag(x, y, text, c = RED) {
  drawBodyText(text, x, y, c, 1);
}

// ---------------------------------------------------------------- Illustrations
function bannerLeadKyiv(x, y, w, h) {
  fillRect(x, y, w, h, rgb(28, 43, 74));
  // stars
  const stars = [[18, 10], [52, 22], [90, 8], [130, 18], [170, 8], [210, 20], [250, 10], [290, 24], [110, 30], [230, 34], [70, 36], [300, 40]];
  for (const [sx, sy] of stars) fillRect(x + sx, y + sy, 2, 2, rgb(220, 225, 240));
  // explosion glow top right
  fillCircle(x + 268, y + 30, 16, rgb(232, 120, 40));
  fillCircle(x + 268, y + 30, 10, rgb(245, 180, 60));
  fillCircle(x + 268, y + 30, 5, rgb(255, 220, 120));
  // skyline
  fillRect(x + 10, y + 55, 60, 53, rgb(15, 24, 48));
  fillRect(x + 80, y + 42, 50, 66, rgb(15, 24, 48));
  fillRect(x + 140, y + 60, 55, 48, rgb(15, 24, 48));
  fillRect(x + 205, y + 48, 60, 60, rgb(15, 24, 48));
  // lit windows
  const wins = [[22, 66], [38, 72], [54, 64], [92, 52], [108, 62], [122, 54], [152, 70], [168, 66], [182, 74], [218, 58], [238, 66], [252, 56]];
  for (const [wx, wy] of wins) fillRect(x + wx, y + wy, 5, 6, rgb(245, 197, 66));
  // church dome
  fillCircle(x + 105, y + 36, 10, rgb(212, 175, 55));
  fillRect(x + 103, y + 22, 4, 8, rgb(212, 175, 55));
  fillRect(x + 100, y + 25, 10, 3, rgb(212, 175, 55));
  // half-mast flag (blue over yellow, lowered)
  fillRect(x + 232, y + 30, 3, 78, rgb(220, 220, 220));
  fillRect(x + 235, y + 52, 34, 9, rgb(0, 91, 187));
  fillRect(x + 235, y + 61, 34, 9, rgb(255, 213, 0));
  // candles
  for (const cx of [30, 44, 58]) {
    fillRect(x + cx, y + 92, 4, 12, rgb(240, 230, 210));
    fillTriangle(x + cx - 2, y + 92, x + cx + 6, y + 92, x + cx + 2, y + 82, rgb(245, 150, 40));
  }
  // ground
  fillRect(x, y + h - 6, w, 6, rgb(10, 15, 30));
}
function bannerLeadKim(x, y, w, h) {
  fillRect(x, y, w, 40, rgb(246, 178, 107));
  fillRect(x, y + 40, w, 34, rgb(232, 138, 90));
  fillRect(x, y + 74, w, 34, rgb(138, 90, 114));
  // sun
  fillCircle(x + 268, y + 26, 14, rgb(255, 214, 90));
  // mountains
  fillTriangle(x + 0, y + 108, x + 70, y + 40, x + 140, y + 108, rgb(74, 58, 90));
  fillTriangle(x + 90, y + 108, x + 170, y + 52, x + 250, y + 108, rgb(58, 46, 74));
  fillTriangle(x + 210, y + 108, x + 280, y + 46, x + 320, y + 108, rgb(74, 58, 90));
  // track
  fillRect(x, y + 92, w, 4, rgb(40, 32, 40));
  for (let tx = 6; tx < w; tx += 18) fillRect(x + tx, y + 96, 8, 4, rgb(40, 32, 40));
  // train (green, 3 cars)
  for (let cxi = 0; cxi < 3; cxi++) {
    const tx = x + 22 + cxi * 96;
    fillRect(tx, y + 58, 88, 34, rgb(46, 125, 50));
    fillRect(tx, y + 58, 88, 6, rgb(27, 94, 32));
    for (let wi = 0; wi < 5; wi++) fillRect(tx + 8 + wi * 16, y + 68, 10, 12, rgb(255, 224, 130));
  }
  // flag on train
  fillRect(x + 292, y + 34, 3, 24, rgb(220, 220, 220));
  fillRect(x + 295, y + 34, 20, 12, rgb(210, 30, 40));
  fillCircle(x + 305, y + 40, 4, WHITE);
}
function bannerLeadBitcoin(x, y, w, h) {
  fillRect(x, y, w, h, rgb(16, 24, 40));
  // grid lines
  for (let gx = 20; gx < w; gx += 40) fillRect(x + gx, y + 8, 1, h - 16, rgb(42, 58, 85));
  for (let gy = 16; gy < h - 8; gy += 24) fillRect(x + 8, y + gy, w - 16, 1, rgb(42, 58, 85));
  // descending price line
  const pts = [[16, 22], [70, 34], [120, 30], [170, 52], [220, 66], [268, 60], [304, 78]];
  for (let i = 0; i < pts.length - 1; i++) {
    drawLine(x + pts[i][0], y + pts[i][1], x + pts[i + 1][0], y + pts[i + 1][1], rgb(229, 72, 77), 3);
  }
  for (const [px2, py2] of pts) fillCircle(x + px2, y + py2, 3, rgb(255, 120, 120));
  // coin
  fillCircle(x + 52, y + 66, 26, rgb(242, 169, 0));
  fillCircle(x + 52, y + 66, 22, rgb(255, 196, 60));
  drawSerifText('B', x + 44, y + 56, rgb(120, 70, 0), 1.6);
  // labels (kept clear of the number pin at top-left)
  drawBodyText('$53,334', x + 34, y + 10, rgb(200, 210, 230), 1);
  drawBodyText('$51,835', x + 252, y + 88, rgb(255, 140, 140), 1);
  // green up arrow (cyber stocks)
  fillTriangle(x + 268, y + 14, x + 276, y + 14, x + 272, y + 6, rgb(60, 200, 110));
  drawBodyText('CYBER +13%', x + 196, y + 12, rgb(90, 220, 130), 1);
}
function bannerJobs(x, y, w, h) {
  fillRect(x, y, w, h, rgb(22, 35, 63));
  // bars: Oct 165, ADP 76, forecast 89
  const bars = [[26, 165, 'OCT 165'], [76, 76, 'ADP 76'], [126, 89, 'FCAST 89']];
  for (const [bx, val, lab] of bars) {
    const bh = Math.round(val / 165 * 34);
    fillRect(x + bx, y + 44 - bh, 26, bh, rgb(242, 169, 0));
    drawBodyText(lab, x + bx - 2, y + 46, rgb(200, 210, 230), 1);
  }
  // clock, top right clear of the bars
  fillCircle(x + 174, y + 13, 9, WHITE);
  fillCircle(x + 174, y + 13, 7, rgb(22, 35, 63));
  drawLine(x + 174, y + 13, x + 174, y + 7, WHITE, 2);
  drawLine(x + 174, y + 13, x + 180, y + 13, WHITE, 2);
}
function bannerChess(x, y, w, h) {
  // chessboard strip 8 cols x 4 rows
  const sq = 24;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 8; c++) {
      fillRect(x + c * sq, y + r * 14, sq, 14, (r + c) % 2 === 0 ? rgb(240, 217, 181) : rgb(181, 136, 99));
    }
  }
  // pieces: white king, black queen
  fillCircle(x + 36, y + 28, 8, WHITE);
  fillRect(x + 33, y + 16, 6, 6, WHITE);
  fillCircle(x + 132, y + 28, 8, rgb(30, 30, 30));
  fillRect(x + 129, y + 16, 6, 6, rgb(30, 30, 30));
}
function bannerItaly(x, y, w, h) {
  fillRect(x, y, w, h, rgb(223, 232, 242));
  fillRect(x, y + 38, w, 18, rgb(180, 190, 200));
  // red train
  fillRect(x + 12, y + 18, 130, 22, rgb(192, 57, 43));
  fillRect(x + 12, y + 18, 130, 5, rgb(140, 30, 22));
  for (let wi = 0; wi < 6; wi++) fillRect(x + 20 + wi * 20, y + 25, 12, 10, rgb(255, 240, 200));
  // no-entry sign
  fillCircle(x + 168, y + 26, 13, WHITE);
  fillCircle(x + 168, y + 26, 11, rgb(192, 57, 43));
  fillRect(x + 157, y + 24, 22, 4, WHITE);
}
function bannerGaza(x, y, w, h) {
  fillRect(x, y, w, h, rgb(138, 151, 168));
  // rain
  for (let i = 0; i < 14; i++) {
    const rx = 8 + i * 13, ry = 4 + (i % 3) * 8;
    drawLine(x + rx, y + ry, x + rx - 4, y + ry + 10, rgb(200, 212, 228), 1);
  }
  // tents
  const tents = [[20, 34, 217, 160, 91], [80, 38, 176, 125, 63], [140, 32, 192, 140, 80]];
  for (const [tx, tw, tc1] of tents) {
    fillTriangle(x + tx, y + 56, x + tx + tw / 2, y + 22, x + tx + tw, y + 56, tc1);
  }
  // flood water
  fillRect(x, y + 44, w, 12, rgb(58, 110, 165));
}
function bannerHormuz(x, y, w, h) {
  fillRect(x, y, w, 22, rgb(232, 150, 60));
  fillRect(x, y + 22, w, 34, rgb(31, 95, 139));
  fillRect(x, y + 34, w, 2, rgb(120, 180, 220));
  fillRect(x, y + 44, w, 2, rgb(120, 180, 220));
  // tanker
  fillRect(x + 18, y + 26, 110, 16, rgb(32, 36, 42));
  fillRect(x + 100, y + 14, 14, 14, rgb(192, 57, 43));
  // explosion star
  fillTriangle(x + 150, y + 4, x + 158, y + 18, x + 166, y + 4, rgb(245, 180, 60));
  fillTriangle(x + 146, y + 12, x + 162, y + 12, x + 154, y + 26, rgb(232, 120, 40));
  // mine
  fillCircle(x + 178, y + 46, 5, rgb(20, 20, 20));
  for (let a = 0; a < 8; a++) {
    const ang = a * Math.PI / 4;
    drawLine(x + 178, y + 46, x + 178 + Math.round(Math.cos(ang) * 9), y + 46 + Math.round(Math.sin(ang) * 9), rgb(20, 20, 20), 1);
  }
}
function bannerEnvoys(x, y, w, h) {
  fillRect(x, y, w, h, rgb(207, 224, 242));
  // clouds
  fillCircle(x + 30, y + 14, 8, WHITE); fillCircle(x + 42, y + 12, 10, WHITE);
  fillCircle(x + 150, y + 40, 8, WHITE); fillCircle(x + 162, y + 38, 10, WHITE);
  // plane
  fillTriangle(x + 70, y + 30, x + 130, y + 26, x + 118, y + 36, WHITE);
  fillTriangle(x + 96, y + 28, x + 104, y + 18, x + 110, y + 28, WHITE);
  // US flag
  for (let s = 0; s < 4; s++) fillRect(x + 14, y + 34 + s * 4, 34, 2, s % 2 === 0 ? rgb(179, 38, 30) : WHITE);
  fillRect(x + 14, y + 34, 14, 8, rgb(29, 78, 216));
  // Russia flag
  fillRect(x + 150, y + 34, 34, 5, WHITE);
  fillRect(x + 150, y + 39, 34, 5, rgb(29, 78, 216));
  fillRect(x + 150, y + 44, 34, 5, rgb(179, 38, 30));
}
function bannerDuterte(x, y, w, h) {
  fillRect(x, y, w, h, rgb(232, 224, 204));
  // pediment
  fillTriangle(x + 20, y + 22, x + 96, y + 6, x + 172, y + 22, rgb(200, 188, 160));
  // columns
  for (const cx of [34, 66, 98, 130, 162]) fillRect(x + cx, y + 24, 10, 28, rgb(245, 242, 232));
  fillRect(x + 20, y + 52, 152, 4, rgb(180, 168, 140));
}
function bannerCopernicus(x, y, w, h) {
  fillRect(x, y, w, h, rgb(240, 238, 230));
  // Paris 1.5 level: dashed line at the grey bar's top (y+22)
  drawBodyText('1.5°C', x + 156, y + 6, rgb(90, 90, 90), 1);
  for (let dx = 40; dx < 182; dx += 10) fillRect(x + dx, y + 22, 6, 2, rgb(120, 120, 120));
  // bars: Paris 1.5 (grey), Nov 2026 2.05 (red, tall)
  fillRect(x + 46, y + 22, 34, 26, rgb(154, 160, 166));
  fillRect(x + 100, y + 8, 34, 40, rgb(192, 57, 43));
  drawBodyText('NOV 2.05', x + 94, y + 50, rgb(140, 30, 22), 1);
  drawBodyText('PARIS 1.5', x + 36, y + 50, rgb(90, 90, 90), 1);
}
function bannerNuclear(x, y, w, h) {
  fillRect(x, y, w, h, rgb(232, 228, 216));
  // Denmark flag
  fillRect(x + 16, y + 14, 56, 30, WHITE);
  fillRect(x + 16, y + 26, 56, 6, rgb(192, 57, 43));
  fillRect(x + 34, y + 14, 6, 30, rgb(192, 57, 43));
  // France flag
  fillRect(x + 84, y + 14, 18, 30, rgb(29, 78, 216));
  fillRect(x + 102, y + 14, 18, 30, WHITE);
  fillRect(x + 120, y + 14, 18, 30, rgb(192, 57, 43));
  // atom
  fillCircle(x + 168, y + 28, 4, rgb(40, 40, 40));
  for (const r of [10, 14]) {
    for (let a = 0; a < 360; a += 6) {
      const rad = a * Math.PI / 180;
      setPixel(x + 168 + Math.round(Math.cos(rad) * r), y + 28 + Math.round(Math.sin(rad) * r * 0.45), rgb(40, 40, 40));
    }
  }
}
function bannerNepal(x, y, w, h) {
  fillRect(x, y, w, h, rgb(200, 214, 228));
  fillTriangle(x + 0, y + 56, x + 55, y + 10, x + 110, y + 56, rgb(107, 122, 138));
  fillTriangle(x + 55, y + 10, x + 70, y + 22, x + 40, y + 22, WHITE);
  fillTriangle(x + 70, y + 56, x + 130, y + 4, x + 192, y + 56, rgb(90, 104, 122));
  fillTriangle(x + 130, y + 4, x + 146, y + 18, x + 114, y + 18, WHITE);
  // prayer flags
  drawLine(x + 8, y + 8, x + 184, y + 8, rgb(60, 60, 60), 1);
  const fcols = [rgb(192, 57, 43), rgb(242, 169, 0), rgb(46, 125, 50), rgb(29, 78, 216), rgb(255, 255, 255)];
  for (let i = 0; i < 5; i++) fillRect(x + 20 + i * 32, y + 9, 12, 8, fcols[i]);
}

// ---------------------------------------------------------------- Content (all text written for this entry)
const LEADS = [
  { num: 1, tag: 'UKRAINE · WAR', badge: ['CONFIRMED', 'green'], banner: bannerLeadKyiv,
    headline: 'Kyiv mourns its dead after three days of strikes',
    deck: 'Friday is a day of mourning in Kyiv for the 13 killed in strikes on 2-3 Dec. Wed toll disputed: BBC 25, Reuters 21. Thu: 5 dead, 29 hurt, four at Obolon mall.',
    why: 'Third straight day of daylight strikes on the capital; air defences are running thin into winter.',
    source: 'REUTERS · BBC · GUARDIAN' },
  { num: 2, tag: 'EAST ASIA · DIPLOMACY', badge: ['OFFICIAL', 'blue'], banner: bannerLeadKim,
    headline: 'Kim rides home at dawn after China state visit',
    deck: 'Kim Jong Un crossed home at dawn Friday by train after his 1-3 Dec state visit to China — the first by a North Korean leader since 1982. No deal announced.',
    why: "Kim chose Beijing over Trump's offer of talks; Xi meets Trump at the G20 in Miami on 14-15 Dec.",
    source: 'REUTERS · KCNA · YONHAP' },
  { num: 3, tag: 'MARKETS · CRYPTO', badge: ['CONFIRMED', 'green'], banner: bannerLeadBitcoin,
    headline: 'Bitcoin hits two-year low after AI warning rattles crypto',
    deck: 'Bitcoin fell to about $51,835 on Friday, its lowest in two years, after OpenAI and Anthropic warned Washington that AI may break crypto standards sooner than feared.',
    why: 'An AI warning, not a hack, split tech in two: cyber stocks jumped 13-14%, MicroStrategy fell 15.5%.',
    source: 'REUTERS · FT' },
];
const GRID = [
  { num: 4, tag: 'UNITED STATES · ECONOMY', badge: ['FORECAST', 'purple'], banner: bannerJobs,
    headline: 'Markets await US jobs report',
    deck: 'Payrolls due 13:30 UTC; consensus +86k-92k, jobless 4.1%. Claims 181k.',
    source: 'BLS · CNBC' },
  { num: 5, tag: 'SWITZERLAND · CHESS', badge: ['TODAY', 'amber'], banner: bannerChess,
    headline: 'Gukesh trails Sindarov entering Game 9',
    deck: 'Game 9 starts 21:00 WIB in Geneva. Sindarov has White and leads 5-3. First to 7.5 wins.',
    source: 'FIDE · CHESS.COM' },
  { num: 6, tag: 'ITALY · LABOUR', badge: ['CONFIRMED', 'green'], banner: bannerItaly,
    headline: 'General strike halts rail and transit in Italy',
    deck: '24-hour walkout by base unions. Rail halted to 21:00 Fri; flights in protected windows.',
    source: 'REUTERS' },
  { num: 7, tag: 'MIDDLE EAST · AID', badge: ['OFFICIAL', 'blue'], banner: bannerGaza,
    headline: 'Gaza floods worsen as UN chief warns',
    deck: 'UN chief urged Israel to clear aid obstacles after rains flooded 20,000+ tents.',
    source: 'UN · AL JAZEERA' },
  { num: 8, tag: 'IRAN · HORMUZ · 3 DEC', badge: ['CLAIM', 'red'], banner: bannerHormuz,
    headline: 'Iran claims tanker hit sea mine in Hormuz',
    deck: 'IRGC said Thursday a tanker hit a mine leaving Hormuz. No vessel named; US denied it.',
    source: 'REUTERS · ABC' },
  { num: 9, tag: 'UNITED STATES · DIPLOMACY', badge: ['CLAIM', 'red'], banner: bannerEnvoys,
    headline: 'US envoys head to Moscow and Dublin',
    deck: 'Abu Dhabi talks ended with no deal; Kushner and Witkoff head to Moscow, then Dublin.',
    source: 'REPORTED' },
  { num: 10, tag: 'NETHERLANDS · JUSTICE', badge: ['TODAY', 'amber'], banner: bannerDuterte,
    headline: 'Duterte trial: second witness begins today',
    deck: 'Maria Ressa finished testifying Thursday. A second witness begins at 10:00 in The Hague.',
    source: 'RAPPLER · AP' },
  { num: 11, tag: 'GLOBAL · CLIMATE · 3 DEC', badge: ['OFFICIAL', 'blue'], banner: bannerCopernicus,
    headline: 'November 2.05°C above pre-industrial',
    deck: 'Copernicus put November at 2.05°C above pre-industrial — above the 1.5°C Paris line.',
    source: 'COPERNICUS' },
  { num: 12, tag: 'DENMARK · FRANCE · 3 DEC', badge: ['OFFICIAL', 'blue'], banner: bannerNuclear,
    headline: 'Denmark signs France nuclear declaration',
    deck: 'Macron and Frederiksen signed a nuclear-deterrence declaration in Paris.',
    source: 'REUTERS' },
  { num: 13, tag: 'NEPAL · 3 DEC', badge: ['OFFICIAL', 'blue'], banner: bannerNepal,
    headline: 'Nepal toll rises to 5,366 after floods',
    deck: 'Nepal declared 3,915 missing people dead after the 26 Aug floods. Toll now 5,366.',
    source: 'AFP · NDRRMA' },
];
const NUMBERS = [
  ['13', 'dead in Kyiv, 2-3 Dec'],
  ['$51,835', 'Bitcoin, Fri 4 Dec low'],
  ['5-3', 'Sindarov leads Gukesh'],
  ['20,000+', 'Gaza tents flooded'],
  ['75,321', 'US job cuts in Nov'],
  ['181,000', 'jobless claims, lowest since 1969'],
];
const TIMELINE = [
  ['01:30', 'UN chief warns on Gaza'],
  ['02:30', 'US envoys head to Moscow'],
  ['08:00', 'Italy rail halted'],
  ['09:00', 'Duterte trial witness 2'],
  ['13:30', 'US jobs report due'],
  ['14:00', 'Game 9 in Geneva'],
];
const ALSO = [
  ['ABU DHABI', 'Peace talks end, no deal (1-2 Dec)', 'REUTERS'],
  ['EPSTEIN', 'Act II awaits Trump (1-2 Dec)', 'AP'],
  ['ESTONIA', 'Border shut 6 months (1 Dec)', 'AP'],
  ['MAURITANIA', 'Boat toll: 224 feared (1 Dec)', 'BBC'],
  ['INDIA', 'Delimitation Bill passes (3 Dec)', 'PARLIAMENT'],
  ['KIM KEON HEE', '5-year term upheld (3 Dec)', 'COURT'],
  ['GERMANY', 'Summons Russian envoy (3 Dec)', 'REUTERS'],
  ['EISENKOT', 'Coalition talks back on (3 Dec)', '3 DEC BRIEF'],
  ['ZAPORIZHZHIA', 'Toll rises to 5 (3 Dec)', '3 DEC BRIEF'],
  ['RIYADH', 'Houthi missile, 4 hurt (3 Dec)', '3 DEC BRIEF'],
  ['GERMANY', '€6.7bn space-defence (3 Dec)', '3 DEC BRIEF'],
  ['CHINA-JAPAN', 'Jets scrambled (2-3 Dec)', 'JAPAN MOD'],
  ['NVIDIA', 'Huang grilled in Senate (3 Dec)', 'REUTERS'],
  ['BUFFETT', 'Dies aged 96 (1 Dec)', 'OBITUARY'],
  ['CHINA PMI', 'Services 51.4 (3 Dec)', 'FXSTREET'],
  ['YEN', 'Katayama meets Bessent (4 Dec)', 'REPORTED'],
];

// ---------------------------------------------------------------- Layout
function drawLeadCard(x, y, w, h, d) {
  fillRect(x, y, w, h, CARD);
  fillRect(x, y, w, h, BORDER); // border via inset fill
  fillRect(x + 1, y + 1, w - 2, h - 2, CARD);
  d.banner(x + 1, y + 1, w - 2, 108);
  drawPinNum(x + 16, y + 16, d.num);
  drawTag(x + 8, y + 116, d.tag);
  const hl = checkFit(`lead ${d.num} headline`, wrapSerif(d.headline, w - 16, 1.5), 3);
  let cy = y + 130;
  for (const ln of hl) { drawSerifText(ln, x + 8, cy, INK, 1.5); cy += 20; }
  cy += 4;
  const dl = checkFit(`lead ${d.num} deck`, wrapBody(d.deck, w - 16, 1), 4);
  for (const ln of dl) { drawBodyText(ln, x + 8, cy, INK, 1); cy += 9; }
  cy += 6;
  drawBodyText('WHY IT MATTERS', x + 8, cy, RED, 1); cy += 9;
  const wl = checkFit(`lead ${d.num} why`, wrapBody(d.why, w - 16, 1), 2);
  for (const ln of wl) { drawBodyText(ln, x + 8, cy, INK, 1); cy += 9; }
  drawBodyText(d.source, x + 8, y + h - 14, MUTED, 1);
  const bw = bodyTextWidth(d.badge[0], 1) + 10;
  drawBadge(x + w - 8 - bw, y + h - 17, d.badge[0], BADGE[d.badge[1]]);
}
function drawGridCard(x, y, w, h, d) {
  fillRect(x, y, w, h, BORDER);
  fillRect(x + 1, y + 1, w - 2, h - 2, CARD);
  d.banner(x + 1, y + 1, w - 2, 56);
  drawPinNum(x + 13, y + 14, d.num);
  drawTag(x + 6, y + 60, d.tag);
  const hl = checkFit(`card ${d.num} headline`, wrapSerif(d.headline, w - 12, 1), 3);
  let cy = y + 74;
  for (const ln of hl) { drawSerifText(ln, x + 6, cy, INK, 1); cy += 14; }
  cy += 4;
  const dl = checkFit(`card ${d.num} deck`, wrapBody(d.deck, w - 12, 1), 3);
  for (const ln of dl) { drawBodyText(ln, x + 6, cy, INK, 1); cy += 9; }
  drawBodyText(d.source, x + 6, y + h - 14, MUTED, 1);
  const bw = bodyTextWidth(d.badge[0], 1) + 10;
  drawBadge(x + w - 6 - bw, y + h - 17, d.badge[0], BADGE[d.badge[1]]);
}
function drawMap(x, y, w, h) {
  const SEA = rgb(223, 232, 238), LAND = rgb(201, 214, 163);
  fillRect(x, y, w, h, SEA);
  // continents (blocky)
  fillRect(x + 10, y + 8, 70, 26, LAND);   // N America
  fillRect(x + 30, y + 32, 50, 12, LAND);
  fillRect(x + 86, y + 4, 18, 10, LAND);   // Greenland
  fillRect(x + 80, y + 42, 22, 34, LAND);  // S America
  fillRect(x + 84, y + 42, 30, 10, LAND);
  fillRect(x + 150, y + 12, 22, 14, LAND); // Europe
  fillRect(x + 154, y + 24, 14, 8, LAND);
  fillRect(x + 150, y + 30, 30, 30, LAND); // Africa
  fillRect(x + 156, y + 58, 18, 10, LAND);
  fillRect(x + 176, y + 8, 110, 26, LAND); // Asia
  fillRect(x + 194, y + 32, 70, 14, LAND);
  fillRect(x + 224, y + 44, 50, 10, LAND);
  fillRect(x + 234, y + 50, 40, 8, LAND);  // SE Asia
  fillRect(x + 256, y + 62, 34, 12, LAND); // Australia
  // pins: [n, dotX, dotY, pinX, pinY] — pinX/pinY default to the dot.
  // Western-Europe pins use leader lines into the Atlantic so they don't merge.
  const pins = [
    [1, 178, 20], [2, 272, 22], [3, 48, 22], [4, 42, 34],
    [5, 152, 24, 112, 52], [6, 164, 40], [7, 180, 42], [8, 202, 42],
    [9, 190, 10], [10, 150, 12, 112, 24], [11, 136, 8, 112, 10], [12, 144, 20, 112, 38],
    [13, 230, 40],
  ];
  for (const [n, dx, dy, px2, py2] of pins) {
    const pinX = px2 === undefined ? dx : px2;
    const pinY = py2 === undefined ? dy : py2;
    if (px2 !== undefined) {
      drawLine(x + dx, y + dy, x + pinX, y + pinY, RED_DK, 1);
      fillCircle(x + dx, y + dy, 2, RED);
    }
    drawPinNum(x + pinX, y + pinY, n);
  }
}
function drawChips(x, y) {
  const chips1 = [['EUROPE', '1·6·12', rgb(29, 78, 216)], ['MIDDLE EAST', '7·8', rgb(232, 120, 40)], ['ASIA', '2·10·13', rgb(46, 125, 50)]];
  const chips2 = [['AMERICAS', '4·9', rgb(109, 40, 217)], ['MARKETS', '3·11', rgb(180, 140, 0)], ['SPORT', '5', rgb(179, 38, 30)]];
  let cx = x;
  for (const [name, nums, col] of chips1) {
    fillCircle(cx + 3, y + 3, 3, col);
    cx += 9;
    cx = drawBodyText(name + ' ' + nums, cx, y, INK, 1) + 14;
  }
  cx = x;
  for (const [name, nums, col] of chips2) {
    fillCircle(cx + 3, y + 17, 3, col);
    cx += 9;
    cx = drawBodyText(name + ' ' + nums, cx, y + 14, INK, 1) + 14;
  }
}

function render() {
  fillRect(0, 0, W, H, PAPER);
  // ---- masthead
  fillRect(0, 0, W, 88, NAVY);
  drawBodyText('THE WORLD IN ONE DAY', 16, 14, WHITE, 2);
  drawBodyText('29 SOURCED STORIES · 4 CONTINENTS · ALL TIMES UTC UNLESS MARKED', 606, 16, rgb(200, 210, 230), 1);
  drawSerifText('Friday 4 December 2026', 16, 38, WHITE, 3);
  drawBodyText('Kyiv mourns its dead, Kim rides home at dawn — and markets hold their breath for the jobs report.', 16, 92, INK, 1);
  fillRect(0, 110, W, 3, RED);
  // ---- numbers strip
  drawBodyText('FRIDAY', 16, 122, RED, 1);
  drawBodyText('IN NUMBERS', 16, 132, RED, 1);
  NUMBERS.forEach(([val, lab], i) => {
    const cx = 108 + i * 150;
    if (i > 0) fillRect(cx - 6, 120, 1, 42, BORDER);
    drawSerifText(val, cx + 4, 120, INK, 2);
    const ll = checkFit(`number ${val}`, wrapBody(lab, 142, 1), 2);
    ll.forEach((ln, j) => drawBodyText(ln, cx + 4, 148 + j * 9, MUTED, 1));
  });
  // ---- UTC timeline
  drawBodyText('THE DAY IN UTC', 16, 172, RED, 1);
  drawLine(150, 186, 990, 186, MUTED, 1);
  TIMELINE.forEach(([t, ev], i) => {
    const tx = 150 + i * 168;
    fillCircle(tx, 186, 4, RED);
    const tw = bodyTextWidth(t, 1);
    drawBodyText(t, tx - Math.floor(tw / 2), 172, RED, 1);
    const ew = bodyTextWidth(ev, 1);
    drawBodyText(ev, Math.min(tx - Math.floor(ew / 2), 1016 - ew), 194, INK, 1);
  });
  // ---- leads
  LEADS.forEach((d, i) => drawLeadCard(16 + i * 336, 204, 320, 284, d));
  // ---- grid rows
  GRID.slice(0, 5).forEach((d, i) => drawGridCard(16 + i * 200, 494, 192, 174, d));
  GRID.slice(5).forEach((d, i) => drawGridCard(16 + i * 200, 674, 192, 174, d));
  // ---- bottom: map + ALSO
  drawBodyText('WHERE IT HAPPENED', 16, 856, RED, 1);
  drawBodyText('PINS 1-13', 280, 856, MUTED, 1);
  drawMap(16, 870, 320, 76);
  drawChips(16, 952);
  drawBodyText('ALSO ON FRIDAY 4 DECEMBER', 352, 856, RED, 1);
  drawBodyText('16 MORE SOURCED BRIEFS', 830, 856, MUTED, 1);
  ALSO.forEach((it, i) => {
    const col = i < 8 ? 352 : 684;
    const row = i % 8;
    const iy = 872 + row * 14;
    fillRect(col, iy + 2, 4, 4, RED);
    const txt = it[0] + ' ' + it[1];
    drawBodyText(txt, col + 9, iy, INK, 1);
    const sw = bodyTextWidth(it[2], 1);
    drawBodyText(it[2], col + 324 - sw, iy, MUTED, 1);
  });
  // ---- DATE CHECK
  fillRect(16, 984, 992, 22, CREAM2);
  fillRect(16, 984, 992, 1, RED); fillRect(16, 1005, 992, 1, RED);
  fillRect(16, 984, 1, 22, RED); fillRect(1007, 984, 1, 22, RED);
  drawBodyText('DATE CHECK — NOT 4 DECEMBER, LEFT OUT:', 24, 987, RED, 1);
  drawBodyText('Spain vote (29 Nov) · Switzerland referendums (29 Nov) · Davis Cup final (29 Nov)', 276, 987, INK, 1);
  drawBodyText('Qatar GP (29 Nov) · Mike Love dies (28 Nov) · Stacy Keach dies (10 Nov) · Football 3 Dec results (3 Dec)', 24, 997, INK, 1);
  // ---- honesty + legend (must end inside the 1024 canvas)
  drawBodyText('All stories carry their real date: 1-3 Dec items are marked. Scenes are editorial illustrations, not photographs.', 16, 1008, MUTED, 1);
  drawBodyText('CONFIRMED 2+ outlets · OFFICIAL court/agency · CLAIM unverified · TODAY scheduled · FORECAST expectation, not a result', 16, 1016, MUTED, 1);
}

function main() {
  render();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || 'out';
  fs.mkdirSync(outDir, { recursive: true });
  const png = encodePNG(W, H, px);
  const outPath = path.join(outDir, 'entry.png');
  fs.writeFileSync(outPath, png);
  const sha = crypto.createHash('sha256').update(png).digest('hex');
  console.log(JSON.stringify({
    out: outPath, bytes: png.length, sha256: sha,
    stories: 13 + ALSO.length, warnings: WARNS,
  }, null, 2));
}
main();
