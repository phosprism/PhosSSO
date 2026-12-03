import { Hono, type Context } from "hono";
import type { FC } from "hono/jsx";
import type { AppEnv } from "./env";
import { isAdmin } from "./env";
import {
  audit,
  deleteClient,
  getClient,
  getSettings,
  insertClient,
  listClients,
  recentAudit,
  saveSettings,
  setClientSecret,
  updateClient,
  type AuditRow,
  type Client,
  type ClientInput,
  type Settings,
} from "./db";
import { randomToken, sha256Hex } from "./crypto";
import { checkCsrf } from "./session";
import { isSnowflake, parseIdList } from "./policy";
import { Layout } from "./views/layout";
import { formatTime } from "./views/pass";
import { IconPlus } from "./views/icons";
import { CopyBlock, CopyValue } from "./views/copy";

export const admin = new Hono<AppEnv>();

admin.use("/admin/*", async (c, next) => {
  const s = c.get("session");
  if (!s) return c.redirect(`/login?return_to=${encodeURIComponent(new URL(c.req.url).pathname)}`);
  if (!isAdmin(c.env, s.user.id)) return c.notFound();
  if (c.req.method === "POST") {
    const body = await c.req.parseBody();
    if (!checkCsrf(s, body.csrf)) return c.text("CSRF token mismatch", 400);
  }
  c.header("Cache-Control", "no-store");
  await next();
});
admin.get("/admin", (c) => c.redirect("/admin/"));

// ---- 入力の検証 ----

function validRedirectUri(u: string): boolean {
  try {
    const url = new URL(u);
    if (url.hash) return false;
    if (url.protocol === "https:") return true;
    if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return true;
    // ネイティブアプリのカスタムスキーム(例: com.example.app:/callback)
    return /^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/.test(url.protocol);
  } catch {
    return false;
  }
}

function readClientForm(body: Record<string, unknown>): { input: ClientInput; errors: string[] } {
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string).trim() : "");
  const errors: string[] = [];
  const redirect_uris = [...new Set(str("redirect_uris").split(/\s+/).filter(Boolean))];
  const guild = str("guild_id");
  const role_ids = parseIdList(str("role_ids"));
  const allowed_user_ids = parseIdList(str("allowed_user_ids"));
  const home_url = str("home_url");

  if (!str("name")) errors.push("サービス名を入力してください");
  if (redirect_uris.length === 0) errors.push("戻り先 URL を1つ以上入力してください");
  for (const u of redirect_uris) if (!validRedirectUri(u)) errors.push(`戻り先 URL が正しくありません: ${u}(https、または http://localhost のみ)`);
  if (home_url && !/^https?:\/\//.test(home_url)) errors.push("トップ URL は http(s):// で始めてください");
  if (guild && !isSnowflake(guild)) errors.push("サーバー ID は数字で入力してください");
  for (const id of [...role_ids, ...allowed_user_ids]) if (!isSnowflake(id)) errors.push(`ID が正しくありません: ${id}`);

  return {
    input: {
      name: str("name").slice(0, 80),
      description: str("description").slice(0, 400),
      home_url,
      redirect_uris,
      guild_id: guild || null,
      role_ids,
      allowed_user_ids,
      disabled: body.disabled === "on",
    },
    errors,
  };
}

// ---- 一覧 ----

admin.get("/admin/", async (c) => {
  const s = c.get("session")!;
  const [clients, settings, log] = await Promise.all([listClients(c.env), getSettings(c.env), recentAudit(c.env, 40)]);
  return c.html(<AdminHome c={c} clients={clients} settings={settings} log={log} csrf={s.csrf} flash={c.req.query("saved") ? "設定を保存しました" : undefined} />);
});

admin.post("/admin/settings", async (c) => {
  const body = await c.req.parseBody();
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string).trim() : "");
  const settings: Settings = { guild_id: str("guild_id"), guild_name: str("guild_name").slice(0, 80), guild_invite_url: str("guild_invite_url") };
  const errors: string[] = [];
  if (settings.guild_id && !isSnowflake(settings.guild_id)) errors.push("サーバー ID は数字で入力してください");
  if (settings.guild_invite_url && !/^https:\/\//.test(settings.guild_invite_url)) errors.push("招待 URL は https:// で始めてください");
  if (errors.length) {
    const [clients, log] = await Promise.all([listClients(c.env), recentAudit(c.env, 40)]);
    return c.html(<AdminHome c={c} clients={clients} settings={settings} log={log} csrf={c.get("session")!.csrf} errors={errors} />, 400);
  }
  await saveSettings(c.env, settings);
  await audit(c.env, "settings_updated", { userId: c.get("session")!.user.id, detail: settings.guild_id || "(none)" });
  return c.redirect("/admin/?saved=1");
});

// ---- クライアント ----

admin.get("/admin/clients/new", (c) => c.html(<ClientEditor c={c} csrf={c.get("session")!.csrf} />));

admin.post("/admin/clients", async (c) => {
  const body = await c.req.parseBody();
  const { input, errors } = readClientForm(body);
  const isPublic = body.client_type === "public";
  if (errors.length) return c.html(<ClientEditor c={c} csrf={c.get("session")!.csrf} values={input} isPublic={isPublic} errors={errors} />, 400);
  const id = randomToken(15);
  const secret = isPublic ? null : `phs_${randomToken(32)}`;
  await insertClient(c.env, id, secret ? await sha256Hex(secret) : null, input);
  await audit(c.env, "client_created", { userId: c.get("session")!.user.id, clientId: id });
  const client = (await getClient(c.env, id))!;
  return c.html(<ClientDetail c={c} client={client} csrf={c.get("session")!.csrf} newSecret={secret ?? undefined} newSessionSecret={newSessionSecret()} created />);
});

admin.get("/admin/clients/:id", async (c) => {
  const client = await getClient(c.env, c.req.param("id"));
  if (!client) return c.notFound();
  return c.html(<ClientDetail c={c} client={client} csrf={c.get("session")!.csrf} flash={c.req.query("saved") ? "保存しました" : undefined} />);
});

admin.get("/admin/clients/:id/edit", async (c) => {
  const client = await getClient(c.env, c.req.param("id"));
  if (!client) return c.notFound();
  return c.html(<ClientEditor c={c} csrf={c.get("session")!.csrf} values={client} clientId={client.id} />);
});

admin.post("/admin/clients/:id", async (c) => {
  const id = c.req.param("id");
  const client = await getClient(c.env, id);
  if (!client) return c.notFound();
  const { input, errors } = readClientForm(await c.req.parseBody());
  if (errors.length) return c.html(<ClientEditor c={c} csrf={c.get("session")!.csrf} values={input} clientId={id} errors={errors} />, 400);
  await updateClient(c.env, id, input);
  await audit(c.env, "client_updated", { userId: c.get("session")!.user.id, clientId: id });
  return c.redirect(`/admin/clients/${id}?saved=1`);
});

admin.post("/admin/clients/:id/secret", async (c) => {
  const id = c.req.param("id");
  const client = await getClient(c.env, id);
  if (!client) return c.notFound();
  const secret = `phs_${randomToken(32)}`;
  await setClientSecret(c.env, id, await sha256Hex(secret));
  await audit(c.env, "secret_rotated", { userId: c.get("session")!.user.id, clientId: id });
  return c.html(<ClientDetail c={c} client={(await getClient(c.env, id))!} csrf={c.get("session")!.csrf} newSecret={secret} />);
});

/** サービス側のセッション署名用の値。PhosSSO には保存しない */
function newSessionSecret() {
  return randomToken(32);
}

admin.post("/admin/clients/:id/session-secret", async (c) => {
  const id = c.req.param("id");
  const client = await getClient(c.env, id);
  if (!client) return c.notFound();
  await audit(c.env, "session_secret_generated", { userId: c.get("session")!.user.id, clientId: id });
  return c.html(<ClientDetail c={c} client={client} csrf={c.get("session")!.csrf} newSessionSecret={newSessionSecret()} />);
});

admin.post("/admin/clients/:id/delete", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.parseBody();
  const client = await getClient(c.env, id);
  if (!client) return c.notFound();
  if (body.confirm_name !== client.name) {
    return c.html(<ClientDetail c={c} client={client} csrf={c.get("session")!.csrf} error="確認のためのサービス名が一致しません" />, 400);
  }
  await deleteClient(c.env, id);
  await audit(c.env, "client_deleted", { userId: c.get("session")!.user.id, detail: `${client.name} (${id})` });
  return c.redirect("/admin/");
});

// ---- 画面 ----

type Ctx = { c: Context<AppEnv> };

const AdminLayout: FC<Ctx & { title: string; children?: any }> = ({ c, title, children }) => {
  const s = c.get("session")!;
  return (
    <Layout title={title} user={s.user} admin current="admin">
      <div class="shell">{children}</div>
    </Layout>
  );
};

const Errors: FC<{ errors?: string[] }> = ({ errors }) =>
  errors && errors.length ? (
    <div class="flash flash-ng" role="alert">
      {errors.map((e) => (
        <div>{e}</div>
      ))}
    </div>
  ) : null;

const EVENT_LABELS: Record<string, string> = {
  login: "ログイン",
  logout: "ログアウト",
  authorize: "サービスへ送出",
  authorize_denied: "条件で拒否",
  consent_declined: "同意を拒否",
  consent_revoked: "許可を取り消し",
  token: "トークン発行",
  code_replay: "認可コードの再利用",
  client_created: "クライアント作成",
  client_updated: "クライアント更新",
  client_deleted: "クライアント削除",
  secret_rotated: "シークレット再発行",
  session_secret_generated: "SESSION_SECRET 生成",
  settings_updated: "設定変更",
};

const AdminHome: FC<Ctx & { clients: Client[]; settings: Settings; log: AuditRow[]; csrf: string; flash?: string; errors?: string[] }> = ({ c, clients, settings, log, csrf, flash, errors }) => (
  <AdminLayout c={c} title="管理">
    <div class="page-head">
      <div>
        <h1 class="title">管理</h1>
        <p>PhosSSO に登録したサービスと、全体の参加条件を設定します。</p>
      </div>
      <a class="btn btn-primary" href="/admin/clients/new">
        <IconPlus />
        サービスを登録
      </a>
    </div>
    {flash && <div class="flash">{flash}</div>}
    <Errors errors={errors} />

    <section class="block">
      <div class="block-head">
        <h2 class="h2">サービス</h2>
        <span class="mono muted num">{clients.length} 件</span>
      </div>
      <div class="table-wrap">
        {clients.length === 0 ? (
          <div class="empty">まだサービスがありません。右上の「サービスを登録」から追加します</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>サービス</th>
                <th>種類</th>
                <th>条件</th>
                <th>client_id</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((cl) => (
                <tr>
                  <td>
                    <span class={`dot ${cl.disabled ? "dot-idle" : "dot-ok"}`} />
                    <a href={`/admin/clients/${cl.id}`}>{cl.name}</a>
                  </td>
                  <td class="text-2">{cl.secret_hash ? "機密" : "公開"}</td>
                  <td class="text-2">{ruleSummary(cl)}</td>
                  <td class="mono muted">{cl.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>

    <section class="block">
      <div class="block-head">
        <h2 class="h2">全体の参加条件</h2>
      </div>
      <form class="card form" method="post" action="/admin/settings">
        <input type="hidden" name="csrf" value={csrf} />
        <p class="hint">ここで指定したサーバーに参加している人だけが、すべてのサービスにログインできます。空にすると判定しません。</p>
        <div class="grid-2">
          <div class="field">
            <label for="guild_id">サーバー ID</label>
            <input class="input mono" id="guild_id" name="guild_id" value={settings.guild_id} inputmode="numeric" placeholder="例: 1234567890123456789" />
          </div>
          <div class="field">
            <label for="guild_name">サーバーの表示名</label>
            <input class="input" id="guild_name" name="guild_name" value={settings.guild_name} placeholder="通行証に表示する名前" />
          </div>
        </div>
        <div class="field">
          <label for="guild_invite_url">招待 URL</label>
          <input class="input mono" id="guild_invite_url" name="guild_invite_url" value={settings.guild_invite_url} placeholder="https://discord.gg/..." />
          <span class="hint">参加していない人に表示する「サーバーに参加する」ボタンの行き先です</span>
        </div>
        <div class="form-foot">
          <button class="btn btn-primary" type="submit">
            保存
          </button>
        </div>
      </form>
    </section>

    <section class="block">
      <div class="block-head">
        <h2 class="h2">最近の記録</h2>
        <span class="mono muted">直近 40 件</span>
      </div>
      <div class="table-wrap">
        {log.length === 0 ? (
          <div class="empty">まだ記録がありません</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>日時</th>
                <th>出来事</th>
                <th>ユーザー</th>
                <th>サービス</th>
                <th>詳細</th>
              </tr>
            </thead>
            <tbody>
              {log.map((r) => (
                <tr>
                  <td class="mono num muted">{formatTime(r.at)}</td>
                  <td>
                    <span class={`dot ${r.event === "authorize_denied" || r.event === "code_replay" ? "dot-ng" : "dot-idle"}`} />
                    {EVENT_LABELS[r.event] ?? r.event}
                  </td>
                  <td class="text-2">{r.username ?? <span class="mono muted">{r.user_id ?? ""}</span>}</td>
                  <td class="text-2">{r.client_name ?? ""}</td>
                  <td class="mono muted">{r.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  </AdminLayout>
);

function ruleSummary(cl: Client): string {
  const parts: string[] = [];
  if (cl.guild_id) parts.push("サーバー");
  if (cl.role_ids.length) parts.push(`ロール ${cl.role_ids.length}`);
  if (cl.allowed_user_ids.length) parts.push(`ユーザー ${cl.allowed_user_ids.length}`);
  return parts.length ? parts.join("、") : "全体の条件のみ";
}

const ClientEditor: FC<Ctx & { csrf: string; values?: Partial<ClientInput>; clientId?: string; isPublic?: boolean; errors?: string[] }> = ({
  c,
  csrf,
  values = {},
  clientId,
  isPublic = false,
  errors,
}) => (
  <AdminLayout c={c} title={clientId ? "サービスを編集" : "サービスを登録"}>
    <div class="page-head">
      <div>
        <h1 class="title">{clientId ? "サービスを編集" : "サービスを登録"}</h1>
        <p>{clientId ? values.name : "登録すると client_id、client_secret、サービス用の SESSION_SECRET を作ります。シークレットは一度しか表示しません。"}</p>
      </div>
    </div>
    <Errors errors={errors} />
    <form class="card form block" method="post" action={clientId ? `/admin/clients/${clientId}` : "/admin/clients"}>
      <input type="hidden" name="csrf" value={csrf} />
      <div class="grid-2">
        <div class="field">
          <label for="name">サービス名</label>
          <input class="input" id="name" name="name" value={values.name ?? ""} required maxlength={80} />
          <span class="hint">同意画面と通行証に表示します</span>
        </div>
        <div class="field">
          <label for="home_url">トップ URL</label>
          <input class="input mono" id="home_url" name="home_url" value={values.home_url ?? ""} placeholder="https://example.phosprism.com" />
        </div>
      </div>
      <div class="field">
        <label for="description">メモ</label>
        <input class="input" id="description" name="description" value={values.description ?? ""} maxlength={400} placeholder="管理者向けのメモ。利用者には表示しません" />
      </div>
      <div class="field">
        <label for="redirect_uris">戻り先 URL(redirect_uri)</label>
        <textarea class="textarea" id="redirect_uris" name="redirect_uris" required placeholder="https://example.phosprism.com/api/auth/callback/phossso">
          {(values.redirect_uris ?? []).join("\n")}
        </textarea>
        <span class="hint">1行に1つ。サービスが送ってくる値と完全に一致させます</span>
      </div>
      {!clientId && (
        <div class="field">
          <span class="field-label">クライアントの種類</span>
          <div class="choices">
            <label class="choice">
              <input type="radio" name="client_type" value="confidential" checked={!isPublic} />
              <span>
                機密クライアント
                <span class="sub">サーバーでトークンを受け取るサービス。シークレットを発行します</span>
              </span>
            </label>
            <label class="choice">
              <input type="radio" name="client_type" value="public" checked={isPublic} />
              <span>
                公開クライアント
                <span class="sub">ブラウザやアプリだけで動くもの。シークレットなしで PKCE を必須にします</span>
              </span>
            </label>
          </div>
        </div>
      )}

      <div class="field" style="margin-top:12px">
        <h2 class="h2">このサービスの条件</h2>
        <span class="hint">全体の参加条件に加えて判定します。空の項目は判定しません</span>
      </div>
      <div class="field">
        <label for="guild_id">追加で参加を求めるサーバー ID</label>
        <input class="input mono" id="guild_id" name="guild_id" value={values.guild_id ?? ""} inputmode="numeric" />
        <span class="hint">ロールはこのサーバーで判定します。空なら全体のサーバーで判定します</span>
      </div>
      <div class="grid-2">
        <div class="field">
          <label for="role_ids">ロール ID(どれか1つ)</label>
          <textarea class="textarea" id="role_ids" name="role_ids">
            {(values.role_ids ?? []).join("\n")}
          </textarea>
        </div>
        <div class="field">
          <label for="allowed_user_ids">許可するユーザー ID</label>
          <textarea class="textarea" id="allowed_user_ids" name="allowed_user_ids">
            {(values.allowed_user_ids ?? []).join("\n")}
          </textarea>
        </div>
      </div>
      {clientId && (
        <label class="check-line">
          <input type="checkbox" name="disabled" checked={!!values.disabled} />
          このサービスへのログインを止める
        </label>
      )}
      <div class="form-foot">
        <a class="btn btn-ghost" href={clientId ? `/admin/clients/${clientId}` : "/admin/"}>
          キャンセル
        </a>
        <button class="btn btn-primary" type="submit">
          {clientId ? "保存" : "登録"}
        </button>
      </div>
    </form>
  </AdminLayout>
);

function envBlock(issuer: string, client: Client, secret?: string, sessionSecret?: string) {
  const lines = [`PHOSSSO_ISSUER=${issuer}`, `PHOSSSO_CLIENT_ID=${client.id}`];
  if (secret) lines.push(`PHOSSSO_CLIENT_SECRET=${secret}`);
  if (sessionSecret) lines.push(`SESSION_SECRET=${sessionSecret}`);
  return lines.join("\n");
}

const ClientDetail: FC<
  Ctx & { client: Client; csrf: string; newSecret?: string; newSessionSecret?: string; created?: boolean; flash?: string; error?: string }
> = ({
  c,
  client,
  csrf,
  newSecret,
  newSessionSecret,
  created,
  flash,
  error,
}) => (
  <AdminLayout c={c} title={client.name}>
    <div class="page-head">
      <div>
        <h1 class="title">{client.name}</h1>
        <p>
          <span class={`dot ${client.disabled ? "dot-idle" : "dot-ok"}`} />
          {client.disabled ? "停止中" : "利用中"}
          {client.description && <span class="muted"> / {client.description}</span>}
        </p>
      </div>
      <a class="btn btn-secondary" href={`/admin/clients/${client.id}/edit`}>
        編集
      </a>
    </div>
    {flash && <div class="flash">{flash}</div>}
    {error && <Errors errors={[error]} />}

    {(newSecret || newSessionSecret) && (
      <div class="secret-box block" role="status">
        <h2 class="h2">
          {created ? "登録しました。次の値を控えてください" : newSecret ? "新しいシークレットを発行しました" : "新しい SESSION_SECRET を作りました"}
        </h2>
        <p class="hint">
          この画面を閉じると、もう表示できません。
          {newSecret && !created && "古いシークレットは使えなくなりました。"}
          {newSessionSecret && "SESSION_SECRET はサービスのログイン状態の署名に使う値で、PhosSSO には保存していません。"}
        </p>
        {newSecret && (
          <div class="field">
            <span class="field-label">client_secret</span>
            <CopyValue id="copy-client-secret" value={newSecret} label="client_secret" />
          </div>
        )}
        {newSessionSecret && (
          <div class="field">
            <span class="field-label">SESSION_SECRET</span>
            <CopyValue id="copy-session-secret" value={newSessionSecret} label="SESSION_SECRET" />
          </div>
        )}
        <div class="field">
          <span class="field-label">サービスの環境変数(まとめてコピー)</span>
          <CopyBlock id="copy-env" title=".env" text={envBlock(c.env.ISSUER, client, newSecret, newSessionSecret)} />
        </div>
      </div>
    )}

    <section class="block card">
      <dl class="kv">
        <dt>client_id</dt>
        <dd>
          <CopyValue id="copy-client-id" value={client.id} label="client_id" />
        </dd>
        <dt>種類</dt>
        <dd>{client.secret_hash ? "機密クライアント(client_secret_basic / client_secret_post)" : "公開クライアント(PKCE 必須)"}</dd>
        <dt>Issuer</dt>
        <dd>
          <CopyValue id="copy-issuer" value={c.env.ISSUER} label="Issuer" />
        </dd>
        <dt>戻り先 URL</dt>
        <dd class="mono">
          {client.redirect_uris.map((u) => (
            <div>{u}</div>
          ))}
        </dd>
        <dt>トップ URL</dt>
        <dd class="mono">{client.home_url || <span class="muted">なし</span>}</dd>
        <dt>追加のサーバー</dt>
        <dd class="mono">{client.guild_id || <span class="muted">なし</span>}</dd>
        <dt>ロール</dt>
        <dd class="mono">{client.role_ids.length ? client.role_ids.join(", ") : <span class="muted">判定しない</span>}</dd>
        <dt>許可するユーザー</dt>
        <dd class="mono">{client.allowed_user_ids.length ? client.allowed_user_ids.join(", ") : <span class="muted">判定しない</span>}</dd>
        <dt>更新日時</dt>
        <dd class="mono num">{formatTime(client.updated_at)}</dd>
      </dl>
    </section>

    <section class="block">
      <div class="block-head">
        <h2 class="h2">シークレット</h2>
      </div>
      <form class="card" method="post" action={`/admin/clients/${client.id}/secret`} style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap">
        <input type="hidden" name="csrf" value={csrf} />
        <p class="text-2">
          {client.secret_hash ? "再発行すると、今のシークレットはすぐに使えなくなります。" : "シークレットを発行すると、機密クライアントに切り替わります。"}
        </p>
        <button class="btn btn-secondary" type="submit">
          {client.secret_hash ? "再発行する" : "発行する"}
        </button>
      </form>
      <form class="card" method="post" action={`/admin/clients/${client.id}/session-secret`} style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin-top:12px">
        <input type="hidden" name="csrf" value={csrf} />
        <p class="text-2">サービスのログイン状態の署名に使う SESSION_SECRET を新しく作ります。PhosSSO には保存しません。サービス側で値を変えると、ログイン中の人は全員ログアウトになります。</p>
        <button class="btn btn-secondary" type="submit">
          SESSION_SECRET を作る
        </button>
      </form>
    </section>

    <section class="block">
      <div class="block-head">
        <h2 class="h2">削除</h2>
      </div>
      <form class="card form danger-zone" method="post" action={`/admin/clients/${client.id}/delete`}>
        <input type="hidden" name="csrf" value={csrf} />
        <p class="text-2">削除すると、このサービスへのログインと利用者の同意の記録が消えます。元に戻せません。</p>
        <div class="field">
          <label for="confirm_name">確認のため、サービス名「{client.name}」を入力してください</label>
          <input class="input" id="confirm_name" name="confirm_name" autocomplete="off" />
        </div>
        <div class="form-foot">
          <button class="btn btn-danger" type="submit">
            削除する
          </button>
        </div>
      </form>
    </section>
  </AdminLayout>
);
