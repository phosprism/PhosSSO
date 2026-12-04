import { Hono } from "hono";
import type { AppEnv, Env } from "./env";
import { isAdmin } from "./env";
import { cleanup, listServiceLinks } from "./db";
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
  "script-src 'self' https://challenges.cloudflare.com",
  "frame-src https://challenges.cloudflare.com",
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

app.get("/", async (c) => {
  const s = c.get("session");
  // サービスの一覧はログインした人にだけ出す
  const services = s ? await listServiceLinks(c.env) : [];
  if (s) c.header("Cache-Control", "no-store");
  return c.html(<HomePage user={s?.user ?? null} admin={isAdmin(c.env, s?.user.id)} services={services} />);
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

// コピーボタン。data-copy に指定した要素の文字をクリップボードへ入れる
const COPY_JS = `function fallbackCopy(text) {
  var ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  var ok = false;
  try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
  document.body.removeChild(ta);
  return ok;
}
document.querySelectorAll("[data-copy]").forEach(function (btn) {
  var target = document.getElementById(btn.getAttribute("data-copy"));
  var label = btn.querySelector("[data-copy-label]");
  if (!target) return;
  btn.hidden = false;
  var timer;
  function done(ok) {
    if (ok) btn.setAttribute("data-state", "done"); else btn.removeAttribute("data-state");
    label.textContent = ok ? "コピーしました" : "コピーできませんでした";
    clearTimeout(timer);
    timer = setTimeout(function () { btn.removeAttribute("data-state"); label.textContent = "コピー"; }, 2000);
  }
  btn.addEventListener("click", function () {
    var text = target.value !== undefined ? target.value : target.textContent;
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallbackCopy(text)); });
    } else {
      done(fallbackCopy(text));
    }
  });
});
`;
app.get("/assets/copy.js", (c) =>
  c.body(COPY_JS, 200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=31536000, immutable" }),
);

// 同意画面のスクリプト。
// - Turnstile の確認が済んだら「許可して続ける」を押せるようにし、期限切れや失敗でまた押せなくする
// - 以前に許可したサービス(data-auto)なら、押せるようになったらボタンの中で白い点を動かし、数秒後に自動で押す。
//   「自動で続けない」で止められる
// - 送信するときも、ボタンの中に白い点を出す(二度押しも防ぐ)
const CONSENT_JS = `(function () {
  var form = document.querySelector("[data-consent-form]");
  if (!form) return;
  var allow = form.querySelector("[data-allow]");
  var usesTurnstile = form.hasAttribute("data-turnstile");
  var auto = form.hasAttribute("data-auto");
  var cancel = form.querySelector("[data-auto-cancel]");
  var timer = null;
  var stopped = false;
  var WAIT_MS = 3000;

  function loading(on) {
    if (on) { allow.setAttribute("data-loading", ""); allow.setAttribute("aria-busy", "true"); }
    else { allow.removeAttribute("data-loading"); allow.removeAttribute("aria-busy"); }
  }
  function stop() {
    clearTimeout(timer);
    timer = null;
    loading(false);
  }
  function start() {
    if (!auto || stopped || timer) return;
    loading(true);
    timer = setTimeout(function () {
      timer = null;
      if (form.requestSubmit) form.requestSubmit(allow); else allow.click();
    }, WAIT_MS);
  }
  function ready(on) {
    if (usesTurnstile) allow.disabled = !on;
    if (on) start(); else stop();
  }

  form.addEventListener("submit", function (e) {
    if (e.submitter === allow) { clearTimeout(timer); loading(true); }
  });
  if (cancel) {
    cancel.hidden = false;
    cancel.addEventListener("click", function () {
      stopped = true;
      stop();
      cancel.hidden = true;
      cancel.previousElementSibling.textContent = "自動では続けません。内容を確かめてから、ボタンを押してください。";
    });
  }
  // 戻るボタンで戻ってきたときに、点が出たままにしない
  window.addEventListener("pageshow", function (e) { if (e.persisted) { stopped = true; stop(); } });
  window.phosssoTurnstileOk = function () { ready(true); };
  window.phosssoTurnstileReset = function () { ready(false); };
  if (!usesTurnstile) ready(true);
})();
`;
app.get("/assets/consent.js", (c) =>
  c.body(CONSENT_JS, 200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=31536000, immutable" }),
);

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
