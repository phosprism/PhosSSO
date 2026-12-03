import type { FC } from "hono/jsx";
import type { UserRow } from "../env";
import { avatarUrl, displayName } from "../discord";
import { CSS_VERSION } from "../styles";

export type LayoutProps = {
  title: string;
  user?: UserRow | null;
  admin?: boolean;
  current?: "docs" | "admin" | "account";
  children?: any;
};

export const Layout: FC<LayoutProps> = ({ title, user, admin, current, children }) => (
  <html lang="ja">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title === "PhosSSO" ? title : `${title} | PhosSSO`}</title>
      <meta name="description" content="Discord のアカウントで Phos'Prism のサービスにログインするための窓口" />
      <meta name="theme-color" content="#0b0d12" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png" />
      <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      <meta property="og:title" content="PhosSSO" />
      <meta property="og:description" content="Discord のアカウントで Phos'Prism のサービスにログインするための窓口" />
      <meta property="og:image" content="https://sso.phosprism.com/og.png" />
      <meta name="twitter:card" content="summary_large_image" />
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono&family=IBM+Plex+Sans+JP:wght@400;500&display=swap"
      />
      <link rel="stylesheet" href={`/assets/app.css?v=${CSS_VERSION}`} />
      <script src={`/assets/copy.js?v=${CSS_VERSION}`} defer></script>
    </head>
    <body>
      <header class="shell site-header">
        <a class="brand" href="/">
          <img class="brand-mark" src="/brand/phosprism-mark-white.svg" alt="" width="24" height="24" />
          <span>
            Phos<span class="brand-sso">SSO</span>
          </span>
        </a>
        <nav class="nav" aria-label="メイン">
          <a class="nav-link" href="/docs" aria-current={current === "docs" ? "page" : undefined}>
            開発者向け
          </a>
          {admin && (
            <a class="nav-link" href="/admin" aria-current={current === "admin" ? "page" : undefined}>
              管理
            </a>
          )}
          {user ? (
            <a class="nav-link" href="/account" aria-current={current === "account" ? "page" : undefined}>
              <img class="nav-avatar" src={avatarUrl(user, 64)} alt="" width="20" height="20" />
              <span class="nav-label">{displayName(user)}</span>
            </a>
          ) : (
            <a class="btn btn-secondary btn-sm" href="/login?return_to=/account">
              ログイン
            </a>
          )}
        </nav>
      </header>
      <main>{children}</main>
      <footer class="site-footer">
        <div class="shell">
          <span class="mono">sso.phosprism.com</span>
          <span>Phos'Prism</span>
        </div>
      </footer>
    </body>
  </html>
);
