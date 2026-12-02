import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

await fs.rm(dist, { recursive: true, force: true });
await fs.mkdir(dist, { recursive: true });

// Copy static frontend files directly to dist/ root for zero-command static/cPanel/VPS upload
await fs.cp(path.join(root, "public"), dist, { recursive: true });

// Also keep backend/serverless files alongside for Vercel or Node deployments
await fs.cp(path.join(root, "api"), path.join(dist, "api"), { recursive: true });

for (const file of ["server.mjs", "rulebook.txt", "package.json", "package-lock.json", ".env.example", "ecosystem.config.cjs"]) {
  const src = path.join(root, file);
  try {
    await fs.copyFile(src, path.join(dist, file));
  } catch {
    // skip if missing
  }
}

console.log("Built static + server-ready dist/ for Robo-Dash-Chat-bot");
