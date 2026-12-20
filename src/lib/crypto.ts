const BASE62_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE62_LIMIT = 248;

// Uses rejection sampling (< 248 = 62 * 4) so every base62 character is equally likely.
export function randomBase62(length: number): string {
  if (!Number.isInteger(length) || length < 0) {
    throw new RangeError("length must be a non-negative integer");
  }

  const chars: string[] = [];
  const buffer = new Uint8Array(Math.max(32, length * 2));

  while (chars.length < length) {
    crypto.getRandomValues(buffer);
    for (let i = 0; i < buffer.length && chars.length < length; i++) {
      const byte = buffer[i]!;
      if (byte < BASE62_LIMIT) {
        chars.push(BASE62_ALPHABET[byte % 62]!);
      }
    }
  }

  return chars.join("");
}

export function sha256Hex(value: string): string {
  return new Bun.CryptoHasher("sha256").update(value).digest("hex");
}
