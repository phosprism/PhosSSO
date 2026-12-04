import { Hono, type Context } from "hono";
import type { AppEnv, Env, Session, UserRow } from "./env";
import { isAdmin, now } from "./env";
import { audit, getClient, getConsent, getSettings, getUser, globalGuild, saveConsent, saveSessionApproval, sessionApproved, touchConsent, type Client } from "./db";
import { pkceS256, randomToken, safeEqual, sha256Hex } from "./crypto";
import { avatarUrl, DiscordAuthError, DiscordRateLimitError, displayName, fetchMemberRoles } from "./discord";
import { d1MembershipStore, resolveMembership } from "./membership";
import { evaluateAccess, guildsToCheck, type Check, type Membership } from "./policy";
import { checkCsrf, discordAccessToken, destroySession } from "./session";
import { publicJwks, signIdToken } from "./jwt";
import { ConsentPage, DeniedPage, ErrorPage } from "./views/pages";
import { turnstileSiteKey, verifyTurnstile, type TurnstileResult } from "./turnstile";

export const SUPPORTED_SCOPES = ["openid", "profile", "roles"] as const;
const CODE_TTL = 60;
const TOKEN_TTL = 3600;

export const oidc = new Hono<AppEnv>();

// ---- メタデータ ----

oidc.get("/.well-known/openid-configuration", (c) => {
  const iss = c.env.ISSUER;
  c.header("Access-Control-Allow-Origin", "*");
  c.header("Cache-Control", "public, max-age=3600");
  return c.json({
    issuer: iss,
    authorization_endpoint: `${iss}/authorize`,
    token_endpoint: `${iss}/token`,
    userinfo_endpoint: `${iss}/userinfo`,
    jwks_uri: `${iss}/jwks.json`,
    end_session_endpoint: `${iss}/logout`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    scopes_supported: SUPPORTED_SCOPES,
    claims_supported: ["sub", "iss", "aud", "exp", "iat", "auth_time", "nonce", "name", "preferred_username", "picture", "roles"],
    token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post", "none"],
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
  });
});

oidc.get("/jwks.json", async (c) => {
  c.header("Access-Control-Allow-Origin", "*");
  c.header("Cache-Control", "public, max-age=3600");
  return c.json(await publicJwks(c.env));
});

// ---- 認可 ----

const AUTHZ_PARAMS = ["client_id", "redirect_uri", "response_type", "scope", "state", "nonce", "code_challenge", "code_challenge_method", "prompt"] as const;
type AuthzParams = Partial<Record<(typeof AUTHZ_PARAMS)[number], string>>;

function pickParams(src: Record<string, unknown>): AuthzParams {
  const p: AuthzParams = {};
  for (const k of AUTHZ_PARAMS) {
    const v = src[k];
    if (typeof v === "string" && v !== "") p[k] = v;
  }
  return p;
}

function authorizeUrl(p: AuthzParams): string {
  const q = new URLSearchParams();
  for (const k of AUTHZ_PARAMS) if (p[k] && k !== "prompt") q.set(k, p[k]!);
  return `/authorize?${q.toString()}`;
}

function redirectWith(env: Env, redirectUri: string, params: Record<string, string | undefined>): Response {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  u.searchParams.set("iss", env.ISSUER);
  return new Response(null, { status: 302, headers: { Location: u.toString(), "Cache-Control": "no-store" } });
}

function base(c: Context<AppEnv>) {
  const s = c.get("session");
  return { user: s?.user ?? null, admin: isAdmin(c.env, s?.user.id) };
}

type Prepared = {
  client: Client;
  session: Session;
  scope: string[];
  checks: Check[];
  roles: string[];
  params: AuthzParams;
};

/**
 * 認可リクエストを検証し、ログインと条件の判定まで済ませる。
 * 途中で応答が決まったら Response を返す。GET と同意の POST の両方から呼ぶ。
 */
async function prepare(c: Context<AppEnv>, p: AuthzParams): Promise<Response | Prepared> {
  const env = c.env;
  const errorPage = (heading: string, message: string, status: 400 | 403 = 400) => c.html(<ErrorPage {...base(c)} heading={heading} message={message} />, status);

  if (!p.client_id) return errorPage("リクエストが正しくありません", "client_id がありません。ログインを始めたサービスの設定を確認してください。");
  const client = await getClient(env, p.client_id);
  if (!client || client.disabled) return errorPage("このサービスは登録されていません", "PhosSSO にこのサービスが登録されていないか、停止されています。サービスの管理者に連絡してください。");
  if (!p.redirect_uri || !client.redirect_uris.includes(p.redirect_uri))
    return errorPage("戻り先が登録されていません", "このサービスの戻り先 URL(redirect_uri)が PhosSSO に登録されたものと一致しません。サービスの管理者に連絡してください。");

  const back = (error: string, description?: string) => redirectWith(env, p.redirect_uri!, { error, error_description: description, state: p.state });

  if (p.response_type !== "code") return back("unsupported_response_type", "response_type must be code");
  const requested = (p.scope ?? "").split(/\s+/).filter(Boolean);
  if (!requested.includes("openid")) return back("invalid_scope", "openid scope is required");
  const scope = SUPPORTED_SCOPES.filter((s) => requested.includes(s));
  if (p.code_challenge_method && p.code_challenge_method !== "S256") return back("invalid_request", "code_challenge_method must be S256");
  if (p.code_challenge && !p.code_challenge_method) return back("invalid_request", "code_challenge_method is required");
  if (!client.secret_hash && !p.code_challenge) return back("invalid_request", "PKCE is required for public clients");

  const session = c.get("session");
  const loginUrl = `/login?return_to=${encodeURIComponent(authorizeUrl(p))}`;
  if (!session) {
    if (p.prompt === "none") return back("login_required");
    return c.redirect(loginUrl);
  }

  const settings = await getSettings(env);
  const global = globalGuild(settings);
  let membership: Membership;
  try {
    // 直前(60秒以内)の確認結果があれば Discord に問い合わせない。GET の結果を POST で使い回すため
    let token: string | null | undefined;
    membership = await resolveMembership({
      store: d1MembershipStore(env.DB),
      sessionId: session.idHash,
      guildIds: guildsToCheck(global, client),
      now: now(),
      fetchRoles: async (guildId) => {
        if (token === undefined) token = await discordAccessToken(env, session);
        if (!token) throw new DiscordAuthError("no token");
        return fetchMemberRoles(token, guildId);
      },
    });
  } catch (e) {
    if (e instanceof DiscordRateLimitError) {
      console.warn(`authorize: ${e.message}`);
      if (p.prompt === "none") return back("temporarily_unavailable", "Discord is rate limiting requests. Try again later.");
      return rateLimitedPage(c, authorizeUrl(p), e.retryAfterMs);
    }
    if (!(e instanceof DiscordAuthError)) throw e;
    await destroySession(c);
    if (p.prompt === "none") return back("login_required");
    return c.redirect(loginUrl);
  }

  const result = evaluateAccess({ userId: session.user.id, global, rules: client, membership });
  if (!result.allowed) {
    const failed = result.checks.filter((x) => !x.ok).map((x) => x.kind);
    await audit(env, "authorize_denied", { userId: session.user.id, clientId: client.id, detail: failed.join(",") });
    if (p.prompt === "none") return back("access_denied", "conditions not met");
    const backUrl = new URL(p.redirect_uri);
    backUrl.searchParams.set("error", "access_denied");
    backUrl.searchParams.set("error_description", "conditions not met");
    if (p.state) backUrl.searchParams.set("state", p.state);
    backUrl.searchParams.set("iss", env.ISSUER);
    return c.html(
      <DeniedPage
        {...base(c)}
        me={session.user}
        clientName={client.name}
        checks={result.checks}
        inviteUrl={settings.guild_invite_url}
        retryUrl={authorizeUrl(p)}
        backUrl={backUrl.toString()}
        csrf={session.csrf}
      />,
      403,
    );
  }

  return { client, session, scope, checks: result.checks, roles: result.roles, params: p };
}

/** Discord のレート制限が解けないときの画面。500 ではなく 503 で、やり直しのリンクを付ける */
function rateLimitedPage(c: Context<AppEnv>, retryUrl: string, retryAfterMs: number) {
  c.header("Retry-After", String(Math.max(1, Math.ceil(retryAfterMs / 1000))));
  c.header("Cache-Control", "no-store");
  return c.html(
    <ErrorPage
      {...base(c)}
      heading="Discord が混み合っています"
      message="Discord からの応答が混み合っていて、サーバーへの参加を確認できませんでした。少し待ってからもう一度お試しください。"
      action={{ href: retryUrl, label: "もう一度試す" }}
    />,
    503,
  );
}

async function issueCode(env: Env, prep: Prepared): Promise<Response> {
  const code = randomToken(32);
  const t = now();
  const { client, session, params: p } = prep;
  await env.DB.prepare(
    `INSERT INTO auth_codes (code_hash, client_id, user_id, redirect_uri, scope, nonce, code_challenge, roles, auth_time, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(await sha256Hex(code), client.id, session.user.id, p.redirect_uri!, prep.scope.join(" "), p.nonce ?? null, p.code_challenge ?? null, JSON.stringify(prep.roles), session.user.last_login_at, t + CODE_TTL)
    .run();
  await touchConsent(env, session.user.id, client.id);
  await audit(env, "authorize", { userId: session.user.id, clientId: client.id, detail: prep.scope.join(" ") });
  return redirectWith(env, p.redirect_uri!, { code, state: p.state });
}

function consentCovers(granted: string, requested: string[]) {
  const g = new Set(granted.split(" "));
  return requested.every((s) => g.has(s));
}

oidc.get("/authorize", async (c) => {
  const prep = await prepare(c, pickParams(c.req.query()));
  if (prep instanceof Response) return prep;
  const consent = await getConsent(c.env, prep.session.user.id, prep.client.id);
  const consented = !!consent && consentCovers(consent.scope, prep.scope) && prep.params.prompt !== "consent";
  // 同意済みでも、画面を出さずに通すのは、このセッションで一度「許可」を押したサービスだけ。
  // ログアウトしてログインし直したあとの最初の1回は、同意画面を出す
  if (consented && (await sessionApproved(c.env, prep.session.idHash, prep.client.id))) return issueCode(c.env, prep);
  if (prep.params.prompt === "none") return redirectWith(c.env, prep.params.redirect_uri!, { error: "consent_required", state: prep.params.state });
  // 以前に許可したサービスなら、同意画面で自動で「許可して続ける」を押す
  return renderConsent(c, prep, undefined, consented);
});

const TURNSTILE_ERRORS: Record<Exclude<TurnstileResult, "ok">, string> = {
  failed: "人による操作かを確認できませんでした。もう一度確認してから「許可して続ける」を押してください。",
  unavailable: "Cloudflare の確認サービスに接続できませんでした。少し待ってから、もう一度お試しください。",
};

function renderConsent(c: Context<AppEnv>, prep: Prepared, turnstile?: Exclude<TurnstileResult, "ok">, autoContinue = false) {
  const fields: Record<string, string> = {};
  for (const k of AUTHZ_PARAMS) if (prep.params[k] && k !== "prompt") fields[k] = prep.params[k]!;
  c.header("Cache-Control", "no-store");
  return c.html(
    <ConsentPage
      {...base(c)}
      me={prep.session.user}
      clientName={prep.client.name}
      clientHome={safeHome(prep.client.home_url)}
      scopes={prep.scope}
      checks={prep.checks}
      fields={fields}
      csrf={prep.session.csrf}
      returnTo={authorizeUrl(prep.params)}
      turnstileSiteKey={turnstileSiteKey(c.env)}
      error={turnstile && TURNSTILE_ERRORS[turnstile]}
      autoContinue={autoContinue && !turnstile}
    />,
    turnstile === "failed" ? 400 : turnstile === "unavailable" ? 503 : 200,
  );
}

function safeHome(url: string): string {
  try {
    return url ? new URL(url).toString() : "";
  } catch {
    return "";
  }
}

oidc.post("/authorize", async (c) => {
  const body = await c.req.parseBody();
  if (!checkCsrf(c.get("session"), body.csrf)) {
    return c.html(<ErrorPage {...base(c)} heading="操作を確認できませんでした" message="ページの有効期限が切れたか、別の画面から送信されました。サービスからもう一度ログインしてください。" />, 400);
  }
  const p = pickParams(body);
  const allow = body.decision === "allow";
  // 許可のときだけ、Discord に問い合わせる前に Turnstile のトークンを確かめる。やめるときは確かめない
  const human: TurnstileResult = allow && turnstileSiteKey(c.env) ? await verifyTurnstile(c.env, body["cf-turnstile-response"], c.req.header("CF-Connecting-IP") ?? null) : "ok";
  const prep = await prepare(c, p);
  if (prep instanceof Response) return prep;
  if (!allow) {
    await audit(c.env, "consent_declined", { userId: prep.session.user.id, clientId: prep.client.id });
    return redirectWith(c.env, p.redirect_uri!, { error: "access_denied", error_description: "user declined", state: p.state });
  }
  if (human !== "ok") {
    await audit(c.env, "turnstile_failed", { userId: prep.session.user.id, clientId: prep.client.id, detail: human });
    return renderConsent(c, prep, human);
  }
  await saveConsent(c.env, prep.session.user.id, prep.client.id, prep.scope.join(" "));
  await saveSessionApproval(c.env, prep.session.idHash, prep.client.id);
  return issueCode(c.env, prep);
});

// ---- トークン ----

function tokenError(c: Context<AppEnv>, error: string, description: string, status: 400 | 401 = 400) {
  c.header("Cache-Control", "no-store");
  c.header("Access-Control-Allow-Origin", "*");
  if (status === 401) c.header("WWW-Authenticate", 'Basic realm="PhosSSO"');
  return c.json({ error, error_description: description }, status);
}

function formDecode(s: string) {
  return decodeURIComponent(s.replace(/\+/g, " "));
}

oidc.options("/token", (c) => corsPreflight(c));
oidc.options("/userinfo", (c) => corsPreflight(c));

function corsPreflight(c: Context<AppEnv>) {
  return c.body(null, 204, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
  });
}

oidc.post("/token", async (c) => {
  const env = c.env;
  const ct = c.req.header("content-type") ?? "";
  if (!ct.includes("application/x-www-form-urlencoded")) return tokenError(c, "invalid_request", "content-type must be application/x-www-form-urlencoded");
  const body: Record<string, string> = {};
  new URLSearchParams(await c.req.text()).forEach((v, k) => {
    if (!(k in body)) body[k] = v;
  });

  // クライアント認証
  let clientId = body.client_id;
  let secret = body.client_secret;
  const authz = c.req.header("authorization");
  if (authz?.startsWith("Basic ")) {
    let decoded = "";
    try {
      decoded = atob(authz.slice(6).trim());
    } catch {
      return tokenError(c, "invalid_client", "malformed basic auth", 401);
    }
    const i = decoded.indexOf(":");
    if (i < 0) return tokenError(c, "invalid_client", "malformed basic auth", 401);
    clientId = formDecode(decoded.slice(0, i));
    secret = formDecode(decoded.slice(i + 1));
  }
  if (!clientId) return tokenError(c, "invalid_client", "client authentication required", 401);
  const client = await getClient(env, clientId);
  if (!client || client.disabled) return tokenError(c, "invalid_client", "unknown client", 401);
  if (client.secret_hash) {
    if (!secret || !safeEqual(await sha256Hex(secret), client.secret_hash)) return tokenError(c, "invalid_client", "client authentication failed", 401);
  } else if (secret) {
    return tokenError(c, "invalid_client", "public client must not send a secret", 401);
  }

  if (body.grant_type !== "authorization_code") return tokenError(c, "unsupported_grant_type", "only authorization_code is supported");
  if (!body.code) return tokenError(c, "invalid_request", "code is required");

  const codeHash = await sha256Hex(body.code);
  const row = await env.DB.prepare("SELECT * FROM auth_codes WHERE code_hash = ?").bind(codeHash).first<{
    client_id: string;
    user_id: string;
    redirect_uri: string;
    scope: string;
    nonce: string | null;
    code_challenge: string | null;
    roles: string;
    auth_time: number;
    expires_at: number;
    used: number;
  }>();
  if (!row || row.client_id !== client.id) return tokenError(c, "invalid_grant", "invalid code");

  const t = now();
  const claim = await env.DB.prepare("UPDATE auth_codes SET used = 1 WHERE code_hash = ? AND used = 0 AND expires_at > ?").bind(codeHash, t).run();
  if (claim.meta.changes !== 1) {
    if (row.used) {
      // 使い回された認可コード。発行済みのトークンも無効にする
      await env.DB.prepare("DELETE FROM access_tokens WHERE client_id = ? AND user_id = ?").bind(client.id, row.user_id).run();
      await audit(env, "code_replay", { userId: row.user_id, clientId: client.id });
    }
    return tokenError(c, "invalid_grant", "code expired or already used");
  }
  if (body.redirect_uri !== row.redirect_uri) return tokenError(c, "invalid_grant", "redirect_uri mismatch");
  if (row.code_challenge) {
    if (!body.code_verifier || !safeEqual(await pkceS256(body.code_verifier), row.code_challenge)) return tokenError(c, "invalid_grant", "PKCE verification failed");
  } else if (body.code_verifier) {
    return tokenError(c, "invalid_grant", "code_verifier sent without code_challenge");
  }

  const user = await getUser(env, row.user_id);
  if (!user || user.disabled_at) return tokenError(c, "invalid_grant", "user not found or disabled");
  const scope = row.scope.split(" ");
  const roles = JSON.parse(row.roles) as string[];

  const accessToken = randomToken(32);
  await env.DB.prepare("INSERT INTO access_tokens (token_hash, client_id, user_id, scope, roles, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(await sha256Hex(accessToken), client.id, user.id, row.scope, row.roles, t + TOKEN_TTL)
    .run();

  const idToken = await signIdToken(
    env,
    {
      sub: user.id,
      aud: client.id,
      auth_time: row.auth_time,
      ...(row.nonce ? { nonce: row.nonce } : {}),
      ...userClaims(user, scope, roles),
    },
    TOKEN_TTL,
  );

  await audit(env, "token", { userId: user.id, clientId: client.id });
  c.header("Cache-Control", "no-store");
  c.header("Pragma", "no-cache");
  c.header("Access-Control-Allow-Origin", "*");
  return c.json({ access_token: accessToken, token_type: "Bearer", expires_in: TOKEN_TTL, id_token: idToken, scope: row.scope });
});

export function userClaims(user: UserRow, scope: string[], roles: string[]) {
  const claims: Record<string, unknown> = {};
  if (scope.includes("profile")) {
    claims.name = displayName(user);
    claims.preferred_username = user.username;
    claims.picture = avatarUrl(user);
  }
  if (scope.includes("roles")) claims.roles = roles;
  return claims;
}

// ---- UserInfo ----

async function userinfo(c: Context<AppEnv>) {
  c.header("Access-Control-Allow-Origin", "*");
  c.header("Cache-Control", "no-store");
  const authz = c.req.header("authorization") ?? "";
  const token = authz.startsWith("Bearer ") ? authz.slice(7).trim() : "";
  const fail = () => {
    c.header("WWW-Authenticate", 'Bearer error="invalid_token"');
    return c.json({ error: "invalid_token" }, 401);
  };
  if (!token) return fail();
  const row = await c.env.DB.prepare("SELECT * FROM access_tokens WHERE token_hash = ? AND expires_at > ?")
    .bind(await sha256Hex(token), now())
    .first<{ user_id: string; scope: string; roles: string }>();
  if (!row) return fail();
  const user = await getUser(c.env, row.user_id);
  if (!user || user.disabled_at) return fail();
  return c.json({ sub: user.id, ...userClaims(user, row.scope.split(" "), JSON.parse(row.roles)) });
}
oidc.get("/userinfo", userinfo);
oidc.post("/userinfo", userinfo);

// ---- ログアウト(RP から) ----

oidc.get("/logout", async (c) => {
  const q = c.req.query();
  let target = "/";
  if (q.client_id && q.post_logout_redirect_uri) {
    const client = await getClient(c.env, q.client_id);
    const allowed = client ? [...client.redirect_uris, client.home_url].filter(Boolean) : [];
    if (allowed.includes(q.post_logout_redirect_uri)) {
      const u = new URL(q.post_logout_redirect_uri);
      if (q.state) u.searchParams.set("state", q.state);
      target = u.toString();
    }
  }
  const s = c.get("session");
  if (s) await audit(c.env, "logout", { userId: s.user.id, clientId: q.client_id ?? null });
  await destroySession(c);
  return c.redirect(target);
});
