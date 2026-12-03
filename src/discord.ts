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
    if (res.status === 429) {
      const { ms, global } = await readRetryAfter(res);
      throw new DiscordRateLimitError(ms, global, "POST /oauth2/token");
    }
    if (res.status === 400 || res.status === 401) throw new DiscordAuthError(`Discord API ${res.status} POST /oauth2/token`);
    throw await apiError(res, "POST /oauth2/token");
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

/** Discord のレート制限(429)が解けず、待てる範囲を超えた */
export class DiscordRateLimitError extends Error {
  constructor(
    readonly retryAfterMs: number,
    readonly global: boolean,
    endpoint: string,
  ) {
    super(`Discord API 429 rate limited (retry-after=${(retryAfterMs / 1000).toFixed(2)}s, global=${global}) ${endpoint}`);
    this.name = "DiscordRateLimitError";
  }
}

/** 1回に待つ時間の上限。これより長い retry-after は待たずにあきらめる */
export const RATE_LIMIT_MAX_WAIT_MS = 2000;
/** 1回の呼び出しで待つ時間の合計の上限 */
export const RATE_LIMIT_BUDGET_MS = 3000;
const MAX_RETRIES = 2;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** retry-after ヘッダー(秒)か、本文の retry_after(秒)からミリ秒を読む */
async function readRetryAfter(res: Response): Promise<{ ms: number; global: boolean }> {
  let seconds = Number(res.headers.get("retry-after"));
  let global = res.headers.get("x-ratelimit-global") === "true";
  try {
    const body = (await res.json()) as { retry_after?: number; global?: boolean };
    if (!Number.isFinite(seconds) || seconds <= 0) seconds = Number(body.retry_after);
    global ||= body.global === true;
  } catch {
    // Cloudflare のブロック画面など、JSON でない 429 もある
  }
  if (!Number.isFinite(seconds) || seconds <= 0) seconds = 1;
  return { ms: Math.ceil(seconds * 1000), global };
}

/**
 * Discord API を呼ぶ。429 のときは retry-after のとおりに待ってやり直す。
 * retry-after より早くやり直すと必ずまた 429 になるので、短く切り詰めることはしない。
 * 待ち時間が上限を超えるときは、待たずに DiscordRateLimitError を投げる。
 */
async function api(path: string, accessToken: string, endpoint: string): Promise<Response> {
  let waited = 0;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (res.status === 429) {
      const { ms, global } = await readRetryAfter(res);
      if (attempt >= MAX_RETRIES || ms > RATE_LIMIT_MAX_WAIT_MS || waited + ms > RATE_LIMIT_BUDGET_MS) {
        throw new DiscordRateLimitError(ms, global, endpoint);
      }
      await sleep(ms);
      waited += ms;
      continue;
    }
    if (res.status === 401) throw new DiscordAuthError(`Discord API 401 ${endpoint}`);
    return res;
  }
}

/** ログの1行目でステータスが読めるよう、先頭にステータスを置いたメッセージで投げる */
async function apiError(res: Response, endpoint: string): Promise<Error> {
  const retryAfter = res.headers.get("retry-after");
  const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200);
  return new Error(`Discord API ${res.status}${retryAfter ? ` (retry-after=${retryAfter}s)` : ""} ${endpoint}${body ? `: ${body}` : ""}`);
}

export async function fetchUser(accessToken: string): Promise<DiscordUser> {
  const endpoint = "GET /users/@me";
  const res = await api("/users/@me", accessToken, endpoint);
  if (!res.ok) throw await apiError(res, endpoint);
  const u = (await res.json()) as DiscordUser;
  return { id: u.id, username: u.username, global_name: u.global_name ?? null, avatar: u.avatar ?? null };
}

/** 参加していればロールの配列、参加していなければ null */
export async function fetchMemberRoles(accessToken: string, guildId: string): Promise<string[] | null> {
  // ログにサーバー ID を残さないよう、エンドポイントは :guild と書く
  const endpoint = "GET /users/@me/guilds/:guild/member";
  const res = await api(`/users/@me/guilds/${encodeURIComponent(guildId)}/member`, accessToken, endpoint);
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw await apiError(res, endpoint);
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
