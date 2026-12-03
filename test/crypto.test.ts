import { describe, expect, it } from "vitest";
import { b64url, b64urlDecode, decrypt, encrypt, pkceS256, safeEqual } from "../src/crypto";
import { safeReturnTo } from "../src/session";

const KEY = Buffer.from(new Uint8Array(32).fill(7)).toString("base64");

describe("crypto", () => {
  it("暗号化して元に戻せる", async () => {
    const ct = await encrypt(KEY, "秘密のトークン");
    expect(ct).not.toContain("秘密");
    expect(await decrypt(KEY, ct)).toBe("秘密のトークン");
  });

  it("改ざんされた暗号文は復号できない", async () => {
    const ct = await encrypt(KEY, "abc");
    const [iv, body] = ct.split(".");
    const bytes = b64urlDecode(body!);
    bytes[0]! ^= 1;
    await expect(decrypt(KEY, `${iv}.${b64url(bytes)}`)).rejects.toThrow();
  });

  it("PKCE S256 は RFC 7636 の例と一致する", async () => {
    expect(await pkceS256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("safeEqual", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "ab")).toBe(false);
  });
});

describe("safeReturnTo", () => {
  it("同じサイトの相対パスだけを受け付ける", () => {
    expect(safeReturnTo("/authorize?x=1")).toBe("/authorize?x=1");
    expect(safeReturnTo("//evil.example")).toBe("/account");
    expect(safeReturnTo("/\\evil.example")).toBe("/account");
    expect(safeReturnTo("https://evil.example")).toBe("/account");
    expect(safeReturnTo(undefined)).toBe("/account");
  });
});
