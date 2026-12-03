// SIGNING_KEY(RS256 の秘密鍵 JWK)と ENCRYPTION_KEY(AES-256 鍵)を作って表示する。
// 使い方: node scripts/gen-keys.mjs
// 値はそのまま `wrangler secret put` に渡す。ファイルには保存しない。
const { privateKey } = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const jwk = await crypto.subtle.exportKey("jwk", privateKey);
const kid = new Date().toISOString().slice(0, 10).replaceAll("-", "") + "-" + crypto.randomUUID().slice(0, 8);
const signingKey = JSON.stringify({ ...jwk, kid, alg: "RS256", use: "sig" });
const encryptionKey = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ SIGNING_KEY: signingKey, ENCRYPTION_KEY: encryptionKey }));
} else {
  console.log("SIGNING_KEY=" + signingKey);
  console.log("ENCRYPTION_KEY=" + encryptionKey);
}
