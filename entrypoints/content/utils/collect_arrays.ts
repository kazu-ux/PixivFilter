/**
 * 再帰的にオブジェクトを探索して、値が配列のものを収集する関数
 * @param obj - 対象のオブジェクト
 * @returns 配列を結合した一つの配列
 */
function collectArrays(obj: unknown): unknown[] {
  const result: unknown[] = [];
  if (typeof obj !== 'object' || obj === null) return result;

  const values: unknown[] = Object.values(obj);
  for (const value of values) {
    if (Array.isArray(value)) {
      for (const item of value) result.push(item);
    } else if (typeof value === 'object' && value !== null) {
      result.push(...collectArrays(value));
    }
  }

  return result;
}

export default collectArrays;
