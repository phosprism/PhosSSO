import type { Env, UserRow } from "./env";
import { now } from "./env";
import type { ClientRules, GlobalGuild } from "./policy";

export type Client = ClientRules & {
  id: string;
  name: string;
  description: string;
  home_url: string;
  secret_hash: string | null;
  redirect_uris: string[];
  disabled: boolean;
  created_at: number;
  updated_at: number;
};

type ClientRow = Omit<Client, "redirect_uris" | "role_ids" | "allowed_user_ids" | "disabled"> & {
  redirect_uris: string;
  role_ids: string;
  allowed_user_ids: string;
  disabled: number;
};

function toClient(r: ClientRow): Client {
  return {
    ...r,
    redirect_uris: JSON.parse(r.redirect_uris),
    role_ids: JSON.parse(r.role_ids),
    allowed_user_ids: JSON.parse(r.allowed_user_ids),
    disabled: r.disabled === 1,
  };
}

export async function getClient(env: Env, id: string): Promise<Client | null> {
  const r = await env.DB.prepare("SELECT * FROM clients WHERE id = ?").bind(id).first<ClientRow>();
  return r ? toClient(r) : null;
}

export async function listClients(env: Env): Promise<Client[]> {
  const { results } = await env.DB.prepare("SELECT * FROM clients ORDER BY created_at DESC").all<ClientRow>();
  return results.map(toClient);
}

export type ClientInput = {
  name: string;
  description: string;
  home_url: string;
  redirect_uris: string[];
  guild_id: string | null;
  role_ids: string[];
  allowed_user_ids: string[];
  disabled: boolean;
};

export async function insertClient(env: Env, id: string, secretHash: string | null, c: ClientInput) {
  const t = now();
  await env.DB.prepare(
    `INSERT INTO clients (id, name, description, home_url, secret_hash, redirect_uris, guild_id, role_ids, allowed_user_ids, disabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, c.name, c.description, c.home_url, secretHash, JSON.stringify(c.redirect_uris), c.guild_id, JSON.stringify(c.role_ids), JSON.stringify(c.allowed_user_ids), c.disabled ? 1 : 0, t, t)
    .run();
}

export async function updateClient(env: Env, id: string, c: ClientInput) {
  await env.DB.prepare(
    `UPDATE clients SET name = ?, description = ?, home_url = ?, redirect_uris = ?, guild_id = ?, role_ids = ?, allowed_user_ids = ?, disabled = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(c.name, c.description, c.home_url, JSON.stringify(c.redirect_uris), c.guild_id, JSON.stringify(c.role_ids), JSON.stringify(c.allowed_user_ids), c.disabled ? 1 : 0, now(), id)
    .run();
}

export async function setClientSecret(env: Env, id: string, secretHash: string | null) {
  await env.DB.prepare("UPDATE clients SET secret_hash = ?, updated_at = ? WHERE id = ?").bind(secretHash, now(), id).run();
}

export async function deleteClient(env: Env, id: string) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM consents WHERE client_id = ?").bind(id),
    env.DB.prepare("DELETE FROM access_tokens WHERE client_id = ?").bind(id),
    env.DB.prepare("DELETE FROM auth_codes WHERE client_id = ?").bind(id),
    env.DB.prepare("DELETE FROM clients WHERE id = ?").bind(id),
  ]);
}

// ---- 設定 ----

export type Settings = {
  guild_id: string;
  guild_name: string;
  guild_invite_url: string;
};

const DEFAULT_SETTINGS: Settings = { guild_id: "", guild_name: "", guild_invite_url: "" };

export async function getSettings(env: Env): Promise<Settings> {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of results) if (r.key in s) (s as Record<string, string>)[r.key] = r.value;
  return s;
}

export async function saveSettings(env: Env, s: Settings) {
  await env.DB.batch(
    Object.entries(s).map(([k, v]) =>
      env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(k, v),
    ),
  );
}

export function globalGuild(s: Settings): GlobalGuild {
  return s.guild_id ? { id: s.guild_id, name: s.guild_name || null } : null;
}

// ---- ユーザー ----

export async function getUser(env: Env, id: string): Promise<UserRow | null> {
  return env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>();
}

export async function upsertUser(env: Env, u: { id: string; username: string; global_name: string | null; avatar: string | null }) {
  const t = now();
  await env.DB.prepare(
    `INSERT INTO users (id, username, global_name, avatar, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET username = excluded.username, global_name = excluded.global_name, avatar = excluded.avatar, last_login_at = excluded.last_login_at`,
  )
    .bind(u.id, u.username, u.global_name, u.avatar, t, t)
    .run();
}

// ---- 同意 ----

export type ConsentRow = { client_id: string; scope: string; granted_at: number; last_used_at: number; name: string; home_url: string };

export async function getConsent(env: Env, userId: string, clientId: string) {
  return env.DB.prepare("SELECT scope FROM consents WHERE user_id = ? AND client_id = ?").bind(userId, clientId).first<{ scope: string }>();
}

export async function saveConsent(env: Env, userId: string, clientId: string, scope: string) {
  const t = now();
  await env.DB.prepare(
    `INSERT INTO consents (user_id, client_id, scope, granted_at, last_used_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, client_id) DO UPDATE SET scope = excluded.scope, last_used_at = excluded.last_used_at`,
  )
    .bind(userId, clientId, scope, t, t)
    .run();
}

export async function touchConsent(env: Env, userId: string, clientId: string) {
  await env.DB.prepare("UPDATE consents SET last_used_at = ? WHERE user_id = ? AND client_id = ?").bind(now(), userId, clientId).run();
}

export async function listConsents(env: Env, userId: string): Promise<ConsentRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.client_id, c.scope, c.granted_at, c.last_used_at, cl.name, cl.home_url
     FROM consents c JOIN clients cl ON cl.id = c.client_id WHERE c.user_id = ? ORDER BY c.last_used_at DESC`,
  )
    .bind(userId)
    .all<ConsentRow>();
  return results;
}

export async function revokeConsent(env: Env, userId: string, clientId: string) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM consents WHERE user_id = ? AND client_id = ?").bind(userId, clientId),
    env.DB.prepare("DELETE FROM access_tokens WHERE user_id = ? AND client_id = ?").bind(userId, clientId),
  ]);
}

// ---- 監査ログ ----

export async function audit(env: Env, event: string, opts: { userId?: string | null; clientId?: string | null; detail?: string } = {}) {
  await env.DB.prepare("INSERT INTO audit_log (at, user_id, client_id, event, detail) VALUES (?, ?, ?, ?, ?)")
    .bind(now(), opts.userId ?? null, opts.clientId ?? null, event, opts.detail ?? "")
    .run();
}

export type AuditRow = { id: number; at: number; user_id: string | null; client_id: string | null; event: string; detail: string; username: string | null; client_name: string | null };

export async function recentAudit(env: Env, limit = 50): Promise<AuditRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT a.*, u.username, c.name AS client_name FROM audit_log a
     LEFT JOIN users u ON u.id = a.user_id LEFT JOIN clients c ON c.id = a.client_id
     ORDER BY a.id DESC LIMIT ?`,
  )
    .bind(limit)
    .all<AuditRow>();
  return results;
}

/** 期限切れの行を消す。cron から呼ぶ */
export async function cleanup(env: Env) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM auth_codes WHERE expires_at < ?").bind(t - 3600),
    env.DB.prepare("DELETE FROM access_tokens WHERE expires_at < ?").bind(t),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(t),
    env.DB.prepare("DELETE FROM login_states WHERE expires_at < ?").bind(t),
    env.DB.prepare("DELETE FROM membership_cache WHERE expires_at < ?").bind(t),
    env.DB.prepare("DELETE FROM audit_log WHERE at < ?").bind(t - 90 * 86400),
  ]);
}
