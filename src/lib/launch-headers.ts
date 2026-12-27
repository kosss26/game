/** Explicit embed allowlist, compatible with the vendored Telegram bridge. */
export const FRAME_ANCESTORS = "'self' https://web.telegram.org https://telegram.org";
export function launchHeaders(production:boolean) {
  const policy = [
    "default-src 'self'",
    // Existing async bootstrap is embedded as a data: script to survive stalled CSS/chunks.
    // Keep it and Next.js inline hydration working; a nonce/SRI rollout is a separate task.
    `script-src 'self' 'unsafe-inline' data:${production ? '' : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:",
    "font-src 'self' data:",
    "media-src 'self' https: blob: data:",
    "connect-src 'self' https://telegram.org https://*.telegram.org" + (production ? '' : ' ws: wss:'),
    "worker-src 'self' blob:",
    "frame-src 'self' https://web.telegram.org https://telegram.org https://auth.robokassa.ru tg: tgb: web+tg: web+tgb:",
    `frame-ancestors ${FRAME_ANCESTORS}`,
    "object-src 'none'", "base-uri 'self'",
    "form-action 'self' https://auth.robokassa.ru",
  ].join('; ');
  return [
    {key:"Content-Security-Policy",value:policy},
    {key:"X-Content-Type-Options",value:"nosniff"},
    {key:"Referrer-Policy",value:"strict-origin-when-cross-origin"},
    // Browsers honour HSTS only when received over HTTPS. No includeSubDomains/preload.
    ...(production ? [{key:"Strict-Transport-Security",value:"max-age=15552000"}] : []),
  ];
}
export const PRIVATE_ROUTES = ["admin","api","play","profile","payment","invite","compare","support","launch"] as const;
