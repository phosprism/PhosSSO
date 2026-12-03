import type { Env, UserRow } from "./env";
import { now } from "./env";

const API = "https://discord.com/api/v10";
export const DISCORD_SCOPES = "identify guilds.members.read";

export type DiscordTokens = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
};

export type DiscordUser = {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
};

/** Discord のトークンが無効になった(取り消し、期限切れ) */
export class DiscordAuthError extends Error {}

export function callbackUrl(env: Env) {
  return `${env.ISSUER}/callback`;
}

export function discordAuthorizeUrl(env: Env, state: string): string {
  const u = new URL("https://discord.com/oauth2/authorize");
  u.searchParams.set("client_id", env.DISCORD_CLIENT_ID);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", callbackUrl(env));
  u.searchParams.set("scope", DISCORD_SCOPES);
  u.searchParams.set("state", state);
  u.searchParams.set("prompt", "none");
  return u.toString();
}

async function tokenRequest(env: Env, body: Record<string, string>): Promise<DiscordTokens> {
  const res = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: "Basic " + btoa(`${env.DISCORD_CLIENT_ID}:${env.DISCORD_CLIENT_SECRET}`),
    },
    body: new URLSearchParams(body),
  });
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 400 || res.status === 401) throw new DiscordAuthError(`token ${res.status}: ${text}`);
    throw new Error(`Discord token endpoint ${res.status}: ${text}`);
  }
  const json = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
  return { access_token: json.access_token, refresh_token: json.refresh_token, expires_at: now() + json.expires_in };
}

export function exchangeCode(env: Env, code: string) {
  return tokenRequest(env, { grant_type: "authorization_code", code, redirect_uri: callbackUrl(env) });
}

export function refreshTokens(env: Env, refreshToken: string) {
  return tokenRequest(env, { grant_type: "refresh_token", refresh_token: refreshToken });
}

async function api(path: string, accessToken: string, attempt = 0): Promise<Response> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (res.status === 429 && attempt < 2) {
    const retry = Number(res.headers.get("retry-after") ?? "1");
    await new Promise((r) => setTimeout(r, Math.min(Math.max(retry, 0.2), 3) * 1000));
    return api(path, accessToken, attempt + 1);
  }
  if (res.status === 401) throw new DiscordAuthError(`${path} 401`);
  return res;
}

export async function fetchUser(accessToken: string): Promise<DiscordUser> {
  const res = await api("/users/@me", accessToken);
  if (!res.ok) throw new Error(`Discord /users/@me ${res.status}`);
  const u = (await res.json()) as DiscordUser;
  return { id: u.id, username: u.username, global_name: u.global_name ?? null, avatar: u.avatar ?? null };
}

/** 参加していればロールの配列、参加していなければ null */
export async function fetchMemberRoles(accessToken: string, guildId: string): Promise<string[] | null> {
  const res = await api(`/users/@me/guilds/${encodeURIComponent(guildId)}/member`, accessToken);
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(`Discord member ${guildId} ${res.status}`);
  const m = (await res.json()) as { roles?: string[] };
  return m.roles ?? [];
}

export function avatarUrl(user: Pick<UserRow, "id" | "avatar">, size = 128): string {
  if (user.avatar) {
    const ext = user.avatar.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=${size}`;
  }
  let index = 0;
  try {
    index = Number((BigInt(user.id) >> 22n) % 6n);
  } catch {
    index = 0;
  }
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

export function displayName(user: Pick<UserRow, "username" | "global_name">): string {
  return user.global_name || user.username;
}
