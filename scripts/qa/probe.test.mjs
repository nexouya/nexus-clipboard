// Exercise smoke-test assertions on synthetic SQLite data without any desktop.
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function run(file, dir, input) {
  const env = { ...process.env, NEXUS_DATA_DIR: dir, APPDATA: dir };
  return spawnSync(process.execPath, [fileURLToPath(new URL(file, import.meta.url))], {
    input, env, encoding: "utf8", timeout: 10000,
  });
}

test("reject absent/non-synthetic profiles and never print fixture content", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nexus-probe-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(join(dir, "history.db"));
  db.exec(`
    CREATE TABLE items (kind,body,encrypted,sensitive,cipher,deleted_at);
    CREATE VIRTUAL TABLE items_fts USING fts5(body);
    INSERT INTO items VALUES ('text','private fixture body',0,0,NULL,NULL);
    INSERT INTO items VALUES ('secret',NULL,1,1,x'01',NULL);
  `);
  db.close();
  for (const file of ["../inspect-db.mjs", "../verify-encryption.mjs", "capture-probe.mjs"]) {
    assert.notEqual(run(file, "").status, 0);
    assert.notEqual(run(file, dir).status, 0);
  }
  writeFileSync(join(dir, ".nexus-qa"), "nexus.synthetic.v1");
  const inspect = run("../inspect-db.mjs", dir);
  assert.equal(inspect.status, 0);
  assert.equal(JSON.parse(inspect.stdout).total, 2);
  assert.doesNotMatch(inspect.stdout, /private fixture/);
  const input = [
    { kind: "text", text: "private fixture body" },
    { kind: "secret" },
  ].map(value => JSON.stringify(value)).join("\n") + "\n";
  const capture = run("capture-probe.mjs", dir, input);
  assert.equal(capture.status, 0);
  assert.deepEqual(capture.stdout.trim().split(/\r?\n/), ["ready", "ok", "ok"]);
  assert.equal(run("../verify-encryption.mjs", dir).status, 0);
  const second = new DatabaseSync(join(dir, "history.db"));
  second.exec("UPDATE items SET encrypted=0 WHERE kind='secret'");
  assert.equal(run("../verify-encryption.mjs", dir).status, 1);
  second.exec("UPDATE items SET encrypted=1 WHERE kind='secret'");
  second.close();
  writeFileSync(join(dir, "history.db-wal"), "NexusFixturePlaintextCannotPersist", "utf16le");
  assert.equal(run("../verify-encryption.mjs", dir).status, 1);
});
