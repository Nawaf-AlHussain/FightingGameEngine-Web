// Minimal incremental MD5 (RFC 1321) — pure TypeScript, zero dependencies.
//
// WHY THIS EXISTS: the F-057 block-partitioning contract (asset repo
// SPLITTING.md) records an md5 for every 16 MB block AND for the reassembled
// whole, and the downloader must enforce both. WebCrypto's subtle deliberately
// offers no MD5, and the project has a no-new-dependency rule, so this is a
// small, self-contained implementation.
//
// Scope guard: MD5 here is a DOWNLOAD-INTEGRITY checksum only (corrupted or
// truncated block detection, netplay byte-consistency). It is not used, and
// must not be used, for any security purpose.
//
// Incremental on purpose: the whole-file digest is accumulated across the
// ordered block buffers while they are already in memory, so reassembly pays
// one extra streaming pass instead of materializing the file a second time.
//
// Works on plain http (no crypto.subtle dependency) — same constraint as the
// cyrb64 roster fingerprint above.

export interface Md5State {
  a: number;
  b: number;
  c: number;
  d: number;
  /** 64-byte carry buffer for partial input. */
  buf: Uint8Array;
  bufLen: number;
  /** Total input bytes seen (excluding padding). */
  total: number;
}

// Round-shift amounts (RFC 1321 section 3.4).
const S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

// T[i] = floor(abs(sin(i + 1)) * 2^32) — deterministic, so computing them at
// module load matches every reference implementation bit-for-bit.
const K = new Uint32Array(64);
for (let i = 0; i < 64; i++) {
  K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
}

/** Absorb one aligned 64-byte chunk starting at `offset` (little-endian words). */
function md5Block(s: Md5State, chunk: Uint8Array, offset: number): void {
  const M = new Uint32Array(16);
  for (let i = 0; i < 16; i++) {
    const j = offset + i * 4;
    M[i] = chunk[j] | (chunk[j + 1] << 8) | (chunk[j + 2] << 16) | (chunk[j + 3] << 24);
  }
  let A = s.a, B = s.b, C = s.c, D = s.d;
  for (let i = 0; i < 64; i++) {
    let f: number;
    let g: number;
    if (i < 16) {
      f = (B & C) | (~B & D);
      g = i;
    } else if (i < 32) {
      f = (D & B) | (~D & C);
      g = (5 * i + 1) % 16;
    } else if (i < 48) {
      f = B ^ C ^ D;
      g = (3 * i + 5) % 16;
    } else {
      f = C ^ (B | ~D);
      g = (7 * i) % 16;
    }
    const tmp = D;
    D = C;
    C = B;
    const sum = (A + f + K[i] + M[g]) | 0;
    B = (B + ((sum << S[i]) | (sum >>> (32 - S[i])))) | 0;
    A = tmp;
  }
  s.a = (s.a + A) | 0;
  s.b = (s.b + B) | 0;
  s.c = (s.c + C) | 0;
  s.d = (s.d + D) | 0;
}

export function md5Create(): Md5State {
  return {
    a: 0x67452301,
    b: 0xefcdab89,
    c: 0x98badcfe,
    d: 0x10325476,
    buf: new Uint8Array(64),
    bufLen: 0,
    total: 0,
  };
}

export function md5Update(s: Md5State, data: Uint8Array): Md5State {
  s.total += data.byteLength;
  let off = 0;
  // Fill the carry buffer first; process it when it completes a block.
  if (s.bufLen > 0) {
    const take = Math.min(64 - s.bufLen, data.byteLength);
    s.buf.set(data.subarray(0, take), s.bufLen);
    s.bufLen += take;
    off = take;
    if (s.bufLen === 64) {
      md5Block(s, s.buf, 0);
      s.bufLen = 0;
    }
  }
  // Bulk-aligned blocks straight from the input.
  while (off + 64 <= data.byteLength) {
    md5Block(s, data, off);
    off += 64;
  }
  // Carry the tail.
  if (off < data.byteLength) {
    s.buf.set(data.subarray(off), 0);
    s.bufLen = data.byteLength - off;
  }
  return s;
}

/** Pad, absorb the final block(s), and return the digest as lowercase hex. */
export function md5Final(s: Md5State): string {
  const bits = s.total * 8; // exact in float64 for any realistic input size
  const lo = bits >>> 0; // ToUint32 === bits mod 2^32
  const hi = Math.floor(bits / 4294967296) >>> 0;
  // 0x80, zero padding to 56 (mod 64), then the 64-bit little-endian bit length.
  const padLen = s.bufLen < 56 ? 56 - s.bufLen : 120 - s.bufLen;
  const tail = new Uint8Array(padLen + 8);
  tail[0] = 0x80;
  const dv = new DataView(tail.buffer);
  dv.setUint32(padLen, lo, true);
  dv.setUint32(padLen + 4, hi, true);
  md5Update(s, tail);
  const out = new Uint8Array(16);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, s.a >>> 0, true);
  odv.setUint32(4, s.b >>> 0, true);
  odv.setUint32(8, s.c >>> 0, true);
  odv.setUint32(12, s.d >>> 0, true);
  let hex = '';
  for (let i = 0; i < 16; i++) hex += out[i].toString(16).padStart(2, '0');
  return hex;
}

/** One-shot digest of a single buffer. */
export function md5Hex(data: Uint8Array): string {
  return md5Final(md5Update(md5Create(), data));
}
