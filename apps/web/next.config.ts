import path from "node:path";
import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

const repoRoot = path.resolve(__dirname, "../..");
loadEnvConfig(repoRoot);

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Microphone is allowed for our own origin only (lecture capture); everything else off.
  { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Forwarding browser console output into .next/dev/logs made Turbopack's watcher see a change,
  // recompile and reload the page, which logged again – an endless reload loop on Windows.
  logging: { browserToTerminal: false },
  serverExternalPackages: ["postgres", "bullmq", "ioredis", "unpdf", "@huggingface/transformers", "onnxruntime-node", "ffmpeg-static"],
  transpilePackages: ["@lecturelens/ui", "@lecturelens/core", "@lecturelens/db", "@lecturelens/ai"],
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
    // Authenticated pages stream behind Suspense; only validate segments that opt in with `instant`.
    instantInsights: { validationLevel: "manual-warning" },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
