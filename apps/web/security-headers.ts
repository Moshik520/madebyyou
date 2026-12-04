/**
 * The security headers every response from the site carries. One list, used
 * in two places so they cannot drift apart:
 * - nginx in production: scripts/nginx-headers.ts turns it into an nginx
 *   snippet when the image is built;
 * - `vite preview`, which the E2E suite runs against, so a policy that breaks
 *   a page fails the tests instead of reaching users.
 */

const contentSecurityPolicy = [
  // Anything not listed below: only from this site.
  "default-src 'self'",
  // No inline or third-party scripts. An injected <script> will not run, which
  // matters here because the login token sits in localStorage.
  "script-src 'self'",
  // Google Fonts serves the UI font's stylesheet and the font files.
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  // Not inside anyone else's frame (clickjacking).
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

export const securityHeaders: Record<string, string> = {
  'Content-Security-Policy': contentSecurityPolicy,
  // HTTPS only from now on, even if someone types http://. Ignored over plain
  // HTTP, so harmless on the local preview.
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  // Never treat a file as a different type than the server says.
  'X-Content-Type-Options': 'nosniff',
  // Other sites see where a visitor came from, but not the full path, which
  // can hold an order id.
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // Features this site never uses, switched off.
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  // frame-ancestors for browsers too old to read CSP.
  'X-Frame-Options': 'DENY',
};
