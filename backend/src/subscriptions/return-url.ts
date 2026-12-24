// Use deployment configuration only. The gateway requests arrive on the API host.
function origin(value?: string) {
  try {
    const url = new URL(value?.trim() ?? '');
    if (url.username || url.password || url.search || url.hash) return null;
    if (
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
      return url.origin;
  } catch {
    /* Unconfigured or malformed URL. */
  }
  return null;
}

export function shopOrigin(env: NodeJS.ProcessEnv = process.env) {
  const api = origin(env.PUBLIC_API_URL);
  const apiOrigins = new Set([api, origin(env.RENDER_EXTERNAL_URL), 'https://forooshyar.onrender.com']);
  const panel = origin(env.FRONTEND_URL);
  const hosted =
    env.NODE_ENV === 'production' ||
    env.RENDER === 'true' ||
    api?.startsWith('https:') ||
    !!env.RENDER_EXTERNAL_URL;
  if (panel && !apiOrigins.has(panel) && (!hosted || panel.startsWith('https:'))) return panel;
  const allowed = [
    ...new Set(
      (env.CORS_ORIGINS ?? '')
        .split(',')
        .map(origin)
        .filter(
          (url): url is string => !!url && !apiOrigins.has(url) && (!hosted || url.startsWith('https:')),
        ),
    ),
  ];
  if (allowed.length === 1) return allowed[0];
  return hosted ? 'https://forooshyar-lac.vercel.app' : 'http://localhost:3000';
}

export function subscriptionReturnUrl(ok: boolean, env: NodeJS.ProcessEnv = process.env) {
  const destination = new URL('/app/settings', shopOrigin(env));
  destination.searchParams.set('subscription', ok ? 'success' : 'failed');
  return destination.href;
}
