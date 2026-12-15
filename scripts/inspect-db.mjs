// Aggregate diagnostics only. Never print item text, paths, titles, or app names.
import { openFixture } from "./qa/profile.mjs";

const { db } = openFixture();
try {
  const rows = db.prepare("SELECT kind, COUNT(*) AS n FROM items WHERE deleted_at IS NULL GROUP BY kind").all();
  const total = rows.reduce((sum, row) => sum + row.n, 0);
  const encrypted = db.prepare("SELECT COUNT(*) AS n FROM items WHERE encrypted = 1 AND deleted_at IS NULL").get().n;
  const schema = db.prepare("PRAGMA user_version").get().user_version;
  console.log(JSON.stringify({ schema, total, encrypted, counts: Object.fromEntries(rows.map(r => [r.kind, r.n])) }));
  if (!total) process.exitCode = 1;
} finally {
  db.close();
}
