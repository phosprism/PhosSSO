export type Env = {
  DB: D1Database;
  ISSUER: string;
  DISCORD_CLIENT_ID: string;
  DISCORD_CLIENT_SECRET: string;
  SIGNING_KEY: string;
  ENCRYPTION_KEY: string;
  ADMIN_DISCORD_IDS?: string;
  /** Cloudflare Turnstile のサイトキー。シークレットキーと両方あるときだけ同意画面で確かめる */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
};

export type UserRow = {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
  created_at: number;
  last_login_at: number;
  /** 管理者が利用を止めた日時。NULL なら利用できる */
  disabled_at: number | null;
  disabled_note: string;
};

export type Session = {
  idHash: string;
  csrf: string;
  user: UserRow;
  discordToken: string; // 暗号化されたまま
  expiresAt: number;
};

export type AppEnv = {
  Bindings: Env;
  Variables: { session: Session | null };
};

export function isAdmin(env: Env, userId: string | undefined): boolean {
  if (!userId) return false;
  return (env.ADMIN_DISCORD_IDS ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .includes(userId);
}

export const now = () => Math.floor(Date.now() / 1000);
