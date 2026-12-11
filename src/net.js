// Local by rule: audio may only go to a server on this machine. Same rules as arabic-ocr:
// loopback addresses only, no user name or password in the URL, no redirects, no environment proxy.

import { LocalOnlyError } from "./errors.js";

/** True only for http(s) addresses that stay on this machine: localhost, 127.x.x.x or [::1]. */
export function isLoopbackUrl(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host === "[::1]") return true;
  return /^127(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(host);
}

const PROXY_VARS = ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy"];

/**
 * True when Node.js is set to send fetch requests through a proxy (NODE_USE_ENV_PROXY=1 or --use-env-proxy,
 * with HTTP_PROXY or HTTPS_PROXY set). Then even a request to 127.0.0.1 can go to the proxy, and NO_PROXY
 * is not relied on, so such a setup is refused.
 */
export function proxyInUse({ env = process.env, execArgv = process.execArgv } = {}) {
  const on =
    /^(1|true)$/i.test(env.NODE_USE_ENV_PROXY ?? "") || execArgv.includes("--use-env-proxy") || /(^|\s)--use-env-proxy(\s|$)/.test(env.NODE_OPTIONS ?? "");
  return on && PROXY_VARS.some((k) => env[k]);
}

/** Throw LocalOnlyError unless the URL is on this machine and no proxy is in use. Returns the URL. */
export function assertLocal(url, { env = process.env, execArgv = process.execArgv } = {}) {
  if (!isLoopbackUrl(url)) {
    throw new LocalOnlyError(`Refusing to send audio to ${url}: only a server on this machine (localhost, 127.0.0.1 or [::1]) is allowed, so recordings never leave it.`);
  }
  // fetch() reads the proxy settings of this process, whatever env a library caller passes, so check both.
  if (proxyInUse({ env, execArgv }) || proxyInUse({ env: process.env, execArgv })) {
    throw new LocalOnlyError(
      "Refusing to send audio: Node.js is set to use a proxy (NODE_USE_ENV_PROXY or --use-env-proxy with HTTP_PROXY/HTTPS_PROXY), which could carry it off this machine. Unset these for local-voice.",
    );
  }
  return url;
}
