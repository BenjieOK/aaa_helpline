/**
 * Where the Care Console lives. In production the server marks console pages
 * with <meta name="aaa-console" content="/your-secret-path"> (ADMIN_PATH, see
 * server/security.ts), so the secret address is never written into the public
 * JavaScript. In development (Vite) it is /admin. Elsewhere: null, no console.
 */
export function consoleBase(): string | null {
  const marked = document.querySelector<HTMLMetaElement>('meta[name="aaa-console"]')?.content;
  if (marked) return marked;
  return import.meta.env.DEV ? '/admin' : null;
}

/** Whether `path` is the console or one of its sections. */
export const inConsole = (path: string, base: string | null): base is string => Boolean(base) && (path === base || path.startsWith(`${base}/`));
