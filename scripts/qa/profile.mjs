// Only profiles created by the disposable Windows smoke test are eligible.
// In particular, never infer the user's profile from APPDATA or cwd.
import { lstatSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function openFixture() {
  const dir = process.env.NEXUS_DATA_DIR;
  if (!dir || !isAbsolute(dir)) throw new Error("Set NEXUS_DATA_DIR to an absolute, synthetic smoke-test directory");
  const marker = join(dir, ".nexus-qa");
  const file = join(dir, "history.db");
  if (!lstatSync(dir).isDirectory() || !lstatSync(marker).isFile() ||
      readFileSync(marker, "utf8").trim() !== "nexus.synthetic.v1" || !lstatSync(file).isFile()) {
    throw new Error("Refusing to read a non-test profile");
  }
  return { dir, db: new DatabaseSync(file, { readOnly: true, timeout: 1000 }) };
}
