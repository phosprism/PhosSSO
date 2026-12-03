import { Hono } from "hono";
import type { AppEnv, Env } from "./env";
import { isAdmin } from "./env";
import { cleanup } from "./db";
import { loadSession } from "./session";
import { oidc } from "./oidc";
import { auth } from "./auth";
import { admin } from "./admin";
import { css } from "./styles";
import { HomePage, ErrorPage } from "./views/pages";
import { DocsPage } from "./views/docs";
import prompt from "../docs/INTEGRATION_PROMPT.md";

const app = new Hono<AppEnv>();

const CSP = [
  "default-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' https://cdn.discordapp.com data:",
  "script-src 'none'",
  "connect-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

app.use("*", async (c, next) => {
  c.set("session", await loadSession(c));
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Frame-Options", "DENY");
  if (c.env.ISSUER.startsWith("https://")) c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if ((c.res.headers.get("content-type") ?? "").includes("text/html")) c.header("Content-Security-Policy", CSP);
});

app.get("/", (c) => {
  const s = c.get("session");
  return c.html(<HomePage user={s?.user ?? null} admin={isAdmin(c.env, s?.user.id)} />);
});

app.get("/docs", (c) => {
  const s = c.get("session");
  return c.html(<DocsPage user={s?.user ?? null} admin={isAdmin(c.env, s?.user.id)} issuer={c.env.ISSUER} prompt={prompt} />);
});

app.get("/docs/prompt.md", (c) => {
  const body = prompt.split(/\n---\n/).slice(1).join("\n---\n").trim() + "\n";
  return c.body(body, 200, { "Content-Type": "text/markdown; charset=utf-8", "Access-Control-Allow-Origin": "*" });
});

app.get("/assets/app.css", (c) =>
  c.body(css, 200, { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=31536000, immutable" }),
);

const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#f0b45a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 13.5 8.6 12"/><path d="M11 4.5 17.5 18h-13z"/><path d="M14.2 11.2 22.5 8"/><path d="M14.8 12.4 22.5 12.4"/><path d="M15.4 13.6 22.5 16.8"/></svg>`;
app.get("/favicon.svg", (c) => c.body(FAVICON, 200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" }));
app.get("/favicon.ico", (c) => c.redirect("/favicon.svg", 301));
app.get("/robots.txt", (c) => c.text("User-agent: *\nDisallow: /\nAllow: /$\nAllow: /docs\n"));

app.route("/", oidc);
app.route("/", auth);
app.route("/", admin);

app.notFound((c) => {
  const s = c.get("session");
  return c.html(<ErrorPage user={s?.user ?? null} admin={isAdmin(c.env, s?.user.id)} heading="ページが見つかりません" message="URL が正しいか確認してください。" />, 404);
});

app.onError((err, c) => {
  console.error(err);
  const s = c.get("session");
  return c.html(
    <ErrorPage user={s?.user ?? null} admin={isAdmin(c.env, s?.user.id)} heading="問題が起きました" message="処理の途中でエラーが起きました。時間をおいて、もう一度お試しください。" />,
    500,
  );
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(cleanup(env));
  },
} satisfies ExportedHandler<Env>;

export { app };
