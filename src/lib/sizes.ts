import { useEffect, useState } from 'react';
import { ocean } from './bridge';

const known = new Map<string, number | null>();

export function formatSize(bytes: number | null | undefined) {
  if (!bytes) return undefined;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(bytes >= 10 * 1024 ** 3 ? 0 : 1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

export type SizeState = { state: 'loading' } | { state: 'unknown' } | { state: 'known'; text: string };

/** Links whose size could not be read are asked again after this long (the server may be back). */
const RETRY_UNKNOWN_MS = 60_000;
const failedAt = new Map<string, number>();
const isMissing = (u: string) => !known.has(u) || (known.get(u) == null && Date.now() - (failedAt.get(u) ?? 0) > RETRY_UNKNOWN_MS);

const inflight = new Set<string>();
const waiters = new Set<() => void>();
const notifyAll = () => waiters.forEach((fn) => fn());

/** File sizes for download links, fetched once per link and shared (including in-flight requests) across components. */
export function useSizes(urls: string[]) {
  const key = urls.join('\n');
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    waiters.add(bump);
    const missing = urls.filter((u) => isMissing(u) && !inflight.has(u));
    if (missing.length && ocean) {
      missing.forEach((u) => inflight.add(u));
      bump();
      ocean
        .sourceSizes(missing)
        .then((r) => {
          for (const [u, s] of Object.entries(r)) {
            known.set(u, s);
            if (s == null) failedAt.set(u, Date.now());
          }
        })
        .catch(() => missing.forEach((u) => (known.set(u, null), failedAt.set(u, Date.now()))))
        .finally(() => {
          missing.forEach((u) => inflight.delete(u));
          notifyAll();
        });
    }
    return () => {
      waiters.delete(bump);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (url: string): SizeState => {
    if (inflight.has(url) || !known.has(url)) return { state: 'loading' };
    const text = formatSize(known.get(url));
    return text ? { state: 'known', text } : { state: 'unknown' };
  };
}
