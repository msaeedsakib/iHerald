import { describe, expect, test } from "bun:test";
import { decryptToken, encryptToken } from "./token-crypto";

describe("token-crypto", () => {
  test("round-trips a token, uses a fresh IV per encryption, and rejects a tampered ciphertext", () => {
    const token = "EAAtestSystemUserTokenValue_1234567890_a91F";
    const first = encryptToken(token);
    const second = encryptToken(token);

    expect(decryptToken(first)).toBe(token);
    expect(decryptToken(second)).toBe(token);
    expect(first).not.toBe(second);

    const bytes = Buffer.from(first, "base64");
    bytes[bytes.length - 1] = (bytes[bytes.length - 1]! ^ 0xff) & 0xff;
    const tampered = bytes.toString("base64");

    expect(() => decryptToken(tampered)).toThrow();
  });
});
