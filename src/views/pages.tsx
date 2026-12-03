import type { FC } from "hono/jsx";
import type { UserRow } from "../env";
import type { ConsentRow } from "../db";
import type { Check } from "../policy";
import { avatarUrl, displayName } from "../discord";
import { Layout } from "./layout";
import { CSS_VERSION } from "../styles";
import { Pass, formatDate, formatTime, type PassCheck } from "./pass";
import { IconArrowRight, IconExternal, IconIdCard, IconImage, IconLogOut, IconTag } from "./icons";

type Base = { user: UserRow | null; admin: boolean };

const holderOf = (u: UserRow) => ({ name: displayName(u), id: u.id, avatar: avatarUrl(u) });
const toPassChecks = (checks: Check[]): PassCheck[] => checks.map((c) => ({ kind: c.kind, label: c.label, state: c.ok ? "ok" : "ng", note: c.note }));

// ---- トップ ----

export const HomePage: FC<Base> = ({ user, admin }) => (
  <Layout title="PhosSSO" user={user} admin={admin}>
    <div class="shell">
      <section class="hero">
        <div>
          <h1 class="title-xl">
            Discord のアカウントで
            <br />
            Phos'Prism のサービスに入る
          </h1>
          <p class="lead">
            PhosSSO は Phos'Prism のサービスに共通のログイン窓口です。Discord でログインすると、サーバーへの参加やロールを確かめたうえで、各サービスへ案内します。
          </p>
          <p class="members-note">PhosSSO は Phos'Prism のメンバー専用です。メンバーではない方は利用できません。</p>
          <div class="actions">
            {user ? (
              <a class="btn btn-primary" href="/account">
                アカウントを開く
                <IconArrowRight />
              </a>
            ) : (
              <a class="btn btn-primary" href="/login?return_to=/account">
                Discord でログイン
              </a>
            )}
            <a class="btn btn-secondary" href="/docs">
              サービスに導入する
            </a>
          </div>
          <p class="hero-note">Discord から受け取るのは、ユーザー ID、表示名、アバターと、指定したサーバーでのロールだけです。</p>
        </div>
        <Pass
          holder={user ? holderOf(user) : null}
          destination="Phos'Prism のサービス"
          checks={[
            { kind: "guild", label: "Phos'Prism のサーバーに参加", state: "ok" },
            { kind: "role", label: "サービスが指定したロールを持っている", state: "ok" },
            { kind: "user", label: "サービスの許可リストに含まれている", state: "idle", note: "サービスが指定したときだけ確かめます" },
          ]}
          stamp={{ text: "通過", tone: "ok" }}
          footnote="見本"
        />
      </section>
      <section class="section">
        <h2 class="h2">しくみ</h2>
        <div class="cols">
          <div>
            <h3>サーバーで絞る</h3>
            <p>PhosSSO 全体で、指定した Discord サーバーに参加している人だけが通れます。サーバーを抜けた人は、次のログインから通れなくなります。</p>
          </div>
          <div>
            <h3>サービスごとに絞る</h3>
            <p>サービスごとに、別のサーバー、特定のロール、特定のユーザーを条件にできます。条件は PhosSSO の管理画面で設定します。</p>
          </div>
          <div>
            <h3>OpenID Connect でつなぐ</h3>
            <p>サービス側は標準の OpenID Connect クライアントとして接続します。Discord のアプリをサービスごとに作る必要はありません。</p>
          </div>
        </div>
      </section>
    </div>
  </Layout>
);

// ---- アカウント ----

export const AccountPage: FC<Base & { me: UserRow; consents: ConsentRow[]; csrf: string }> = ({ user, admin, me, consents, csrf }) => (
  <Layout title="アカウント" user={user} admin={admin} current="account">
    <div class="shell">
      <section class="split">
        <div>
          <h1 class="title">アカウント</h1>
          <p class="lead">PhosSSO にログインしている Discord アカウントと、ログインを許可したサービスの一覧です。</p>

          <div class="block">
            <div class="block-head">
              <h2 class="h2">許可したサービス</h2>
              <span class="mono muted num">{consents.length} 件</span>
            </div>
            <div class="table-wrap">
              {consents.length === 0 ? (
                <div class="empty">まだどのサービスにもログインしていません</div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>サービス</th>
                      <th>最後に使った日</th>
                      <th>
                        <span class="sr-only">操作</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {consents.map((c) => (
                      <tr>
                        <td>{c.home_url ? <a href={c.home_url}>{c.name}</a> : c.name}</td>
                        <td class="mono num muted">{formatDate(c.last_used_at)}</td>
                        <td style="text-align:right">
                          <form class="inline" method="post" action={`/account/consents/${encodeURIComponent(c.client_id)}/revoke`}>
                            <input type="hidden" name="csrf" value={csrf} />
                            <button class="btn btn-ghost btn-sm" type="submit">
                              許可を取り消す
                            </button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <p class="fineprint">許可を取り消すと、次にそのサービスを使うときにもう一度確認します。サービス側のログイン状態は、サービスの画面からログアウトしてください。</p>
          </div>

          <div class="actions">
            <form class="inline" method="post" action="/logout">
              <input type="hidden" name="csrf" value={csrf} />
              <button class="btn btn-secondary" type="submit">
                <IconLogOut />
                ログアウト
              </button>
            </form>
          </div>
        </div>
        <Pass
          holder={holderOf(me)}
          destination="PhosSSO"
          destinationLabel="発行元"
          rows={[
            { term: "ユーザー名", value: <span class="mono">{me.username}</span> },
            { term: "初めてのログイン", value: <span class="mono num">{formatDate(me.created_at)}</span> },
            { term: "許可したサービス", value: <span class="mono num">{consents.length} 件</span> },
          ]}
          stamp={{ text: "ログイン中", tone: "ok" }}
          footnote={formatTime(me.last_login_at)}
        />
      </section>
    </div>
  </Layout>
);

// ---- 同意 ----

export type AuthorizeHidden = Record<string, string>;

const Hidden: FC<{ fields: AuthorizeHidden }> = ({ fields }) => (
  <>
    {Object.entries(fields).map(([k, v]) => (
      <input type="hidden" name={k} value={v} />
    ))}
  </>
);

export const ConsentPage: FC<
  Base & {
    me: UserRow;
    clientName: string;
    clientHome: string;
    scopes: string[];
    checks: Check[];
    fields: AuthorizeHidden;
    csrf: string;
    returnTo: string;
    /** あれば Turnstile のウィジェットを出し、確認が済むまで「許可して続ける」を押せなくする */
    turnstileSiteKey?: string | null;
    error?: string;
  }
> = ({ user, admin, me, clientName, clientHome, scopes, checks, fields, csrf, returnTo, turnstileSiteKey, error }) => (
  <Layout title={`${clientName} へのログイン`} user={user} admin={admin}>
    <div class="shell">
      <section class="split">
        <div>
          <h1 class="title">{clientName} にログインします</h1>
          <p class="lead">
            {clientName} に次の情報を渡します。
            {clientHome && (
              <>
                {" "}
                <span class="mono muted">{new URL(clientHome).host}</span>
              </>
            )}
          </p>
          <ul class="share-list">
            <li>
              <IconIdCard />
              <span>
                Discord のユーザー ID
                <span class="sub mono num">{me.id}</span>
              </span>
            </li>
            {scopes.includes("profile") && (
              <li>
                <IconImage />
                <span>
                  表示名、ユーザー名、アバター
                  <span class="sub">
                    {displayName(me)} / {me.username}
                  </span>
                </span>
              </li>
            )}
            {scopes.includes("roles") && (
              <li>
                <IconTag />
                <span>
                  条件の判定に使ったサーバーでのロール
                  <span class="sub">ロールの ID の一覧です</span>
                </span>
              </li>
            )}
          </ul>
          <p class="fineprint">メールアドレスや、参加しているサーバーの一覧は渡しません。</p>
          {error && (
            <p class="flash flash-ng" role="alert">
              {error}
            </p>
          )}
          <form method="post" action="/authorize">
            <Hidden fields={fields} />
            <input type="hidden" name="csrf" value={csrf} />
            {turnstileSiteKey && (
              <div class="human-check">
                <div
                  class="cf-turnstile"
                  data-sitekey={turnstileSiteKey}
                  data-action="consent"
                  data-theme="dark"
                  data-language="ja"
                  data-callback="phosssoTurnstileOk"
                  data-expired-callback="phosssoTurnstileReset"
                  data-error-callback="phosssoTurnstileReset"
                />
                <p class="hint">人による操作かを確認しています。確認が済むと「許可して続ける」を押せます。</p>
                <script src={`/assets/turnstile.js?v=${CSS_VERSION}`} defer></script>
                <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" defer></script>
              </div>
            )}
            <div class="actions">
              <button class="btn btn-primary" type="submit" name="decision" value="allow" disabled={!!turnstileSiteKey} data-turnstile-submit={turnstileSiteKey ? "" : undefined}>
                許可して続ける
              </button>
              <button class="btn btn-secondary" type="submit" name="decision" value="deny">
                やめる
              </button>
            </div>
          </form>
          <form method="post" action="/switch" style="margin-top:16px">
            <input type="hidden" name="csrf" value={csrf} />
            <input type="hidden" name="return_to" value={returnTo} />
            <button class="btn btn-ghost btn-sm" type="submit">
              別の Discord アカウントを使う
            </button>
          </form>
        </div>
        <Pass holder={holderOf(me)} destination={clientName} checks={toPassChecks(checks)} stamp={{ text: "通過", tone: "ok" }} footnote={formatTime(Math.floor(Date.now() / 1000))} />
      </section>
    </div>
  </Layout>
);

// ---- 拒否 ----

export const DeniedPage: FC<
  Base & {
    me: UserRow;
    clientName: string;
    checks: Check[];
    inviteUrl: string;
    retryUrl: string;
    backUrl: string;
    csrf: string;
  }
> = ({ user, admin, me, clientName, checks, inviteUrl, retryUrl, backUrl, csrf }) => {
  const failed = checks.filter((c) => !c.ok);
  const guildFailed = failed.some((c) => c.kind === "guild");
  return (
    <Layout title="ログインできません" user={user} admin={admin}>
      <div class="shell">
        <section class="split">
          <div>
            <h1 class="title">{clientName} にはこのアカウントで入れません</h1>
            <div class="lead prose">
              <p>
                {displayName(me)} さんの Discord アカウントは、{clientName} の条件のうち {failed.length} 件を満たしていません。満たしていない条件は右の通行証に印を付けています。
              </p>
              {guildFailed ? (
                <p>サーバーに参加してから、もう一度お試しください。参加した直後に入れない場合は、少し待ってから試してください。</p>
              ) : (
                <p>ロールや許可リストは各サービスの管理者が決めています。必要な場合はサービスの管理者に連絡してください。</p>
              )}
            </div>
            <div class="actions">
              {guildFailed && inviteUrl && (
                <a class="btn btn-primary" href={inviteUrl} rel="noopener">
                  サーバーに参加する
                  <IconExternal />
                </a>
              )}
              <a class={guildFailed && inviteUrl ? "btn btn-secondary" : "btn btn-primary"} href={retryUrl}>
                もう一度試す
              </a>
              <a class="btn btn-ghost" href={backUrl}>
                サービスに戻る
              </a>
            </div>
            <form method="post" action="/switch" style="margin-top:16px">
              <input type="hidden" name="csrf" value={csrf} />
              <input type="hidden" name="return_to" value={retryUrl} />
              <button class="btn btn-ghost btn-sm" type="submit">
                別の Discord アカウントでログインする
              </button>
            </form>
          </div>
          <Pass holder={holderOf(me)} destination={clientName} checks={toPassChecks(checks)} stamp={{ text: "通過できません", tone: "ng" }} footnote={formatTime(Math.floor(Date.now() / 1000))} />
        </section>
      </div>
    </Layout>
  );
};

// ---- エラー ----

export const ErrorPage: FC<Base & { heading: string; message: string; detail?: string; action?: { href: string; label: string } }> = ({
  user,
  admin,
  heading,
  message,
  detail,
  action,
}) => (
  <Layout title={heading} user={user} admin={admin}>
    <div class="shell">
      <section class="doc">
        <h1 class="title">{heading}</h1>
        <p class="lead">{message}</p>
        {detail && <pre>{detail}</pre>}
        <div class="actions">
          {action && (
            <a class="btn btn-primary" href={action.href}>
              {action.label}
            </a>
          )}
          <a class="btn btn-secondary" href="/">
            トップに戻る
          </a>
        </div>
      </section>
    </div>
  </Layout>
);
