/**
 * In-memory read-through cache for the /profile and /analytics page data.
 *
 * The packaged desktop runtime mounts its Next.js resources read-only, so the
 * framework's disk-backed route cache cannot be used. This keeps the same
 * trade-off in process memory: data is reused for 60 seconds, and successful
 * Server Actions clear both pages immediately for the Owner's own changes.
 * External writers (such as the Telegram bot) become visible after the window.
 */

export type PageCacheTag = "profile" | "analytics";

/** How long a cached page read stays fresh, in milliseconds. */
export const PAGE_CACHE_TTL_MS = 60_000;

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const entries = new Map<string, CacheEntry>();
/** Bumped per tag on invalidation so in-flight loads cannot repopulate stale data. */
const generations = new Map<PageCacheTag, number>();

function generationOf(tag: PageCacheTag): number {
  return generations.get(tag) ?? 0;
}

function tagPrefix(tag: PageCacheTag): string {
  return `${tag}:`;
}

/**
 * Returns the cached value for `tag`/`key`, or loads and stores it when the
 * entry is missing or older than the 60-second window.
 *
 * @param now Milliseconds since the epoch; callers pass the request time so a
 *   cached read expires 60 seconds after it was loaded.
 */
export async function cachedPageData<T>(
  tag: PageCacheTag,
  key: string,
  load: () => Promise<T>,
  now: number
): Promise<T> {
  const id = `${tagPrefix(tag)}${key}`;
  const hit = entries.get(id);
  if (hit && hit.expiresAt > now) {
    return hit.value as T;
  }

  const generation = generationOf(tag);
  const value = await load();
  // A mutation may have cleared the page while this load was in flight; do not
  // write the older result back into the fresh cache.
  if (generationOf(tag) === generation) {
    entries.set(id, { value, expiresAt: now + PAGE_CACHE_TTL_MS });
  }
  return value;
}

/**
 * Drops cached reads for one page, or both pages when no tag is given.
 * Server Actions call this only after their mutation succeeded.
 */
export function invalidatePageCache(tag?: PageCacheTag): void {
  if (tag === undefined) {
    entries.clear();
    for (const current of ["profile", "analytics"] as const) {
      generations.set(current, generationOf(current) + 1);
    }
    return;
  }
  const prefix = tagPrefix(tag);
  for (const id of entries.keys()) {
    if (id.startsWith(prefix)) entries.delete(id);
  }
  generations.set(tag, generationOf(tag) + 1);
}

/** Clears the whole cache. Used by tests between cases. */
export function resetPageCache(): void {
  entries.clear();
  generations.clear();
}
