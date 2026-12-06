// Оттиск сборки: по нему видно, какой именно коммит сейчас живёт на Pages и на
// сервере. Без этого «пуш прошёл» и «пуш применился» неразличимы: клиент лежит на
// CDN, сервер под PM2, и у игрока в логах одна и та же версия API годами.
//
// Пишет build-info.json (в .gitignore) и отдаёт его же по импорту: vite
// подставляет значение в глобальный __BUILD__, сервер показывает в /api/version.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILE = join(ROOT, "build-info.json");

function git(args) {
  const run = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  return run.status === 0 ? run.stdout.trim() : "";
}

/** Из чего собрано. Git есть и локально, и в CI (checkout даёт depth 1). */
export function collectBuildInfo() {
  const sha = git(["rev-parse", "--short", "HEAD"]) || (process.env.GITHUB_SHA || "").slice(0, 7);
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]) || process.env.GITHUB_REF_NAME || "";
  const commitDate = git(["log", "-1", "--format=%cI"]);
  const dirty = git(["status", "--porcelain"]).length > 0;
  return {
    commit: sha || "unknown",
    branch: branch || "unknown",
    commitDate,
    dirty,
    builtAt: new Date().toISOString(),
  };
}

/** Готовый оттиск (когда git недоступен рантайму сервера) — иначе считаем заново. */
export function readBuildInfo() {
  try {
    const raw = JSON.parse(readFileSync(FILE, "utf8"));
    if (raw && typeof raw.commit === "string") return raw;
  } catch {
    // файла нет или он битый: это не повод ронять сборку или сервер.
  }
  return collectBuildInfo();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const info = collectBuildInfo();
  writeFileSync(FILE, JSON.stringify(info, null, 2) + "\n");
  console.log(`[build] ${info.commit}${info.dirty ? "-dirty" : ""} · ${info.builtAt}`);
}
