import { useEffect, useState } from 'react';

export function useChromeStorage<T>(
  key: 'blockTags' | 'blockUsers',
  validate: (value: unknown) => value is T[],
) {
  const [value, setValue] = useState<T[]>([]);

  useEffect(() => {
    // 初期読み込み中に届いた変更を古い値で上書きしない。
    let acceptInitial = true;
    const apply = (next: unknown) => setValue(validate(next) ? next : []);
    const onChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== 'local' || !changes[key]) return;
      acceptInitial = false;
      apply(changes[key].newValue);
    };
    chrome.storage.onChanged.addListener(onChange);
    chrome.storage.local
      .get(key)
      .then((result) => {
        if (acceptInitial) apply(result[key]);
      })
      .catch(console.error);
    return () => {
      acceptInitial = false;
      chrome.storage.onChanged.removeListener(onChange);
    };
  }, [key, validate]);

  const save = (next: T[]) => chrome.storage.local.set({ [key]: next });
  return { value, setValue: save };
}
