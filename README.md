# PhosSSO

Discord アカウントでログインする、Phos'Prism のサービス共通の SSO です。OpenID Connect のプロバイダーとして動くので、各サービスは Discord のアプリを作らずに「Discord でログイン」を付けられます。

- 本番: https://sso.phosprism.com
- 導入の手順: https://sso.phosprism.com/docs
- LLM に渡す導入プロンプト: [docs/INTEGRATION_PROMPT.md](docs/INTEGRATION_PROMPT.md)

## できること

- PhosSSO 全体で、指定した Discord サーバーに参加している人だけを通す
- サービスごとに、別のサーバー、ロール、Discord ユーザー ID で利用者を絞る
- 参加とロールはログインのたびに Discord に問い合わせて確かめる
- 条件を満たさない人には、どの条件で止まったかを表示する
- ID トークン(RS256)、UserInfo、PKCE、公開クライアントに対応

## 構成

Cloudflare Workers、D1、Hono。詳しくは [CLAUDE.md](CLAUDE.md)、画面の方針は [design.md](design.md) にあります。

## セットアップ

1. Discord Developer Portal でアプリを作り、OAuth2 のリダイレクト URI に `https://sso.phosprism.com/callback` を登録する
2. 依存を入れて D1 を用意する

   ```bash
   npm install
   npx wrangler d1 migrations apply phossso --remote
   ```

3. シークレットを登録する。`npm run keys` で署名鍵と暗号鍵を作れる

   ```bash
   npx wrangler secret put DISCORD_CLIENT_ID
   npx wrangler secret put DISCORD_CLIENT_SECRET
   npx wrangler secret put SIGNING_KEY
   npx wrangler secret put ENCRYPTION_KEY
   npx wrangler secret put ADMIN_DISCORD_IDS
   ```

4. デプロイする

   ```bash
   npx wrangler deploy
   ```

5. 管理者の Discord アカウントで https://sso.phosprism.com/admin/ を開き、全体の参加条件(サーバー ID)を設定して、サービスを登録する

## 開発

```bash
cp .dev.vars.example .dev.vars   # 値を埋める
npm run db:migrate:local
npm run dev
npm test
node scripts/e2e-local.mjs       # dev を起動した状態で
```
