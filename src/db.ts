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

export type ServiceLink = { name: string; home_url: string };

/** トップページに出すサービス。止めていないもので、トップ URL があるものだけ */
export async function listServiceLinks(env: Env): Promise<ServiceLink[]> {
  const { results } = await env.DB.prepare("SELECT name, home_url FROM clients WHERE disabled = 0 AND home_url != '' ORDER BY name").all<ServiceLink>();
  return results.filter((s) => /^https?:\/\//.test(s.home_url));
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

// ---- ユーザー管理 ----

export type UserListRow = UserRow & { consent_count: number; session_count: number };

/** 管理画面の一覧。q は ID の完全一致か、ユーザー名・表示名の部分一致 */
export async function listUsers(env: Env, q: string, limit = 100): Promise<UserListRow[]> {
  const t = now();
  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const { results } = await env.DB.prepare(
    `SELECT u.*,
       (SELECT COUNT(*) FROM consents c WHERE c.user_id = u.id) AS consent_count,
       (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS session_count
     FROM users u
     WHERE ? = '' OR u.id = ? OR u.username LIKE ? ESCAPE '\\' OR u.global_name LIKE ? ESCAPE '\\'
     ORDER BY u.last_login_at DESC LIMIT ?`,
  )
    .bind(t, q, q, like, like, limit)
    .all<UserListRow>();
  return results;
}

export async function countUsers(env: Env): Promise<{ total: number; disabled: number }> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS total, COUNT(disabled_at) AS disabled FROM users").first<{ total: number; disabled: number }>();
  return r ?? { total: 0, disabled: 0 };
}

export async function countActiveSessions(env: Env, userId: string): Promise<number> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires_at > ?").bind(userId, now()).first<{ n: number }>();
  return r?.n ?? 0;
}

/** PhosSSO のセッションと、サービスに渡したアクセストークン、使われていない認可コードを消す */
function signOutStatements(env: Env, userId: string) {
  return [
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM access_tokens WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM auth_codes WHERE user_id = ? AND used = 0").bind(userId),
  ];
}

export async function signOutUser(env: Env, userId: string) {
  await env.DB.batch(signOutStatements(env, userId));
}

/** 利用を止める。ログイン中のセッションと発行済みのトークンも消す */
export async function disableUser(env: Env, userId: string, note: string) {
  await env.DB.batch([env.DB.prepare("UPDATE users SET disabled_at = ?, disabled_note = ? WHERE id = ?").bind(now(), note, userId), ...signOutStatements(env, userId)]);
}

export async function enableUser(env: Env, userId: string) {
  await env.DB.prepare("UPDATE users SET disabled_at = NULL, disabled_note = '' WHERE id = ?").bind(userId).run();
}

/** ユーザーの記録を消す。セッションと同意は外部キーで一緒に消える。監査ログは残す */
export async function deleteUser(env: Env, userId: string) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM access_tokens WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM auth_codes WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId),
  ]);
}

// ---- 同意 ----

export type ConsentRow = { client_id: string; scope: string; granted_at: number; last_used_at: number; name: string; home_url: string };

export async function getConsent(env: Env, userId: string, clientId: string) {
  return env.DB.prepare("SELECT scope FROM consents WHERE user_id = ? AND client_id = ?").bind(userId, clientId).first<{ scope: string }>();
}

/** このセッションで、このサービスへの「許可」を押したか */
export async function sessionApproved(env: Env, sessionIdHash: string, clientId: string): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT 1 AS ok FROM session_approvals WHERE session_id = ? AND client_id = ?").bind(sessionIdHash, clientId).first());
}

export async function saveSessionApproval(env: Env, sessionIdHash: string, clientId: string) {
  await env.DB.prepare("INSERT INTO session_approvals (session_id, client_id, approved_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET approved_at = excluded.approved_at")
    .bind(sessionIdHash, clientId, now())
    .run();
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

export async function userAudit(env: Env, userId: string, limit = 30): Promise<AuditRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT a.*, u.username, c.name AS client_name FROM audit_log a
     LEFT JOIN users u ON u.id = a.user_id LEFT JOIN clients c ON c.id = a.client_id
     WHERE a.user_id = ? ORDER BY a.id DESC LIMIT ?`,
  )
    .bind(userId, limit)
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
