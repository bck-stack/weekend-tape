// Builds the Vercel output (Build Output API v3) from the Worker source.
// Usage: node vercel/build.mjs   then   npx vercel deploy --prebuilt --prod
import { build } from "esbuild";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, ".vercel", "output");
const fn = path.join(out, "functions", "index.func");
rmSync(out, { recursive: true, force: true });
mkdirSync(fn, { recursive: true });

// The PNG renderer and its fonts are 3 MB. As separate files they are read as plain bytes, instead of
// being parsed as a long text string inside the bundle on every cold start.
const assetFiles = {
  name: "asset-files",
  setup(b) {
    b.onLoad({ filter: /\.(wasm|ttf)$/ }, (args) => {
      const name = path.basename(args.path);
      copyFileSync(args.path, path.join(fn, name));
      return {
        loader: "js",
        contents: `import { readFileSync } from "node:fs";
export default new Uint8Array(readFileSync(new URL(${JSON.stringify("./" + name)}, __assetBase)));`,
      };
    });
  },
};

await build({
  entryPoints: [path.join(root, "vercel", "entry.ts")],
  outfile: path.join(fn, "index.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  alias: { "@sentry/cloudflare": path.join(root, "vercel", "sentry-shim.ts") },
  plugins: [assetFiles],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url); const __assetBase = import.meta.url;" },
  logLevel: "warning",
});

writeFileSync(
  path.join(fn, ".vc-config.json"),
  JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 60 }, null, 2)
);
writeFileSync(
  path.join(out, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: [{ src: "/(.*)", dest: "/index" }],
      // Hobby plans allow one cron a day; the 15-minute refresh is triggered from outside (see docs/ARCHITECTURE.md).
      crons: [{ path: "/api/cron/sync", schedule: "0 12 * * *" }],
    },
    null,
    2
  )
);
console.log("built", path.relative(root, fn));
