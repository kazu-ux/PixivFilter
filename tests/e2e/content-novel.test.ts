import { expect, test } from './fixtures/extension';
import {
  openSyntheticPage,
  readStorage,
  setStorage,
} from './fixtures/synthetic-page';
import type { Page } from '@playwright/test';

type NovelCardInput = {
  id: string;
  novelId: string;
  authorId: string;
  authorName: string;
  tags: string[];
};

const addNovelCards = async (page: Page, cards: NovelCardInput[]) => {
  await page.evaluate((items) => {
    const app = document.querySelector('#app');
    if (!app) throw new Error('Missing #app');
    for (const item of items) {
      const card = document.createElement('li');
      card.id = item.id;
      const novelLink = document.createElement('a');
      novelLink.href = `/novel/show.php?id=${encodeURIComponent(item.novelId)}`;
      card.append(novelLink);
      const author = document.createElement('div');
      author.setAttribute('aria-haspopup', 'true');
      const authorLink = document.createElement('a');
      authorLink.href = `/users/${encodeURIComponent(item.authorId)}`;
      authorLink.setAttribute('data-gtm-value', item.authorId);
      const authorName = document.createElement('span');
      authorName.setAttribute('title', item.authorName);
      authorName.textContent = item.authorName;
      authorLink.append(authorName);
      author.append(authorLink);
      card.append(author);
      for (const tag of item.tags) {
        const span = document.createElement('span');
        const tagElement = document.createElement('a');
        tagElement.className = 'gtm-novel-searchpage-result-tag';
        tagElement.setAttribute('data-gtm-label', tag);
        tagElement.textContent = tag;
        span.append(tagElement);
        card.append(span);
      }
      app.append(card);
    }
  }, cards);
};

// biome-ignore lint/security/noSecrets: 日本語のテストタイトル
test('小説検索APIの応答からブロック対象の作者とタグを除外し、広告と無関係な作品の順序を保つ', async ({
  context,
}) => {
  await setStorage(context, {
    blockUsers: [{ userId: 'novel-blocked-author', userName: 'Novel Author' }],
    blockTags: ['novel-blocked-tag'],
  });
  const page = await openSyntheticPage(context);
  const input = {
    body: {
      novel: {
        data: [
          {
            id: 'author-only',
            userId: 'novel-blocked-author',
            tags: ['safe-tag'],
          },
          { id: 'first-safe', userId: 'safe-author', tags: ['safe-tag'] },
          {
            id: 'ad',
            isAdContainer: true,
            userId: 'novel-blocked-author',
            tags: ['novel-blocked-tag'],
          },
          {
            id: 'tag-only',
            userId: 'safe-author',
            tags: ['novel-blocked-tag'],
          },
          { id: 'second-safe', userId: 'safe-author', tags: ['other-tag'] },
        ],
      },
    },
  };
  await page.route('**/ajax/search/novels/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(input),
    }),
  );
  const result = await page.evaluate(
    async (): Promise<{
      body: { novel: { data: { id: string }[] } };
    }> => {
      const response = await window.fetch('/ajax/search/novels/test');
      return await response.json();
    },
  );

  expect(result.body.novel.data.map((item) => item.id)).toEqual([
    'first-safe',
    'ad',
    'second-safe',
  ]);
});

test('小説カードに作者ボタンとタグごとのボタンを追加し、再挿入しても重複させない', async ({
  context,
}) => {
  await setStorage(context, { blockUsers: [], blockTags: [] });
  const page = await openSyntheticPage(context);
  await addNovelCards(page, [
    {
      id: 'novel-card',
      novelId: '1001',
      authorId: 'novel-author-1',
      authorName: 'Novel Author',
      tags: ['novel-tag-a', 'novel-tag-b'],
    },
  ]);
  const card = page.locator('#novel-card');
  await expect(card.locator('.pf-user-ng-button')).toHaveCount(1);
  await expect(card.locator('.pf-tag-ng-button')).toHaveCount(2);
  await expect(
    card.locator('.pf-tag-ng-button[data-tag-name="novel-tag-a"]'),
  ).toHaveCount(1);
  await expect(
    card.locator('.pf-tag-ng-button[data-tag-name="novel-tag-b"]'),
  ).toHaveCount(1);
  await expect(page.locator('.pf-tag-toggle-button')).toHaveCount(0);

  await page.evaluate(() => {
    const app = document.querySelector('#app');
    const card = document.querySelector('#novel-card');
    if (!app || !card) throw new Error('Missing #app or #novel-card');
    app.append(card);
    const marker = document.createElement('li');
    marker.id = 'reinsert-marker';
    const span = document.createElement('span');
    const tag = document.createElement('a');
    tag.className = 'gtm-novel-searchpage-result-tag';
    tag.setAttribute('data-gtm-label', 'marker-tag');
    span.append(tag);
    marker.append(span);
    app.append(marker);
  });
  await expect(page.locator('#reinsert-marker .pf-tag-ng-button')).toHaveCount(
    1,
  );
  await page
    .locator('#reinsert-marker')
    .evaluate((element) => element.remove());
  await expect(card.locator('.pf-wrapper')).toHaveCount(1);
  await expect(card.locator('.pf-user-ng-button')).toHaveCount(1);
  await expect(card.locator('.pf-tag-ng-button')).toHaveCount(2);
  await expect(page.locator('.pf-tag-toggle-button')).toHaveCount(0);
});

test('小説カードの作者ブロックで同じ作者の別作品を即座に非表示にする', async ({
  context,
}) => {
  await setStorage(context, { blockUsers: [], blockTags: [] });
  const page = await openSyntheticPage(context);
  await addNovelCards(page, [
    {
      id: 'author-target',
      novelId: '101',
      authorId: 'novel-author-1',
      authorName: 'Novel Author',
      tags: ['novel-tag-a'],
    },
    {
      id: 'author-same',
      novelId: '102',
      authorId: 'novel-author-1',
      authorName: 'Novel Author',
      tags: ['novel-tag-b'],
    },
    {
      id: 'author-safe',
      novelId: '103',
      authorId: 'novel-author-2',
      authorName: 'Other Author',
      tags: ['novel-tag-a'],
    },
  ]);
  await expect(page.locator('#author-target .pf-user-ng-button')).toHaveCount(
    1,
  );
  await expect(page.locator('#author-same .pf-user-ng-button')).toHaveCount(1);
  await expect(page.locator('#author-safe .pf-user-ng-button')).toHaveCount(1);
  await expect(page.locator('#author-target')).not.toHaveCSS('display', 'none');

  await page.locator('#author-target .pf-user-ng-button').click();
  await expect(page.locator('#author-target')).toHaveCSS('display', 'none');
  await expect(page.locator('#author-same')).toHaveCSS('display', 'none');
  await expect(page.locator('#author-safe')).not.toHaveCSS('display', 'none');
  await expect
    .poll(() => readStorage(context))
    .toEqual({
      blockUsers: [{ userId: 'novel-author-1', userName: 'Novel Author' }],
      blockTags: [],
    });

  await addNovelCards(page, [
    {
      id: 'author-late',
      novelId: '104',
      authorId: 'novel-author-1',
      authorName: 'Novel Author',
      tags: ['novel-tag-c'],
    },
  ]);
  await expect(page.locator('#author-late .pf-user-ng-button')).toHaveCount(1);
  await expect(page.locator('#author-late')).toHaveCSS('display', 'none');
});

test('小説カードのタグブロックで同じタグの別作者作品を即座に非表示にする', async ({
  context,
}) => {
  await setStorage(context, { blockUsers: [], blockTags: [] });
  const page = await openSyntheticPage(context);
  await addNovelCards(page, [
    {
      id: 'tag-target',
      novelId: '201',
      authorId: 'novel-author-a',
      authorName: 'Author A',
      tags: ['novel-tag-blocked', 'novel-tag-safe'],
    },
    {
      id: 'tag-same',
      novelId: '202',
      authorId: 'novel-author-b',
      authorName: 'Author B',
      tags: ['novel-tag-blocked'],
    },
    {
      id: 'tag-safe',
      novelId: '203',
      authorId: 'novel-author-b',
      authorName: 'Author B',
      tags: ['novel-tag-safe'],
    },
  ]);
  const blockedTagButton = page.locator(
    '#tag-target .pf-tag-ng-button[data-tag-name="novel-tag-blocked"]',
  );
  await expect(blockedTagButton).toHaveCount(1);
  await expect(
    page.locator(
      '#tag-same .pf-tag-ng-button[data-tag-name="novel-tag-blocked"]',
    ),
  ).toHaveCount(1);
  await expect(
    page.locator('#tag-safe .pf-tag-ng-button[data-tag-name="novel-tag-safe"]'),
  ).toHaveCount(1);
  await expect(page.locator('#tag-target')).not.toHaveCSS('display', 'none');

  await blockedTagButton.evaluate((element: HTMLElement) => element.click());
  await expect(page.locator('#tag-target')).toHaveCSS('display', 'none');
  await expect(page.locator('#tag-same')).toHaveCSS('display', 'none');
  await expect(page.locator('#tag-safe')).not.toHaveCSS('display', 'none');
  await expect
    .poll(() => readStorage(context))
    .toEqual({
      blockUsers: [],
      blockTags: ['novel-tag-blocked'],
    });

  await addNovelCards(page, [
    {
      id: 'tag-late',
      novelId: '204',
      authorId: 'novel-author-c',
      authorName: 'Author C',
      tags: ['novel-tag-blocked'],
    },
  ]);
  await expect(
    page.locator(
      '#tag-late .pf-tag-ng-button[data-tag-name="novel-tag-blocked"]',
    ),
  ).toHaveCount(1);
  await expect(page.locator('#tag-late')).toHaveCSS('display', 'none');
});
