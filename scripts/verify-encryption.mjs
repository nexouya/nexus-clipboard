// Check the disposable fixture only. This does not scan user data or claim to
// rule out leaks outside Nexus's test DB / WAL / SHM / blobs.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openFixture } from "./qa/profile.mjs";

const { db, dir } = openFixture();
const sentinel = "NexusFixturePlaintextCannotPersist";
let scanned = 0;
function scan(path, root = false) {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (root && !["history.db", "history.db-wal", "history.db-shm", "blobs"].includes(entry.name)) continue;
    const filename = join(path, entry.name);
    if (entry.isDirectory()) scan(filename);
    else if (entry.isFile()) {
      const bytes = readFileSync(filename);
      scanned++;
      if (bytes.includes(Buffer.from(sentinel)) || bytes.includes(Buffer.from(sentinel, "utf16le"))) {
        throw new Error("Plaintext sentinel found in fixture storage");
      }
    } else throw new Error("Unexpected fixture storage entry; symlinks are not allowed");
  }
}

try {
  const hit = db.prepare("SELECT 1 FROM items_fts WHERE items_fts MATCH ? LIMIT 1").get('"' + sentinel + '"');
  const secret = db.prepare(`
    SELECT COUNT(*) AS n FROM items WHERE kind='secret' AND sensitive=1 AND encrypted=1
    AND body IS NULL AND length(cipher)>0 AND deleted_at IS NULL`).get();
  const total = db.prepare("SELECT COUNT(*) AS n FROM items WHERE kind='secret'").get();
  if (hit || secret.n !== 1 || total.n !== 1) throw new Error("Expected exactly one encrypted, non-searchable fixture");
  scan(dir, true);
  console.log(JSON.stringify({ encryptedFixture: true, scanned }));
} finally {
  db.close();
}
