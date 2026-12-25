import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

/** @type {import('next').NextConfig} */

// ACE_APP_BUILD=1 builds the native app's UI (Tauri): a static export with no
// server (scripts/build-app-ui.mjs sets the /api route handlers and manifest.ts aside;
// the app reaches Moodle and the AI backend through Rust).
const appBuild = process.env.ACE_APP_BUILD === "1";

const nextConfig = {
  reactStrictMode: true,
  env: { NEXT_PUBLIC_ACE_VERSION: version },
  // Keep production builds resilient to stylistic lint rules.
  // TypeScript type-checking still runs and will fail the build on real errors.
  eslint: { ignoreDuringBuilds: true },
  ...(appBuild ? { output: "export", images: { unoptimized: true } } : {}),
};

export default nextConfig;
