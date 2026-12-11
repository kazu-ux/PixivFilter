const works: WorkData[] = [];

function filterData(data: unknown): unknown {
  // sessionStorage のパースと Set 生成は再帰呼び出しをまたがず 1 回だけ行う
  const blockUsers: BlockUser[] = JSON.parse(
    sessionStorage.getItem('pf-blockUsers') || '[]'
  );
  const blockTags: string[] = JSON.parse(
    sessionStorage.getItem('pf-blockTags') || '[]'
  );
  const blockUserIds = new Set(blockUsers.map((u) => u.userId));
  const blockTagSet = new Set(blockTags);

  function _filter(data: unknown): unknown {
    if (Array.isArray(data)) {
      const filteredData: WorkData[] = data.filter((item: WorkData) => {
        return (
          item.isAdContainer ||
          !(
            item.tags?.some((tag) => blockTagSet.has(tag)) ||
            blockUserIds.has(item.userId ?? '')
          )
        );
      });

      const isWork = filteredData.some(
        (item: WorkData) => item.id && item.userId
      );
      if (isWork) {
        works.push(...filteredData);
      }
      console.log('フィルタリング...');

      return filteredData;
    }

    if (typeof data !== 'object' || data === null) return data;

    const record = data as Record<string, unknown>;
    for (const key in record) {
      if (record[key] === null) return data;
      if (typeof record[key] === 'object') {
        record[key] = _filter(record[key]);
      }
    }

    return data;
  }

  return _filter(data);
}

export default filterData;
