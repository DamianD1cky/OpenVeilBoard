import { readdir, stat } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { build } from "vite";

const MAX_STATIC_IMAGE_BYTES = Math.round(1.5 * 1024 * 1024);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".bmp"]);

async function collectOversizedImages(rootDir, violations = []) {
  let entries;
  try {
    entries = await readdir(rootDir, { withFileTypes: true });
  } catch {
    return violations;
  }
  for (const entry of entries) {
    const fullPath = join(rootDir, entry.name);
    if (entry.isDirectory()) {
      await collectOversizedImages(fullPath, violations);
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = extname(entry.name).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext)) continue;
    const info = await stat(fullPath);
    if (info.size > MAX_STATIC_IMAGE_BYTES) {
      violations.push({
        file: relative(process.cwd(), fullPath),
        bytes: info.size,
      });
    }
  }
  return violations;
}

async function assertStaticImageSizeGate() {
  const violations = [
    ...(await collectOversizedImages(join(process.cwd(), "public"))),
    ...(await collectOversizedImages(join(process.cwd(), "dist"))),
  ];
  if (violations.length > 0) {
    const lines = violations.map(
      (v) => `  - ${v.file}: ${(v.bytes / (1024 * 1024)).toFixed(2)} MiB (limit 1.50 MiB)`,
    );
    throw new Error(
      `Static image size gate failed (${violations.length} file(s) exceed 1.50 MiB):\n${lines.join("\n")}`,
    );
  }
}

await build();
await assertStaticImageSizeGate();
