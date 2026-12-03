import type { FC } from "hono/jsx";

// lucide の形をそのまま埋め込む。16px、線 1.5。
const Svg: FC<{ size?: number; children?: any; label?: string }> = ({ size = 16, children, label }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden={label ? undefined : "true"}
    aria-label={label}
    role={label ? "img" : undefined}
  >
    {children}
  </svg>
);

export const IconCheck: FC<{ label?: string }> = ({ label }) => (
  <Svg label={label}>
    <path d="M20 6 9 17l-5-5" />
  </Svg>
);
export const IconX: FC<{ label?: string }> = ({ label }) => (
  <Svg label={label}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </Svg>
);
export const IconMinus: FC<{ label?: string }> = ({ label }) => (
  <Svg label={label}>
    <path d="M5 12h14" />
  </Svg>
);
export const IconArrowRight: FC = () => (
  <Svg>
    <path d="M5 12h14" />
    <path d="m12 5 7 7-7 7" />
  </Svg>
);
export const IconExternal: FC = () => (
  <Svg>
    <path d="M15 3h6v6" />
    <path d="M10 14 21 3" />
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
  </Svg>
);
export const IconPlus: FC = () => (
  <Svg>
    <path d="M5 12h14" />
    <path d="M12 5v14" />
  </Svg>
);
export const IconLogOut: FC = () => (
  <Svg>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="m16 17 5-5-5-5" />
    <path d="M21 12H9" />
  </Svg>
);
export const IconUser: FC<{ size?: number }> = ({ size = 20 }) => (
  <Svg size={size}>
    <circle cx="12" cy="8" r="4" />
    <path d="M20 21a8 8 0 0 0-16 0" />
  </Svg>
);
export const IconIdCard: FC = () => (
  <Svg>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <circle cx="9" cy="11" r="2" />
    <path d="M6 16a3 3 0 0 1 6 0" />
    <path d="M15 10h3" />
    <path d="M15 14h3" />
  </Svg>
);
export const IconImage: FC = () => (
  <Svg>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="9" cy="9" r="2" />
    <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
  </Svg>
);
export const IconTag: FC = () => (
  <Svg>
    <path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z" />
    <circle cx="7.5" cy="7.5" r="1" />
  </Svg>
);

/**
 * PhosSSO の目印。1本の光が三角形に入り、3本に分かれて出る。
 * spectrum のときだけ、出ていく3本を条件の色(サーバー、ロール、ユーザー)で描く。
 */
export const PrismMark: FC<{ size?: number; spectrum?: boolean }> = ({ size = 20, spectrum = false }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M1.5 13.5 8.6 12" stroke="currentColor" />
    <path d="M11 4.5 17.5 18h-13z" stroke="currentColor" />
    <path d="M14.2 11.2 22.5 8" stroke={spectrum ? "var(--ray-guild)" : "currentColor"} />
    <path d="M14.8 12.4 22.5 12.4" stroke={spectrum ? "var(--ray-role)" : "currentColor"} />
    <path d="M15.4 13.6 22.5 16.8" stroke={spectrum ? "var(--ray-user)" : "currentColor"} />
  </svg>
);
