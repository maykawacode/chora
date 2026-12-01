import type { Plugin } from 'vite'

// ── Content-Security-Policy ───────────────────────────────────────────────────
//
// Chora is an offline application: it loads its own bundle from disk and makes
// no network requests of any kind. This policy says exactly that, so anything
// that tries to reach the network is refused by the renderer itself rather than
// relying on every future line of code to keep the promise.
//
// The directive doing the real work is `img-src data:`. A CSS background
// accepts `url(...)`, so any untrusted string that reaches a style — an element
// or collection color out of a shared .chora file, say — is a potential request
// to a remote server that fires when the swatch is painted. Colors are
// validated at the file boundary (see lib/color.ts), and this is the second
// line: even a color that somehow got through cannot fetch anything.
//
// `data:` is the single source allowed, and it opens no network path — a data
// URI carries its own bytes and reaches nothing off the machine, so the promise
// above is unchanged. It is listed for the Notes tab: Trix ships its toolbar
// icons as data-URI backgrounds inside trix.css, and under the `'none'` this
// replaced they were refused, leaving working buttons with no icons on them.
// Those fifteen icons are the only images the renderer loads at all.
//
// Chora makes no network requests of any kind; this policy enforces that in
// the browser itself rather than relying on every future line of code.
export const APP_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src data:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

// The landing page (site/) is a plain static page with the same promise: it
// loads only its own script, styles, fonts and icons. It differs from the
// browser build only in `img-src`, which also allows 'self' for its favicon.
// The page carries this policy in its own meta tag; build/checkSite.mts holds
// it to this string.
export const SITE_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

/**
 * Adds the CSP meta tag to the built document.
 *
 * Build only. The dev server serves its client and React Fast Refresh as inline
 * scripts over http://localhost, which this policy forbids by design — applying
 * it to `vite dev` would break hot reload while protecting a build that never
 * ships.
 */
export function contentSecurityPolicy(): Plugin {
  return {
    name: 'chora:content-security-policy',
    apply: 'build',
    transformIndexHtml() {
      return [{
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: APP_CONTENT_SECURITY_POLICY },
        injectTo: 'head-prepend'
      }]
    }
  }
}
