import type { NextConfig } from 'next';

/**
 * The operator console (docs/specs/OPERATOR_CONSOLE.md). Not public: it is meant to sit behind an edge allowlist/SSO, but it also closes its own leaks — never indexed, no referrer, nothing cached, and a strict CSP. The browser
 * never talks to the Lumo API directly: every call is server-side with the operator token from an httpOnly cookie, so `connect-src 'self'` is all the page needs.
 */
const headers = [
  { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Cache-Control', value: 'no-store' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Content-Security-Policy',
    value: "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  },
];

const config: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers }];
  },
};
export default config;
