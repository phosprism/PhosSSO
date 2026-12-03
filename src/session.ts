import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv, Env, Session, UserRow } from "./env";
import { now } from "./env";
import { decrypt, encrypt, randomToken, sha256Hex, safeEqual } from "./crypto";
import { DiscordAuthError, refreshTokens, type DiscordTokens } from "./discord";

const SESSION_TTL = 30 * 86400;

export function cookieName(env: Env) {
  return env.ISSUER.startsWith("https://") ? "__Host-phossso" : "phossso";
}

function cookieOpts(env: Env, maxAge: number) {
  return { path: "/", httpOnly: true, secure: env.ISSUER.startsWith("https://"), sameSite: "Lax" as const, maxAge };
}

export async function loadSession(c: Context<AppEnv>): Promise<Session | null> {
  const raw = getCookie(c, cookieName(c.env));
  if (!raw) return null;
  const idHash = await sha256Hex(raw);
  const row = await c.env.DB.prepare(
    `SELECT s.id_hash, s.csrf, s.discord_token, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id_hash = ? AND s.expires_at > ? AND u.disabled_at IS NULL`,
  )
    .bind(idHash, now())
    .first<UserRow & { id_hash: string; csrf: string; discord_token: string; expires_at: number }>();
  if (!row) return null;
  return {
    idHash: row.id_hash,
    csrf: row.csrf,
    discordToken: row.discord_token,
    expiresAt: row.expires_at,
    user: { id: row.id, username: row.username, global_name: row.global_name, avatar: row.avatar, created_at: row.created_at, last_login_at: row.last_login_at, disabled_at: row.disabled_at, disabled_note: row.disabled_note },
  };
}

export async function createSession(c: Context<AppEnv>, userId: string, tokens: DiscordTokens) {
  const raw = randomToken(32);
  const t = now();
  await c.env.DB.prepare("INSERT INTO sessions (id_hash, user_id, discord_token, csrf, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(await sha256Hex(raw), userId, await encrypt(c.env.ENCRYPTION_KEY, JSON.stringify(tokens)), randomToken(24), t, t + SESSION_TTL)
    .run();
  setCookie(c, cookieName(c.env), raw, cookieOpts(c.env, SESSION_TTL));
}

export async function destroySession(c: Context<AppEnv>) {
  const s = c.get("session");
  if (s) await c.env.DB.prepare("DELETE FROM sessions WHERE id_hash = ?").bind(s.idHash).run();
  deleteCookie(c, cookieName(c.env), { path: "/", secure: c.env.ISSUER.startsWith("https://") });
  c.set("session", null);
}

/**
 * Discord のアクセストークンを返す。期限が近ければ更新して保存し直す。
 * 更新できなければ null(ログインし直してもらう)。
 */
export async function discordAccessToken(env: Env, session: Session): Promise<string | null> {
  let tokens: DiscordTokens;
  try {
    tokens = JSON.parse(await decrypt(env.ENCRYPTION_KEY, session.discordToken));
  } catch {
    return null;
  }
  if (tokens.expires_at - now() > 300) return tokens.access_token;
  try {
    const fresh = await refreshTokens(env, tokens.refresh_token);
    const enc = await encrypt(env.ENCRYPTION_KEY, JSON.stringify(fresh));
    await env.DB.prepare("UPDATE sessions SET discord_token = ? WHERE id_hash = ?").bind(enc, session.idHash).run();
    session.discordToken = enc;
    return fresh.access_token;
  } catch (e) {
    if (e instanceof DiscordAuthError) return null;
    throw e;
  }
}

export function checkCsrf(session: Session | null, token: unknown): boolean {
  return !!session && typeof token === "string" && safeEqual(token, session.csrf);
}

/** 同じサイト内の相対パスだけを戻り先として受け付ける */
export function safeReturnTo(v: string | undefined | null, fallback = "/account"): string {
  if (!v || !v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return fallback;
  return v;
}
