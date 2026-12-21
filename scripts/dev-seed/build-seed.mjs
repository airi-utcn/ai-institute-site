#!/usr/bin/env node
/**
 * Builds the committed development seed in dev-seed/ from a production-like
 * PostgreSQL database and its uploads directory.
 *
 * Usage:
 *   node scripts/dev-seed/build-seed.mjs
 *   node scripts/dev-seed/build-seed.mjs --container <postgres-container> --source-db strapi
 *   node scripts/dev-seed/build-seed.mjs --from-dump backup.dump
 *
 * The source database is never modified: it is copied into a scratch database
 * inside the Postgres container, sanitized there, then dumped to seed.sql.gz.
 * Uploads are reduced to a small starter set of real files plus tiny
 * placeholders for every referenced path.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const scratchDb = "airi_dev_seed_build";

const args = parseArgs(process.argv.slice(2));
const container =
  args.container ||
  process.env.POSTGRES_CONTAINER ||
  "ai-institute-site-postgres-1";
const pgUser = args["pg-user"] || process.env.POSTGRES_USER || "strapi";
const sourceDb = args["source-db"] || args.db || "strapi";
const mediaDir = path.resolve(repoRoot, args["media-dir"] || "server/public/uploads");
const outDir = path.resolve(repoRoot, args["out-dir"] || "dev-seed");
const fromDump = args["from-dump"] ? path.resolve(process.cwd(), args["from-dump"]) : null;
const skipPlaceholders = Boolean(args["skip-placeholders"]);

for (const value of [container, pgUser, sourceDb, scratchDb]) {
  if (!/^[A-Za-z0-9_.-]+$/.test(value)) throw new Error(`Invalid SQL/docker identifier: ${value}`);
}

function parseArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) throw new Error(`Unexpected argument: ${key}`);
    const name = key.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) result[name] = true;
    else {
      result[name] = next;
      i += 1;
    }
  }
  return result;
}

function docker(execArgs, input, options = {}) {
  const result = spawnSync("docker", ["exec", ...(input ? ["-i"] : []), container, ...execArgs], {
    input,
    maxBuffer: 1024 * 1024 * 1024,
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(
      `docker exec ${execArgs.join(" ")} failed:\n${result.stderr?.toString() || result.stdout?.toString()}`
    );
  }
  return result.stdout;
}

function psql(sql, database = scratchDb) {
  return docker(
    ["psql", "-U", pgUser, "-d", database, "-v", "ON_ERROR_STOP=1", "-At", "-c", sql]
  ).toString();
}

function psqlFile(sql, database = scratchDb) {
  docker(["psql", "-U", pgUser, "-d", database, "-v", "ON_ERROR_STOP=1", "-At"], sql);
}

function resetScratchDatabase() {
  psql(`DROP DATABASE IF EXISTS ${scratchDb} WITH (FORCE);`, "postgres");
  psql(`CREATE DATABASE ${scratchDb};`, "postgres");
}

function loadSourceDatabase() {
  if (fromDump) {
    if (!fs.existsSync(fromDump)) throw new Error(`Dump not found: ${fromDump}`);
    const remote = `/tmp/${path.basename(fromDump)}`;
    const copy = spawnSync("docker", ["cp", fromDump, `${container}:${remote}`]);
    if (copy.status !== 0) throw new Error(copy.stderr.toString());
    const header = fs.readFileSync(fromDump).subarray(0, 5).toString("ascii");
    const restore =
      header === "PGDMP"
        ? ["pg_restore", "-U", pgUser, "-d", scratchDb, "--no-owner", "--no-privileges", remote]
        : ["psql", "-U", pgUser, "-d", scratchDb, "-v", "ON_ERROR_STOP=1", "-f", remote];
    docker(restore);
    docker(["rm", "-f", remote]);
    console.log(`Loaded ${fromDump}`);
    return;
  }

  docker([
    "sh",
    "-c",
    `pg_dump -U ${pgUser} -Fc ${sourceDb} | pg_restore -U ${pgUser} -d ${scratchDb} --no-owner --no-privileges`,
  ]);
  console.log(`Copied database ${sourceDb}`);
}

function sanitize() {
  psqlFile(fs.readFileSync(path.join(__dirname, "sanitize.sql"), "utf8"));

  const checks = [
    ["admin_users", "SELECT count(*) FROM admin_users"],
    ["strapi_sessions", "SELECT count(*) FROM strapi_sessions"],
    ["strapi_api_tokens", "SELECT count(*) FROM strapi_api_tokens"],
    ["strapi_webhooks", "SELECT count(*) FROM strapi_webhooks"],
    ["reservations", "SELECT count(*) FROM reservations"],
  ];
  for (const [name, query] of checks) {
    const count = Number(psql(query).trim());
    if (count !== 0) throw new Error(`Sanitization failed: ${name} still has ${count} rows`);
  }
  console.log("Sanitized admin users, tokens, sessions, webhooks, reservations and analytics");
}

function exportSql() {
  const dump = docker(["pg_dump", "-U", pgUser, "-Fp", "--no-owner", "--no-privileges", scratchDb]);
  const gz = gzipSync(dump, { level: 9 });
  const file = path.join(outDir, "seed.sql.gz");
  fs.writeFileSync(file, gz);
  console.log(
    `Wrote ${path.relative(repoRoot, file)} (${(gz.length / 1048576).toFixed(1)} MB compressed, ${(
      dump.length / 1048576
    ).toFixed(1)} MB SQL)`
  );
  return { file, bytes: gz.length, uncompressedBytes: dump.length };
}

function collectFormatUrls(value, target) {
  if (!value || typeof value !== "object") return;
  if (typeof value.url === "string") target.add(value.url);
  for (const nested of Object.values(value)) {
    if (nested && typeof nested === "object") collectFormatUrls(nested, target);
  }
}

function readFileRows() {
  const json = psql(`
    SELECT coalesce(json_agg(row_to_json(t)), '[]')::text FROM (
      SELECT
        f.id,
        f.url,
        f.mime,
        f.formats,
        coalesce(
          array_agg(DISTINCT r.field) FILTER (WHERE r.field IS NOT NULL),
          '{}'
        ) AS fields
      FROM files f
      LEFT JOIN files_related_mph r ON r.file_id = f.id
      GROUP BY f.id
      ORDER BY f.id
    ) t;
  `);
  return JSON.parse(json);
}

function diskPathFor(uploadUrl) {
  if (typeof uploadUrl !== "string" || !uploadUrl.startsWith("/uploads/")) return null;
  const relative = uploadUrl.slice("/uploads/".length);
  if (!relative || relative.includes("..")) return null;
  return path.join(mediaDir, relative);
}

function rowPaths(row) {
  const urls = new Set();
  if (typeof row.url === "string" && row.url.startsWith("/uploads/")) urls.add(row.url);
  collectFormatUrls(row.formats, urls);
  return [...urls];
}

function hashBytes(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function tarDirectory(sourceDir, targetFile) {
  const result = spawnSync(
    "tar",
    [
      "--sort=name",
      "--owner=0",
      "--group=0",
      "--numeric-owner",
      "--mtime=@0",
      "-czf",
      targetFile,
      "-C",
      sourceDir,
      ".",
    ],
    { maxBuffer: 1024 * 1024 * 1024 }
  );
  if (result.status !== 0) throw new Error(result.stderr.toString());
}

function buildMedia(rows) {
  const allPaths = new Set();
  const rowsByPath = new Map();
  for (const row of rows) {
    for (const url of rowPaths(row)) {
      allPaths.add(url);
      rowsByPath.set(url, row);
    }
  }
  console.log(`Found ${allPaths.size} referenced upload paths`);

  // Stable, representative starter set. Budgets are on actual file sizes
  // (including responsive variants) so the committed artifact stays small.
  const categories = [
    { name: "favicon", match: (r) => r.fields.includes("favicon"), limit: 3, max: 150e3, budget: 0.2 },
    { name: "logo", match: (r) => r.fields.includes("logo"), limit: 12, max: 200e3, budget: 1 },
    { name: "hero", match: (r) => r.fields.includes("heroImage"), limit: 8, max: 250e3, budget: 1.5 },
    { name: "portrait", match: (r) => r.fields.includes("portrait"), limit: 18, max: 180e3, budget: 1.5 },
    {
      name: "content-image",
      match: (r) =>
        ["image", "cover", "thumbnail", "media", "gallery"].some((field) => r.fields.includes(field)),
      limit: 14,
      max: 250e3,
      budget: 1.5,
    },
    {
      name: "publication-pdf",
      match: (r) => r.fields.includes("pdfFile"),
      ext: ".pdf",
      limit: 24,
      min: 25e3,
      max: 250e3,
      budget: 3,
    },
  ];

  const selectedRowIds = new Set();
  const starterPaths = new Set();

  for (const category of categories) {
    let usedBytes = 0;
    let selected = 0;
    const candidates = rows
      .filter((row) => {
        if (!category.match(row)) return false;
        if (category.ext && !String(row.url || "").toLowerCase().endsWith(category.ext)) return false;
        const disk = diskPathFor(row.url);
        if (!disk || !fs.existsSync(disk)) return false;
        const size = fs.statSync(disk).size;
        if (category.min && size < category.min) return false;
        if (category.max && size > category.max) return false;
        return true;
      })
      .sort((a, b) => b.id - a.id);

    for (const row of candidates) {
      if (selected >= category.limit) break;
      if (selectedRowIds.has(row.id)) continue;
      const existingVariants = rowPaths(row).filter((url) => fs.existsSync(diskPathFor(url)));
      const bytes = existingVariants.reduce((sum, url) => sum + fs.statSync(diskPathFor(url)).size, 0);
      if (bytes === 0) continue;
      if (usedBytes + bytes > category.budget * 1024 * 1024) continue;
      // Skip a candidate that is only variants (original missing).
      if (!fs.existsSync(diskPathFor(row.url))) continue;
      selectedRowIds.add(row.id);
      starterPaths.add(row.url);
      for (const url of existingVariants) starterPaths.add(url);
      usedBytes += bytes;
      selected += 1;
    }
    console.log(
      `Starter ${category.name}: ${selected} files ${(usedBytes / 1048576).toFixed(2)} MB`
    );
  }

  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "airi-seed-starter-"));
  let starterBytes = 0;
  for (const url of starterPaths) {
    const source = diskPathFor(url);
    if (!source || !fs.existsSync(source)) continue;
    const relative = url.slice("/uploads/".length);
    const destination = path.join(staging, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
    starterBytes += fs.statSync(source).size;
  }
  const starterFile = path.join(outDir, "media-starter.tar.gz");
  tarDirectory(staging, starterFile);
  fs.rmSync(staging, { recursive: true, force: true });
  console.log(
    `Wrote media-starter.tar.gz (${starterPaths.size} files, ${(starterBytes / 1048576).toFixed(
      1
    )} MB raw, ${(fs.statSync(starterFile).size / 1048576).toFixed(2)} MB compressed)`
  );

  let placeholdersCount = 0;
  let placeholderPacker = null;
  if (!skipPlaceholders) {
    const placeholderStage = fs.mkdtempSync(path.join(os.tmpdir(), "airi-seed-placeholders-"));
    const missing = [...allPaths].filter((url) => !starterPaths.has(url)).sort();
    for (const url of missing) {
      const relative = url.slice("/uploads/".length);
      if (!relative || relative.includes("..")) continue;
      const destination = path.join(placeholderStage, relative);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, placeholderFor(relative));
      placeholdersCount += 1;
    }
    const placeholdersFile = path.join(outDir, "media-placeholders.tar.gz");
    tarDirectory(placeholderStage, placeholdersFile);
    fs.rmSync(placeholderStage, { recursive: true, force: true });
    placeholderPacker = {
      file: placeholdersFile,
      bytes: fs.statSync(placeholdersFile).size,
    };
    console.log(
      `Wrote media-placeholders.tar.gz (${placeholdersCount} files, ${(
        placeholderPacker.bytes / 1024
      ).toFixed(0)} KB compressed)`
    );
  }

  return {
    allPaths,
    starterPaths,
    starterFile,
    placeholdersCount,
    placeholderPacker,
  };
}

const IMAGE_PLACEHOLDERS = {
  ".png": Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64"
  ),
  ".jpg":
    Buffer.from(
      "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD0iiiigD//2Q==",
      "base64"
    ),
  ".gif": Buffer.from("R0lGODdhAgACAIEAAMjIyAAAAAAAAAAAACwAAAAAAgACAAAIBgABCAQQEAA7", "base64"),
  ".webp": Buffer.from(
    "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoCAAIAAUAmJaQAA3AA/vdCAAA=",
    "base64"
  ),
};
IMAGE_PLACEHOLDERS[".jpeg"] = IMAGE_PLACEHOLDERS[".jpg"];
IMAGE_PLACEHOLDERS[".jfif"] = IMAGE_PLACEHOLDERS[".jpg"];

const MP4_PLACEHOLDER = Buffer.from(
  "AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAANcbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAAHgAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAod0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAAHgAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAB4AAAEAAABAAAAAAH/bWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAyAAAABgBVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABqm1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAWpzdGJsAAAAvnN0c2QAAAAAAAAAAQAAAK5hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAANGF2Y0MBZAAK/+EAF2dkAAqs2V7ARAAAAwAEAAADAMg8SJZYAQAGaOvjyyLA/fj4AAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAL7iAAAAAAAAABhzdHRzAAAAAAAAAAEAAAADAAACAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAKGN0dHMAAAAAAAAAAwAAAAEAAAQAAAAAAQAABgAAAAABAAACAAAAABxzdHNjAAAAAAAAAAEAAAABAAAAAwAAAAEAAAAgc3RzegAAAAAAAAAAAAAAAwAAAsUAAAAMAAAADAAAABRzdGNvAAAAAAAAAAEAAAOMAAAAYXVkdGEAAABZbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAsaWxzdAAAACSpdG9vAAAAHGRhdGEAAAABAAAAAExhdmY2MS43LjEwMwAAAAhmcmVlAAAC5W1kYXQAAAKuBgX//6rcRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY0IHIzMTA4IDMxZTE5ZjkgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDIzIC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MSByZWY9MyBkZWJsb2NrPTE6MDowIGFuYWx5c2U9MHgzOjB4MTEzIG1lPWhleCBzdWJtZT03IHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTEgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0xIDh4OGRjdD0xIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PS0yIHRocmVhZHM9MSBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVzPTMgYl9weXJhbWlkPTIgYl9hZGFwdD0xIGJfYmlhcz0wIGRpcmVjdD0xIHdlaWdodGI9MSBvcGVuX2dvcD0wIHdlaWdodHA9MiBrZXlpbnQ9MjUwIGtleWludF9taW49MjUgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAPZYiEADP//vbsvgU2FMjBAAAACEGaImxCv/7AAAAACAGeQXkK/8SB",
  "base64"
);

function placeholderFor(relativePath) {
  const ext = path.extname(relativePath).toLowerCase();
  if (IMAGE_PLACEHOLDERS[ext]) return IMAGE_PLACEHOLDERS[ext];
  if (ext === ".mp4") return MP4_PLACEHOLDER;
  if (ext === ".svg") {
    return Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="#ddd"/></svg>'
    );
  }
  if (ext === ".pdf") return minimalPdf();
  if (ext === ".txt" || ext === ".bib" || ext === ".bibtex") {
    return Buffer.from("Development seed placeholder\n");
  }
  return Buffer.alloc(0);
}

function minimalPdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 80] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length 45 >>\nstream\nBT /F1 10 Tf 20 40 Td (Development seed PDF) Tj ET\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body);
}

function main() {
  if (!fs.existsSync(mediaDir)) throw new Error(`Media directory not found: ${mediaDir}`);
  fs.mkdirSync(outDir, { recursive: true });
  resetScratchDatabase();
  loadSourceDatabase();
  sanitize();
  const sql = exportSql();
  const rows = readFileRows();
  const media = buildMedia(rows);

  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString().slice(0, 10),
    generator: "scripts/dev-seed/build-seed.mjs",
    sql: {
      file: "seed.sql.gz",
      bytes: sql.bytes,
      sha256: hashBytes(fs.readFileSync(sql.file)),
    },
    mediaStarter: {
      file: "media-starter.tar.gz",
      bytes: fs.statSync(media.starterFile).size,
      sha256: hashBytes(fs.readFileSync(media.starterFile)),
      files: media.starterPaths.size,
    },
    mediaPlaceholders: media.placeholderPacker
      ? {
          file: "media-placeholders.tar.gz",
          bytes: media.placeholderPacker.bytes,
          sha256: hashBytes(fs.readFileSync(media.placeholderPacker.file)),
          files: media.placeholdersCount,
        }
      : null,
    referencedPaths: media.allPaths.size,
    starterPaths: media.starterPaths.size,
  };
  fs.writeFileSync(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  docker(["sh", "-c", `psql -U ${pgUser} -d postgres -c "DROP DATABASE IF EXISTS ${scratchDb} WITH (FORCE);"`]);
  console.log(`Done. Wrote ${path.relative(repoRoot, path.join(outDir, "manifest.json"))}`);
}

main();
