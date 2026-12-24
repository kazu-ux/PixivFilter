import { isRecord } from './filter_bridge';

// Only called in the isolated world. Never read settings from page storage.
export default function filterData(
  data: unknown,
  blockUserIds: ReadonlySet<string>,
  blockTags: ReadonlySet<string>,
): unknown {
  if (Array.isArray(data)) {
    return data
      .filter((item: unknown) => {
        if (!isRecord(item) || item.isAdContainer) return true;
        return (
          !(typeof item.userId === 'string' && blockUserIds.has(item.userId)) &&
          !(
            Array.isArray(item.tags) &&
            item.tags.some(
              (tag: unknown) => typeof tag === 'string' && blockTags.has(tag),
            )
          )
        );
      })
      .map((item: unknown) => filterData(item, blockUserIds, blockTags));
  }
  if (isRecord(data)) {
    for (const key of Object.keys(data)) {
      data[key] = filterData(data[key], blockUserIds, blockTags);
    }
  }
  return data;
}
