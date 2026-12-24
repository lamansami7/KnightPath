import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // The engine files never change between releases.
      { source: "/engine/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=604800" }] },
      // Stockfish compiles the WASM with instantiateStreaming, which browsers
      // only accept when the MIME type is exactly application/wasm. Say so
      // explicitly instead of trusting the host's static-file table.
      {
        source: "/engine/stockfish-19-lite-single.wasm",
        headers: [{ key: "Content-Type", value: "application/wasm" }],
      },
    ];
  },
};

export default nextConfig;
