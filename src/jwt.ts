import { importJWK, SignJWT, type JWK, type JWTPayload } from "jose";
import type { Env } from "./env";

type Loaded = { raw: string; key: CryptoKey | Uint8Array; kid: string; publicJwk: JWK };
let cache: Loaded | null = null;

async function load(env: Env): Promise<Loaded> {
  if (cache && cache.raw === env.SIGNING_KEY) return cache;
  const jwk = JSON.parse(env.SIGNING_KEY) as JWK & { kid?: string };
  if (jwk.kty !== "RSA" || !jwk.d) throw new Error("SIGNING_KEY must be an RSA private JWK");
  const kid = jwk.kid ?? "default";
  const key = await importJWK({ kty: jwk.kty, n: jwk.n, e: jwk.e, d: jwk.d, p: jwk.p, q: jwk.q, dp: jwk.dp, dq: jwk.dq, qi: jwk.qi }, "RS256");
  cache = { raw: env.SIGNING_KEY, key, kid, publicJwk: { kty: "RSA", n: jwk.n, e: jwk.e, kid, alg: "RS256", use: "sig" } };
  return cache;
}

export async function publicJwks(env: Env) {
  const { publicJwk } = await load(env);
  return { keys: [publicJwk] };
}

export async function signIdToken(env: Env, claims: JWTPayload, ttl: number): Promise<string> {
  const { key, kid } = await load(env);
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
    .setIssuer(env.ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(key);
}
