import { Hono } from "hono";
import type { AppEnv } from "./env";
import { isAdmin, now } from "./env";
import { audit, getUser, listConsents, revokeConsent, upsertUser } from "./db";
import { randomToken } from "./crypto";
import { DiscordRateLimitError, discordAuthorizeUrl, exchangeCode, fetchUser } from "./discord";
import { checkCsrf, createSession, destroySession, safeReturnTo } from "./session";
import { AccountPage, ErrorPage } from "./views/pages";

export const auth = new Hono<AppEnv>();

const STATE_TTL = 600;

auth.get("/login", async (c) => {
  const returnTo = safeReturnTo(c.req.query("return_to"));
  const state = randomToken(24);
  await c.env.DB.prepare("INSERT INTO login_states (state, return_to, expires_at) VALUES (?, ?, ?)").bind(state, returnTo, now() + STATE_TTL).run();
  c.header("Cache-Control", "no-store");
  return c.redirect(discordAuthorizeUrl(c.env, state));
});

auth.get("/callback", async (c) => {
  const q = c.req.query();
  const base = { user: null, admin: false };
  const state = q.state
    ? await c.env.DB.prepare("DELETE FROM login_states WHERE state = ? AND expires_at > ? RETURNING return_to").bind(q.state, now()).first<{ return_to: string }>()
    : null;
  if (!state) {
    return c.html(<ErrorPage {...base} heading="ログインをやり直してください" message="ログインの手続きの有効期限が切れたか、別の画面から開かれました。最初からやり直してください。" />, 400);
  }
  if (q.error || !q.code) {
    const message = q.error === "access_denied" ? "Discord での認可がキャンセルされました。ログインするには、Discord の画面で「認証」を選んでください。" : "Discord からエラーが返されました。時間をおいて、もう一度お試しください。";
    return c.html(<ErrorPage {...base} heading="ログインできませんでした" message={message} />, 400);
  }

  let tokens, du;
  try {
    tokens = await exchangeCode(c.env, q.code);
    du = await fetchUser(tokens.access_token);
  } catch (e) {
    if (!(e instanceof DiscordRateLimitError)) throw e;
    console.warn(`callback: ${e.message}`);
    c.header("Retry-After", String(Math.max(1, Math.ceil(e.retryAfterMs / 1000))));
    return c.html(
      <ErrorPage
        {...base}
        heading="Discord が混み合っています"
        message="Discord からの応答が混み合っていて、ログインを完了できませんでした。少し待ってからもう一度お試しください。"
        action={{ href: `/login?return_to=${encodeURIComponent(safeReturnTo(state.return_to))}`, label: "もう一度試す" }}
      />,
      503,
    );
  }
  await upsertUser(c.env, du);
  if ((await getUser(c.env, du.id))?.disabled_at) {
    await audit(c.env, "login_blocked", { userId: du.id });
    return c.html(
      <ErrorPage {...base} heading="このアカウントではログインできません" message="PhosSSO の管理者が、このアカウントの利用を止めています。心当たりがない場合は、管理者に連絡してください。" />,
      403,
    );
  }
  await createSession(c, du.id, tokens);
  await audit(c.env, "login", { userId: du.id });
  return c.redirect(safeReturnTo(state.return_to));
});

auth.post("/logout", async (c) => {
  const body = await c.req.parseBody();
  const s = c.get("session");
  if (s && checkCsrf(s, body.csrf)) {
    await audit(c.env, "logout", { userId: s.user.id });
    await destroySession(c);
  }
  return c.redirect("/");
});

/** 別のアカウントでログインし直す */
auth.post("/switch", async (c) => {
  const body = await c.req.parseBody();
  const s = c.get("session");
  const returnTo = safeReturnTo(typeof body.return_to === "string" ? body.return_to : null);
  if (s && checkCsrf(s, body.csrf)) await destroySession(c);
  return c.redirect(`/login?return_to=${encodeURIComponent(returnTo)}`);
});

auth.get("/account", async (c) => {
  const s = c.get("session");
  if (!s) return c.redirect("/login?return_to=/account");
  const consents = await listConsents(c.env, s.user.id);
  return c.html(<AccountPage user={s.user} admin={isAdmin(c.env, s.user.id)} me={s.user} consents={consents} csrf={s.csrf} />);
});

auth.post("/account/consents/:clientId/revoke", async (c) => {
  const s = c.get("session");
  const body = await c.req.parseBody();
  if (!s || !checkCsrf(s, body.csrf)) return c.redirect("/account");
  const clientId = c.req.param("clientId");
  await revokeConsent(c.env, s.user.id, clientId);
  await audit(c.env, "consent_revoked", { userId: s.user.id, clientId });
  return c.redirect("/account");
});
