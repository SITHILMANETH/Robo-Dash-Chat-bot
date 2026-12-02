import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

await fs.rm(dist, { recursive: true, force: true });
await fs.mkdir(dist, { recursive: true });

for (const dir of ["public", "api"]) {
  await fs.cp(path.join(root, dir), path.join(dist, dir), { recursive: true });
}

for (const file of ["server.mjs", "rulebook.txt", "package.json", "package-lock.json", ".env.example", "ecosystem.config.cjs"]) {
  const src = path.join(root, file);
  try {
    await fs.copyFile(src, path.join(dist, file));
  } catch {
    // skip if missing
  }
}

console.log("Built deployment-ready dist/ for Robo-Dash-Chat-bot");
