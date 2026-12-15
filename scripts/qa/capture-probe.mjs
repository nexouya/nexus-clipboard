// Persistent read-only poller. Avoids charging Node process startup to each
// sample and checks exactly which synthetic value was committed.
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { openFixture } from "./profile.mjs";

const { db } = openFixture();
const captured = db.prepare("SELECT 1 FROM items WHERE kind=? AND body=? AND deleted_at IS NULL LIMIT 1");
const secret = db.prepare("SELECT 1 FROM items WHERE kind='secret' AND encrypted=1 AND sensitive=1 AND body IS NULL AND length(cipher)>0 LIMIT 1");
try {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  console.log("ready");
  for await (const line of lines) {
    const { kind, text } = JSON.parse(line);
    const start = performance.now();
    while (!(kind === "secret" ? secret.get() : captured.get(kind, text))) {
      if (performance.now() - start > 5000) throw new Error("Capture timeout");
      await delay(2);
    }
    console.log("ok");
  }
} finally {
  db.close();
}
