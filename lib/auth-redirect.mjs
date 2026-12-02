const SAFE_PATH = /^\/(?!\/)[^\\]*$/;

export function authRedirectUrl(pathname, currentOrigin) {
  if (typeof pathname !== "string" || !SAFE_PATH.test(pathname)) {
    throw new TypeError("Authentication redirect path must be a same-origin absolute path.");
  }

  const configured = process.env.NEXT_PUBLIC_AUTH_REDIRECT_URL?.trim();
  const base = configured || currentOrigin;
  if (!base) throw new Error("Authentication redirect origin is not configured.");

  const origin = new URL(base);
  if (origin.protocol !== "https:" && origin.hostname !== "localhost" && origin.hostname !== "127.0.0.1") {
    throw new Error("Authentication redirect origin must use HTTPS.");
  }
  if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("Authentication redirect origin must not contain credentials, a path, or query data.");
  }

  return new URL(pathname, origin.origin).toString();
}
