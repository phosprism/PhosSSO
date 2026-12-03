import type { FC } from "hono/jsx";
import type { UserRow } from "../env";
import { Layout } from "./layout";
import { CSS_VERSION } from "../styles";
import { IconArrowRight, IconCopy } from "./icons";

export const DocsPage: FC<{ user: UserRow | null; admin: boolean; issuer: string; prompt: string }> = ({ user, admin, issuer, prompt }) => {
  const promptBody = prompt.split(/\n---\n/).slice(1).join("\n---\n").trim();
  const endpoints: [string, string][] = [
    ["Discovery", `${issuer}/.well-known/openid-configuration`],
    ["認可", `${issuer}/authorize`],
    ["トークン", `${issuer}/token`],
    ["UserInfo", `${issuer}/userinfo`],
    ["JWKS", `${issuer}/jwks.json`],
    ["ログアウト", `${issuer}/logout`],
  ];
  return (
    <Layout title="サービスに導入する" user={user} admin={admin} current="docs">
      <div class="shell">
        <article class="doc">
          <h1 class="title">サービスに導入する</h1>
          <p class="lead">
            PhosSSO は OpenID Connect のプロバイダーです。サービス側は標準のライブラリで接続でき、Discord のアプリをサービスごとに作る必要はありません。
          </p>

          <h2>手順</h2>
          <ol>
            <li>PhosSSO の管理者に、サービス名とコールバック URL(redirect_uri)を伝えて、クライアントを登録してもらう。ロールや特定のユーザーで絞りたいときは、そのことも伝える</li>
            <li>
              管理者から <code>client_id</code> と <code>client_secret</code> を受け取る。ブラウザだけで動くアプリはシークレットなしの公開クライアントにして、PKCE を使う
            </li>
            <li>
              OIDC のライブラリに Issuer として <code>{issuer}</code> を設定する。スコープは <code>openid profile</code>、ロールを使うなら <code>roles</code> も加える
            </li>
            <li>
              ID トークンの <code>sub</code> が Discord のユーザー ID です。サービス側のユーザーはこの値で識別する
            </li>
          </ol>

          <h2>エンドポイント</h2>
          <div class="table-wrap">
            <table>
              <tbody>
                {endpoints.map(([k, v]) => (
                  <tr>
                    <td style="width:120px" class="text-2">
                      {k}
                    </td>
                    <td class="mono">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2>スコープとクレーム</h2>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>スコープ</th>
                  <th>クレーム</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="mono">openid</td>
                  <td>
                    <code>sub</code> Discord のユーザー ID。必須のスコープ
                  </td>
                </tr>
                <tr>
                  <td class="mono">profile</td>
                  <td>
                    <code>name</code> 表示名、<code>preferred_username</code> ユーザー名、<code>picture</code> アバターの URL
                  </td>
                </tr>
                <tr>
                  <td class="mono">roles</td>
                  <td>
                    <code>roles</code> 条件の判定に使ったサーバーでのロール ID の配列
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <h2>条件を満たさない人</h2>
          <p>
            PhosSSO が理由を表示します。その人が「サービスに戻る」を選ぶと、redirect_uri に <code>error=access_denied</code> が付いて戻ります。条件はログインのたびに確かめるので、サーバーを抜けた人は次のログインから通れません。
          </p>

          <h2>ロゴ</h2>
          <p>サービスの「PhosSSO でログイン」ボタンなどに使えます。暗い背景には通常版を、明るい背景には明るい背景用を使ってください。</p>
          <div class="logo-grid">
            <figure class="logo-tile logo-tile-dark">
              <img src="/brand/phossso-logo.svg" alt="PhosSSO のロゴ" height="40" />
              <figcaption>
                通常版 <a href="/brand/phossso-logo.svg">SVG</a> <a href="/brand/phossso-logo.png">PNG</a>
              </figcaption>
            </figure>
            <figure class="logo-tile logo-tile-light">
              <img src="/brand/phossso-logo-on-light.svg" alt="明るい背景用の PhosSSO のロゴ" height="40" />
              <figcaption>
                明るい背景用 <a href="/brand/phossso-logo-on-light.svg">SVG</a> <a href="/brand/phossso-logo-on-light.png">PNG</a>
              </figcaption>
            </figure>
            <figure class="logo-tile logo-tile-dark">
              <img src="/icon-192.png" alt="PhosSSO のアイコン" height="56" />
              <figcaption>
                アイコン <a href="/icon-512.png">PNG</a> <a href="/brand/phosprism-mark.svg">SVG</a>
              </figcaption>
            </figure>
          </div>

          <h2>LLM 用の導入プロンプト</h2>
          <p>
            Claude Code などのコーディング用 LLM に、下の文章をそのまま渡すと導入作業を進められます。テキストだけを取り出したいときは{" "}
            <a href="/docs/prompt.md">prompt.md</a> を開いてください。
          </p>
          <div class="code-block">
            <div class="code-head">
              <span class="mono muted">prompt.md</span>
              <button class="btn btn-secondary btn-sm" type="button" data-copy="prompt-text" hidden>
                <IconCopy />
                <span data-copy-label>コピー</span>
              </button>
            </div>
            <pre class="prompt-box">
              <code id="prompt-text">{promptBody}</code>
            </pre>
          </div>
          <div class="actions">
            <a class="btn btn-ghost" href="/docs/prompt.md">
              プロンプトをテキストで開く
              <IconArrowRight />
            </a>
          </div>
        </article>
        <script src={`/assets/copy.js?v=${CSS_VERSION}`} defer></script>
      </div>
    </Layout>
  );
};
