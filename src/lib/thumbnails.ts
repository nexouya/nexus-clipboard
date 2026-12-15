import { getImageThumbnail } from "@/lib/api";

type Subscriber = (uri: string) => void;
interface Request {
  id: number;
  started: boolean;
  listeners: Set<Subscriber>;
}

const MAX_ACTIVE = 2;
const MAX_COUNT = 32;
// Conservative UTF-16 upper bound for the cached data URI strings; this
// does not claim to measure the browser's decoded image memory.
const MAX_BYTES = 16 * 1024 * 1024;

/** Upgrade only intersecting gallery thumbnails. Dropping a queued subscriber
 * removes the job; a native call already in flight may finish, but cannot
 * update a recycled tile or populate the cache after its last viewer left. */
export class ThumbnailQueue {
  private readonly cache = new Map<string, string>();
  private readonly requests = new Map<string, Request>();
  private bytes = 0;
  private active = 0;

  constructor(private readonly load: (id: number) => Promise<string> = getImageThumbnail) {}

  watch(key: string, id: number, notify: Subscriber) {
    const found = this.cache.get(key);
    if (found) {
      this.cache.delete(key);
      this.cache.set(key, found);
      notify(found);
      return () => {};
    }

    const job = this.requests.get(key) ?? { id, started: false, listeners: new Set<Subscriber>() };
    job.listeners.add(notify);
    this.requests.set(key, job);
    this.pump();
    return () => {
      job.listeners.delete(notify);
      if (!job.started && !job.listeners.size) this.requests.delete(key);
    };
  }

  clear() {
    this.cache.clear();
    this.bytes = 0;
  }

  private remember(key: string, uri: string) {
    const size = uri.length * 2;
    if (size > MAX_BYTES) return;
    while (this.cache.size >= MAX_COUNT || this.bytes + size > MAX_BYTES) {
      const oldest = this.cache.entries().next().value;
      if (!oldest) break;
      this.bytes -= oldest[1].length * 2;
      this.cache.delete(oldest[0]);
    }
    this.cache.set(key, uri);
    this.bytes += size;
  }

  private pump() {
    for (const [key, job] of this.requests) {
      if (this.active >= MAX_ACTIVE) return;
      if (job.started) continue;
      job.started = true;
      this.active++;
      void this.load(job.id).then((uri) => {
        if (!job.listeners.size || !uri.startsWith("data:image/")) return;
        this.remember(key, uri);
        for (const notify of job.listeners) notify(uri);
      }).catch(() => {
        // An inline preview is already visible. Never fall back to a full blob.
      }).finally(() => {
        this.active--;
        this.requests.delete(key);
        this.pump();
      });
    }
  }
}

export const galleryThumbnails = new ThumbnailQueue();
