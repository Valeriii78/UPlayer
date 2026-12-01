import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // Serverless (Vercel): bundle the yt-dlp binary with the routes that spawn it —
  // dynamic `spawn(cwd + "/bin/yt-dlp")` is invisible to file tracing.
  outputFileTracingIncludes: {
    "/api/playback/prepare": ["./bin/**"],
    "/api/playback/audio": ["./bin/**"],
    "/api/playback/status": ["./bin/**"],
    // the monetization config the admin panel commits and /api/ads serves
    "/api/ads": ["./ads.config.json"],
    "/api/admin/ads": ["./ads.config.json"],
  },
  // The prerendered document used to be served with `s-maxage=31536000`,
  // which let shared caches (gateway, Telegram webview) pin an old HTML for
  // a year — devices then kept running a stale client bundle even after
  // rebuilds ("Light версия", «тексты не работают»). The document must always
  // be revalidated; _next/static chunks stay content-hashed + immutable.
  async headers() {
    return [
      {
        source: "/",
        headers: [
          { key: "Cache-Control", value: "no-store, must-revalidate" },
        ],
      },
    ];
  },
  // CryptAPI callback-domain verification reads /.well-known/cryptapi-verification.txt;
  // the token lives in CRYPTAPI_VERIFICATION_TOKEN, so serve it from a route.
  async rewrites() {
    return [
      {
        source: "/.well-known/cryptapi-verification.txt",
        destination: "/api/donate/crypto/verify",
      },
    ];
  },
};

export default nextConfig;
