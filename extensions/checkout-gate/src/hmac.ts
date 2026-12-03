/*
 * HMAC-SHA256 for the Functions runtime, which has no crypto module and caps
 * every run at ~11M instructions (one SHA-256 block costs roughly 1M under Javy).
 *
 * HMAC(key, msg) = H((key ^ opad) || H((key ^ ipad) || msg)). The first block of
 * each hash depends only on the key, so the server compresses those once
 * ("midstates") and ships them in the function config instead of the key.
 * Verifying a short token then costs two compressions per hash.
 *
 * Output matches Node's crypto.createHmac("sha256") and Liquid's hmac_sha256.
 * The app imports `midstates` from here (app/lib/compile.ts).
 */

const K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
const W = new Int32Array(64);

const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

/** One SHA-256 compression of the 64-byte block at bytes[offset]. Returns the new state. */
function compress(state: number[], bytes: number[], offset: number): number[] {
  for (let i = 0; i < 16; i++) {
    const j = offset + i * 4;
    W[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
  }
  for (let i = 16; i < 64; i++) {
    const a = W[i - 15];
    const b = W[i - 2];
    const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
    const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i++) {
    const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
    const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  return [
    (state[0] + a) | 0,
    (state[1] + b) | 0,
    (state[2] + c) | 0,
    (state[3] + d) | 0,
    (state[4] + e) | 0,
    (state[5] + f) | 0,
    (state[6] + g) | 0,
    (state[7] + h) | 0,
  ];
}

function bytesOf(ascii: string): number[] {
  const out = new Array<number>(ascii.length);
  for (let i = 0; i < ascii.length; i++) out[i] = ascii.charCodeAt(i) & 0xff;
  return out;
}

function stateToBytes(state: number[]): number[] {
  const out: number[] = [];
  for (const word of state) out.push((word >>> 24) & 0xff, (word >>> 16) & 0xff, (word >>> 8) & 0xff, word & 0xff);
  return out;
}

/** Pads and hashes `tail`, given a state that has already absorbed one 64-byte block. */
function finishAfterOneBlock(state: number[], tail: number[]): number[] {
  const bitLength = (64 + tail.length) * 8;
  const msg = tail.concat(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  msg.push(0, 0, 0, 0, (bitLength >>> 24) & 0xff, (bitLength >>> 16) & 0xff, (bitLength >>> 8) & 0xff, bitLength & 0xff);
  let s = state;
  for (let off = 0; off < msg.length; off += 64) s = compress(s, msg, off);
  return s;
}

/** Keyed inner/outer states. */
export type Midstates = { i: number[]; o: number[] };

/** Precomputes midstates for an ASCII key of at most 64 bytes. */
export function midstates(key: string): Midstates {
  const k = bytesOf(key);
  if (k.length > 64) throw new Error("HMAC key must be at most 64 bytes");
  while (k.length < 64) k.push(0);
  return {
    i: compress(IV, k.map((b) => b ^ 0x36), 0),
    o: compress(IV, k.map((b) => b ^ 0x5c), 0),
  };
}

const HEX = "0123456789abcdef";

/** HMAC-SHA256 of an ASCII message as lowercase hex. */
export function hmacHex(mid: Midstates, message: string): string {
  const inner = finishAfterOneBlock(mid.i, bytesOf(message));
  const digest = stateToBytes(finishAfterOneBlock(mid.o, stateToBytes(inner)));
  let hex = "";
  for (const b of digest) hex += HEX[b >> 4] + HEX[b & 15];
  return hex;
}
