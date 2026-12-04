# PhosSSO 導入プロンプト

このプロンプトは、サービスに「Discord でログイン」を付けるときに、コーディング用の LLM(Claude Code など)へそのまま渡すためのものです。`---` から下をコピーして使ってください。

---

あなたは、このリポジトリのサービスに PhosSSO によるログインを組み込みます。PhosSSO は Phos'Prism のサービス共通のログイン窓口で、Discord アカウントでログインさせ、サーバーへの参加やロールを確かめてからサービスに戻します。サービス側から見ると、標準の OpenID Connect プロバイダーです。Discord の OAuth2 を直接呼んだり、Discord のアプリを作ったりはしません。

## PhosSSO の仕様

- Issuer: `https://sso.phosprism.com`
- Discovery: `https://sso.phosprism.com/.well-known/openid-configuration`
- 認可エンドポイント: `https://sso.phosprism.com/authorize`
- トークンエンドポイント: `https://sso.phosprism.com/token`
- UserInfo: `https://sso.phosprism.com/userinfo`
- JWKS: `https://sso.phosprism.com/jwks.json`
- ログアウト: `https://sso.phosprism.com/logout`(`client_id`、`post_logout_redirect_uri`、`state` を受け付ける)
- フロー: Authorization Code フローのみ。PKCE は S256 に対応。リフレッシュトークンは発行しない
- クライアント認証: `client_secret_basic`、`client_secret_post`、`none`(シークレットのない公開クライアント。この場合 PKCE が必須)
- `redirect_uri` は PhosSSO に登録した値と完全一致で照合する
- 認可コードは60秒で失効し、1回しか使えない。アクセストークンと ID トークンの有効期限は1時間
- ID トークンは RS256 で署名される。`nonce` を送れば ID トークンに入る。認可レスポンスには `iss` パラメーターが付く

### スコープとクレーム

| スコープ | 入るクレーム |
| --- | --- |
| `openid`(必須) | `sub`: Discord のユーザー ID(数字の文字列) |
| `profile` | `name`: 表示名、`preferred_username`: Discord のユーザー名、`picture`: アバターの URL |
| `roles` | `roles`: 条件の判定に使ったサーバーで持っているロール ID の配列 |

メールアドレスは提供しない。ユーザーの識別には必ず `sub` を使い、表示名やユーザー名をキーにしない(変更されるため)。

### アクセス条件と断られたとき

PhosSSO は、全体で決めた Discord サーバーへの参加と、サービスごとに決めた条件(別のサーバー、ロール、許可するユーザー ID)を、ログインのたびに確かめる。条件を満たさない人には PhosSSO の画面で理由を伝える。その人が「サービスに戻る」を選ぶか、同意画面で「やめる」を選ぶと、サービスの `redirect_uri` に `error=access_denied` が付いて戻ってくる。この場合はエラーで落とさず、「ログインできませんでした」と再試行のリンクを表示する。

条件の判定はログインのときだけ行われる。サーバーを抜けた人を早めに締め出したいなら、サービス側のセッションの期限を短め(たとえば7日)にして、切れたら PhosSSO にもう一度送る。PhosSSO にログイン済みで、そのログインのあいだに一度許可していれば、画面は出ずにすぐ戻ってくる。PhosSSO からログアウトしてログインし直したあとの最初の1回は同意画面が出る。以前に許可したサービスなら、その画面は自動で続く。そのため `prompt=none` は、ログインし直したあとは `consent_required` で戻ることがある。この場合は `prompt` を付けずにもう一度送る。

## 進め方

1. 作業を始める前に、人間に次を確認する。分からないものは推測で埋めない
   - PhosSSO の管理者から受け取った `client_id`、あれば `client_secret`、サービス用の `SESSION_SECRET`。管理画面でまとめた `.env` の形で受け取ることが多い
   - このサービスのコールバック URL(`redirect_uri`)。PhosSSO 側に登録済みか。まだなら、使う URL を人間に伝え、管理者に登録してもらう
   - `roles` クレームを使うか(ロールで画面や権限を分けるか)
2. リポジトリの言語とフレームワークを調べ、既存の認証の仕組みがあればそれに合わせる。OpenID Connect の実装は自作せず、定番のライブラリを使う
   - Next.js / SvelteKit など: Auth.js の OIDC プロバイダー
   - Node.js 全般: `openid-client`
   - Cloudflare Workers やブラウザ寄りの環境: `oauth4webapi`
   - Python: Authlib
   - Go: `github.com/coreos/go-oidc` と `golang.org/x/oauth2`
   - PHP / Laravel: Socialite の OIDC 対応パッケージ、または `jumbojett/openid-connect-php`
3. 設定は環境変数に置き、`.env.example` に名前だけを書く。シークレットをコミットしない
   - `PHOSSSO_ISSUER=https://sso.phosprism.com`
   - `PHOSSSO_CLIENT_ID`
   - `PHOSSSO_CLIENT_SECRET`(公開クライアントなら不要)
   - `SESSION_SECRET`: サービス自身のセッション Cookie の署名に使う。PhosSSO の管理画面がクライアント登録時に作る。受け取っていなければ `openssl rand -base64 32` で作る。Auth.js では `AUTH_SECRET` にこの値を入れる
4. ログインの開始で、`state`、`nonce`、PKCE(S256)をすべて使う。スコープは `openid profile`、ロールを使うなら `openid profile roles`
5. コールバックでは、ライブラリに `state` と ID トークン(署名、`iss`、`aud`、`exp`、`nonce`)を検証させる。`error=access_denied` のときは上に書いたとおり扱う
6. ID トークンの `sub` でサービス側のユーザーを探し、なければ作る。`name`、`picture` はログインのたびに更新してよい
7. サービス自身のセッションを作る。PhosSSO のアクセストークンは、UserInfo を呼ぶとき以外には使わない
8. ログアウトでは、サービスのセッションを消したあと、必要なら `https://sso.phosprism.com/logout?client_id=...&post_logout_redirect_uri=...` へ送る。`post_logout_redirect_uri` には登録済みの `redirect_uri` か、サービスのトップ URL を使う
9. ブラウザだけで動くアプリ(SPA)はシークレットを持てないので、公開クライアントとして登録してもらい、PKCE を必ず使う。可能ならサーバー側でトークンを受け取る構成を優先する

## Auth.js の例

```ts
// auth.ts
import NextAuth from "next-auth";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    {
      id: "phossso",
      name: "PhosSSO",
      type: "oidc",
      issuer: process.env.PHOSSSO_ISSUER ?? "https://sso.phosprism.com",
      clientId: process.env.PHOSSSO_CLIENT_ID,
      clientSecret: process.env.PHOSSSO_CLIENT_SECRET,
      authorization: { params: { scope: "openid profile roles" } },
      checks: ["pkce", "state", "nonce"],
      profile(p) {
        return { id: p.sub, name: p.name, image: p.picture, roles: p.roles ?? [] };
      },
    },
  ],
});
```

この場合の `redirect_uri` は `https://<サービスのドメイン>/api/auth/callback/phossso` になる。

## 終わったら確かめること

- ログインから戻ってきて、`sub`(Discord ID)でユーザーが識別できる
- 同意画面で「やめる」を選ぶと、サービスにエラーとして戻り、画面が壊れない
- ログアウトでサービスのセッションが消える
- シークレットがリポジトリに入っていない
- ログインボタンに PhosSSO のロゴを使う場合は `https://sso.phosprism.com/brand/phossso-logo.svg`(暗い背景用)か `phossso-logo-on-light.svg`(明るい背景用)を使い、自分のリポジトリに置く
- 最後に、PhosSSO の管理者へ伝えるべき情報(`redirect_uri` の一覧、ロールで絞りたいかどうか)を人間に報告する
