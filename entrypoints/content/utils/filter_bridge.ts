export const FILTER_REQUEST = 'pixiv-filter:request:v1';
export const FILTER_RESPONSE = 'pixiv-filter:response:v1';
export const MAX_JSON_LENGTH = 5 * 1024 * 1024;
export const FILTER_TIMEOUT_MS = 1500;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isRequestId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
}

export type WorkTags = { id: string; tags: string[] };

export function isWorkTags(value: unknown): value is WorkTags {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    Array.isArray(value.tags) &&
    value.tags.every((tag) => typeof tag === 'string')
  );
}

// Bound untrusted JSON before traversing it or building UI from it.
export function parseFilterJson(json: unknown): unknown {
  if (typeof json !== 'string' || json.length > MAX_JSON_LENGTH) {
    throw new Error('Invalid filter payload');
  }
  const data: unknown = JSON.parse(json);
  const pending = [{ value: data, depth: 0 }];
  let count = 0;
  while (pending.length) {
    const next = pending.pop();
    if (!next) break;
    const { value, depth } = next;
    if (++count > 100000 || depth > 64)
      throw new Error('Filter payload too complex');
    if (value !== null && typeof value === 'object') {
      for (const child of Object.values(value)) {
        pending.push({ value: child, depth: depth + 1 });
      }
    }
  }
  return data;
}
