/** SHA-256 payload identity — same rules as apps/api catalog_payload.py. */

export function normalizeArcGisLayerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\\+$/g, "");
  const parsed = new URL(trimmed);
  let path = parsed.pathname.replace(/\/+$/g, "");
  if (path.toLowerCase().endsWith("/query")) {
    path = path.slice(0, -"/query".length);
  }
  return `${parsed.protocol}//${parsed.host}${path}`;
}

function hexFromBuffer(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function sha256Hex(data: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return hexFromBuffer(digest);
}

/** Same mix as the API: one file, different geodatabase layer, different source. */
export async function layerPayloadDigest(
  fileDigest: string,
  layer: string,
): Promise<string> {
  const name = layer.trim();
  const base = fileDigest.trim().toLowerCase();
  if (!name || base.length !== 64) return base;
  const bytes = new TextEncoder().encode(`${base}|${name}`);
  return sha256Hex(bytes);
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/** Incremental SHA-256 so a multi-gigabyte admin upload is not one ArrayBuffer. */
class Sha256Hasher {
  private h0 = 0x6a09e667;
  private h1 = 0xbb67ae85;
  private h2 = 0x3c6ef372;
  private h3 = 0xa54ff53a;
  private h4 = 0x510e527f;
  private h5 = 0x9b05688c;
  private h6 = 0x1f83d9ab;
  private h7 = 0x5be0cd19;
  private block = new Uint8Array(64);
  private blockLen = 0;
  private bytesLo = 0;
  private bytesHi = 0;

  update(data: Uint8Array): void {
    let offset = 0;
    while (offset < data.length) {
      const take = Math.min(64 - this.blockLen, data.length - offset);
      this.block.set(data.subarray(offset, offset + take), this.blockLen);
      this.blockLen += take;
      offset += take;
      this.addBytes(take);
      if (this.blockLen === 64) {
        this.compress(this.block);
        this.blockLen = 0;
      }
    }
  }

  digestHex(): string {
    const bitsHi = ((this.bytesHi << 3) | (this.bytesLo >>> 29)) >>> 0;
    const bitsLo = (this.bytesLo << 3) >>> 0;
    const padLen =
      this.blockLen < 56 ? 56 - this.blockLen : 64 + 56 - this.blockLen;
    const tail = new Uint8Array(padLen + 8);
    tail[0] = 0x80;
    const view = new DataView(tail.buffer);
    view.setUint32(padLen, bitsHi);
    view.setUint32(padLen + 4, bitsLo);
    this.update(tail);
    return [this.h0, this.h1, this.h2, this.h3, this.h4, this.h5, this.h6, this.h7]
      .map((n) => (n >>> 0).toString(16).padStart(8, "0"))
      .join("");
  }

  private addBytes(n: number): void {
    const lo = (this.bytesLo + n) >>> 0;
    if (lo < this.bytesLo) this.bytesHi = (this.bytesHi + 1) >>> 0;
    this.bytesLo = lo;
  }

  private compress(block: Uint8Array): void {
    const w = new Uint32Array(64);
    const view = new DataView(block.buffer, block.byteOffset, 64);
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = this.h0;
    let b = this.h1;
    let c = this.h2;
    let d = this.h3;
    let e = this.h4;
    let f = this.h5;
    let g = this.h6;
    let h = this.h7;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    this.h0 = (this.h0 + a) >>> 0;
    this.h1 = (this.h1 + b) >>> 0;
    this.h2 = (this.h2 + c) >>> 0;
    this.h3 = (this.h3 + d) >>> 0;
    this.h4 = (this.h4 + e) >>> 0;
    this.h5 = (this.h5 + f) >>> 0;
    this.h6 = (this.h6 + g) >>> 0;
    this.h7 = (this.h7 + h) >>> 0;
  }
}

/** Native SHA-256 for files that fit in one buffer. Larger files stay incremental. */
const NATIVE_HASH_MAX_BYTES = 1024 * 1024 * 1024;

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function hashFileBytes(file: Blob): Promise<string> {
  if (
    file.size <= NATIVE_HASH_MAX_BYTES &&
    typeof crypto !== "undefined" &&
    crypto.subtle
  ) {
    try {
      return sha256Hex(await file.arrayBuffer());
    } catch {
      // The buffer was too large for this browser. Hash it in chunks below.
    }
  }
  const hasher = new Sha256Hasher();
  const chunkSize = 8 * 1024 * 1024;
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const buf = await file
      .slice(offset, Math.min(file.size, offset + chunkSize))
      .arrayBuffer();
    hasher.update(new Uint8Array(buf));
    await yieldToUi();
  }
  return hasher.digestHex();
}

export async function hashApiUrl(url: string): Promise<string> {
  const norm = normalizeArcGisLayerUrl(url).toLowerCase();
  return sha256Hex(new TextEncoder().encode(`api|${norm}`));
}
