# PhosSSO

Discord アカウントでログインする SSO。サービスごとに Discord アプリを作らなくても、PhosSSO に登録するだけで「Discord でログイン」を付けられるようにする。

- 本番: https://sso.phosprism.com (Cloudflare Workers、カスタムドメイン)
- リポジトリ: https://github.com/phosprism/PhosSSO (public)
- デザインの方針は [design.md](design.md) にある。画面を変更する前に読む

## 仕組み

PhosSSO は OpenID Connect のプロバイダーとして動き、上流の認証に Discord OAuth2 を使う。各サービスは普通の OIDC クライアントとして PhosSSO につなぐ。

```
サービス --(OIDC: authorize / token / userinfo)--> PhosSSO --(OAuth2)--> Discord
```

1. サービスが `/authorize` にリダイレクトする
2. PhosSSO にセッションがなければ Discord のログインへ送る(scope は `identify guilds.members.read`)
3. ログイン後、アクセス条件を判定する(下記)。満たさなければ理由を表示して止める
4. 同意画面を出し、認可コードを発行してサービスへ戻す。同意画面では Cloudflare Turnstile で人による操作かを確かめ、確認が済むまで「許可して続ける」を押せない(下記)
5. サービスは `/token` で ID トークン(RS256)とアクセストークンを受け取る

### ユーザーの管理

管理画面の「ユーザー」で、ログインしたことのある人を一覧し、名前か Discord ID で探せる。1人ごとに次の操作ができる。

- ログアウトさせる: PhosSSO のセッション、発行済みのアクセストークン、未使用の認可コードを消す。サービス側のログイン状態はサービスの期限まで残る
- 利用を止める: `users.disabled_at` を入れ、上と同じものを消す。止めた人は `/callback` でセッションを作らずに止めていると伝え、`/token` と `/userinfo` も通さない。止めたかどうかは、参加条件の判定(`policy.ts`)とは別に、ログインとトークンの発行のときに確かめる
- サービスの許可を取り消す: 同意とそのサービスのアクセストークンを消す
- 削除する: ユーザーの行と関連する行を消す。監査ログは残す。次に Discord でログインすれば新しく作られるので、ログインさせたくないときは止める

自分自身と `ADMIN_DISCORD_IDS` に入っている管理者は、止めることも削除することもできない。

### 同意画面を出すとき

同意画面を出さずに通すのは、同意済みで、しかもこの PhosSSO のセッションで一度「許可」を押したサービスだけにする。押した記録は D1 の `session_approvals` にセッションごとに持ち、ログアウトや期限切れでセッションが消えると一緒に消える。そのため、ログインし直したあとの最初の1回は、同意済みのサービスでも同意画面が出る。

- 同意済みのサービスなら、同意画面で自動で「許可して続ける」を押す。Turnstile の確認が済むと、ボタンの文字を隠して白い点を3つ動かし、3秒後に押す。「自動で続けない」で止められる(`/assets/consent.js`)。手で押したときも、送信中は同じ点を出す
- `prompt=consent` のときと、Turnstile の確認に失敗して出し直したときは、自動では押さない
- 新しいセッションで `prompt=none` なら、同意済みでも `consent_required` で戻す

### 同意画面の Turnstile

`TURNSTILE_SITE_KEY` と `TURNSTILE_SECRET_KEY` の両方があるときだけ使う。どちらかがなければウィジェットを出さず、今までどおり押せる(ローカル開発向け)。

- 画面: ウィジェットを同意のフォームに置き、「許可して続ける」は `disabled` で出す。確認が済むと `/assets/consent.js` が押せるようにし、期限切れや失敗でまた押せなくする。「やめる」はいつでも押せる
- サーバー: 「許可」の POST で `cf-turnstile-response` を siteverify に送って確かめる(`src/turnstile.ts`)。ボタンを押せないようにするのはブラウザの中だけなので、通すかどうかはこの確認で決める。action が `consent` 以外のトークンは通さない
- 失敗したら同意画面を 400 で出し直す。Cloudflare に接続できなければ 503。監査ログには `turnstile_failed` を残す
- 同意画面を出さないとき(このセッションで許可済みのサービス、`prompt=none`)は確かめない

### アクセス条件

条件は2段で、どちらも満たしたときだけ通す。

- 全体の条件: 管理画面の「設定」で決める Discord サーバーに参加していること。未設定なら判定しない
- サービスごとの条件: クライアントごとに次を設定できる。空の項目は判定しない
  - `guild_id`: このサーバーに参加していること
  - `role_ids`: 上のサーバー(未設定なら全体のサーバー)で、どれか1つのロールを持っていること
  - `allowed_user_ids`: この Discord ユーザー ID のどれかであること

サーバー参加の判定は `/authorize` のときに Discord API (`GET /users/@me/guilds/{guild_id}/member`) で確かめる。判定の実装は `src/policy.ts` にまとめてある。

この API はレート制限が厳しく、同意画面の GET と「許可」の POST で続けて呼ぶと 429 になる。そのため確認結果をセッションごとに D1 の `membership_cache` に保存し、参加している結果は60秒、参加していない結果は10秒だけ使い回す(`src/membership.ts`)。サーバーを抜けた人は、この期限が切れたあとのログインから通らなくなる。期限は長くしない。

Discord の 429 は retry-after のとおりに待ってやり直すが、1回2秒・合計3秒を超える待ちになるときは待たずにあきらめ、503 の「Discord が混み合っています」画面を出す(`prompt=none` なら `error=temporarily_unavailable` でサービスへ戻す)。

## 技術構成

- Cloudflare Workers + Hono(JSX でサーバーレンダリング。クライアント JS はコピーボタンと同意画面の小さなスクリプトだけ)
- D1: ユーザー(停止の状態を含む)、セッション(と、そのセッションで許可したサービス)、クライアント、認可コード、アクセストークン、設定、監査ログ
- jose: ID トークンの署名と JWKS
- TypeScript、テストは vitest

```
src/
  index.tsx        ルーティング、セキュリティヘッダー、cron
  oidc.tsx         discovery / authorize / token / userinfo / jwks / logout
  auth.tsx         Discord ログインとコールバック、アカウント画面
  admin.tsx        管理画面(クライアント、全体の条件、ユーザー)
  turnstile.ts     同意画面の Turnstile の確認(siteverify)
  session.ts       PhosSSO のセッションと CSRF、Discord トークンの更新
  discord.ts       Discord API の呼び出し
  policy.ts        アクセス条件の判定(純粋関数)
  membership.ts    サーバー参加確認の結果の使い回し(60秒)
  jwt.ts           ID トークンの署名と JWKS
  crypto.ts        乱数、ハッシュ、AES-GCM、PKCE
  db.ts            D1 のクエリ
  styles.ts        CSS(design.md の値)
  views/           画面(layout, pass, pages, docs, icons)
public/            静的ファイル(ロゴ、アイコン、OGP 画像)。Workers の assets で配信
migrations/        D1 のスキーマ
test/              vitest のテスト。authorize.test.ts は D1 を Node の SQLite で、Discord を fetch のモックで置き換えて /authorize を動かす
scripts/gen-keys.mjs   署名鍵と暗号鍵の生成
scripts/e2e-local.mjs  ローカルの wrangler dev に対する通しテスト
docs/INTEGRATION_PROMPT.md   サービスに導入するときに LLM へ渡すプロンプト(/docs と /docs/prompt.md でも配信)
```

## 環境変数とシークレット

| 名前 | 種類 | 内容 |
| --- | --- | --- |
| `ISSUER` | var | `https://sso.phosprism.com` |
| `DISCORD_CLIENT_ID` | secret | Discord アプリのクライアント ID |
| `DISCORD_CLIENT_SECRET` | secret | Discord アプリのクライアントシークレット |
| `SIGNING_KEY` | secret | ID トークン署名用の RSA 秘密鍵(JWK の JSON)。`npm run keys` で作る |
| `ENCRYPTION_KEY` | secret | Discord トークンを D1 に保存するときの AES-256 鍵(base64)。`npm run keys` で作る |
| `ADMIN_DISCORD_IDS` | secret | 管理画面に入れる Discord ユーザー ID(カンマ区切り) |
| `TURNSTILE_SITE_KEY` | secret | Cloudflare Turnstile のサイトキー。公開される値だが、コミットしないよう secret で入れる |
| `TURNSTILE_SECRET_KEY` | secret | Cloudflare Turnstile のシークレットキー |

Discord アプリのリダイレクト URI には `https://sso.phosprism.com/callback` を登録する。ローカルでは `http://localhost:8787/callback`。

ローカル開発では `.dev.vars` に同じ名前で書く(コミットしない)。

## コマンド

```bash
npm install
npm run keys                 # SIGNING_KEY と ENCRYPTION_KEY を生成して表示
npm run db:migrate:local     # ローカル D1 にスキーマを適用
npm run dev                  # wrangler dev
npm test                     # vitest
node scripts/e2e-local.mjs   # npm run dev を起動した状態で、OIDC のフローを通しで確かめる
npm run typecheck            # src と test の両方
```

デプロイはリモートのコマンドで行う。

```bash
npx wrangler d1 migrations apply phossso --remote
npx wrangler deploy
npx wrangler secret put <NAME>
```

## 守ること

- クライアントシークレット、セッション ID、認可コード、アクセストークンは SHA-256 のハッシュだけを D1 に保存する。平文は発行時に一度だけ返す
- Discord のアクセストークンとリフレッシュトークンは AES-GCM で暗号化して保存する
- `redirect_uri` は登録済みの値と完全一致で照合する。前方一致やワイルドカードは使わない
- 認可コードは1回限り、60秒で失効。PKCE(S256)に対応し、シークレットのない公開クライアントでは必須にする
- フォームはすべてセッションに紐づく CSRF トークンを確かめる
- 管理画面は `ADMIN_DISCORD_IDS` に含まれるユーザーだけが開ける
- 画面の文言は日本語。自然な日本語で書き、感嘆符や誇張表現は使わない(natural-japanese スキルの方針に従う)
- 画面のデザインは design.md に従う。unslop スキルのチェックリストで確かめる
