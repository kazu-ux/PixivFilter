import { expect, test } from './fixtures/extension';
import { SPECIAL_TAG, USER_ID, openSyntheticPage, setStorage } from './fixtures/synthetic-page';

test('実際のfetch応答で、ネストされた配列内のブロック対象ユーザーとタグを除外する', async ({ context }) => {
  await setStorage(context, {
    blockUsers: [{ userId: USER_ID, userName: 'Synthetic User' }],
    blockTags: [SPECIAL_TAG],
  });
  const page = await openSyntheticPage(context);
  await expect.poll(() => page.evaluate(() => typeof window.fetch)).toBe('function');

  const input = {
    illust: [
      { id: 'blocked-user', userId: USER_ID },
      { id: 'blocked-tag', tags: [SPECIAL_TAG] },
      { id: 'ad', isAdContainer: true, userId: USER_ID, tags: [SPECIAL_TAG] },
      null,
      { id: 'safe', userId: 'safe-user', tags: ['safe'] },
    ],
    nested: { data: [{ id: 'nested-blocked', userId: USER_ID }, { id: 'nested-safe' }] },
  };
  await page.route('**/ajax/search/artworks/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(input),
  }));
  const result = await page.evaluate(async () => {
    return await (await window.fetch('/ajax/search/artworks/')).json();
  });

  expect(result.illust.map((item: { id: string } | null) => item && item.id)).toEqual(['ad', null, 'safe']);
  expect(result.nested.data.map((item: { id: string }) => item.id)).toEqual(['nested-safe']);
});
