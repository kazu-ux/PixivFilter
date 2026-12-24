import { expect, test } from './fixtures/extension';
import {
  SPECIAL_TAG,
  TEST_URL,
  USER_ID,
  openSyntheticPage,
  readStorage,
  setStorage,
} from './fixtures/synthetic-page';
import type { Page } from '@playwright/test';

const ARTWORK_ID = 'work"[data-gtm-value="injected';

const startExceptionCapture = async (page: Page) => {
  const client = await page.context().newCDPSession(page);
  const exceptions: string[] = [];
  client.on('Runtime.exceptionThrown', (event) => {
    exceptions.push(
      event.exceptionDetails.exception?.description ??
        event.exceptionDetails.text,
    );
  });
  await client.send('Runtime.enable');
  return { client, exceptions };
};

test('同一オリジンの対象パスのみfetchの絞り込みを依頼する', async ({
  context,
}) => {
  await setStorage(context, {
    blockUsers: [{ userId: USER_ID, userName: 'Synthetic User' }],
    blockTags: [],
  });
  const page = await openSyntheticPage(context);
  const safe = { id: 'safe', userId: 'safe-user' };
  const body = JSON.stringify(
    { illust: [{ id: 'blocked', userId: USER_ID }, safe] },
    null,
    2,
  );
  const target = '/ajax/search/artworks/test';
  const paths = {
    unrelated: '/ajax/user/123',
    crossOrigin: `https://example.test${target}`,
    target,
  };
  for (const path of Object.values(paths)) {
    await page.route(new URL(path, TEST_URL).href, (route) =>
      route.fulfill({
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': new URL(TEST_URL).origin },
        body,
      }),
    );
  }

  const { unrelated, crossOrigin, matching } = await page.evaluate(
    async (urls) => {
      const originalPost = window.postMessage;
      let requests = 0;
      window.postMessage = new Proxy(originalPost, {
        apply(post, receiver, args) {
          const message: unknown = args[0];
          if (
            typeof message === 'object' &&
            message !== null &&
            'type' in message &&
            message.type === 'pixiv-filter:request:v1'
          )
            requests++;
          return Reflect.apply(post, receiver, args);
        },
      });
      const fetchResult = async (url: string) => {
        requests = 0;
        const response = await window.fetch(url);
        return { body: await response.text(), requests };
      };
      try {
        return {
          unrelated: await fetchResult(urls.unrelated),
          crossOrigin: await fetchResult(urls.crossOrigin),
          matching: await fetchResult(urls.target),
        };
      } finally {
        window.postMessage = originalPost;
      }
    },
    paths,
  );

  expect(unrelated).toEqual({ body, requests: 0 });
  expect(crossOrigin).toEqual({ body, requests: 0 });
  expect(matching.requests).toBe(1);
  expect(JSON.parse(matching.body)).toEqual({ illust: [safe] });
});

test('特殊な文字を含むユーザーID・作品ID・タグにエスケープしたセレクターを使う', async ({
  context,
}) => {
  await setStorage(context, {
    blockUsers: [{ userId: USER_ID, userName: 'Synthetic User' }],
    blockTags: [SPECIAL_TAG],
  });
  const page = await openSyntheticPage(context);
  await page.evaluate(
    ({ userId, artworkId, tag }) => {
      const list = document.createElement('ul');
      for (const [id, attr, value] of [
        ['user-card', 'data-pf-user-id', userId],
        ['tag-card', 'data-tag-name', tag],
        ['safe-card', 'data-gtm-value', artworkId],
      ] as const) {
        const card = document.createElement('li');
        card.id = id;
        const element = document.createElement(
          id === 'safe-card' ? 'a' : 'button',
        );
        element.setAttribute(attr, value);
        if (id === 'user-card') card.setAttribute(attr, value);
        if (id === 'safe-card')
          element.setAttribute(
            'href',
            `/artworks/${encodeURIComponent(artworkId)}`,
          );
        if (id === 'safe-card') {
          const safeTag = document.createElement('button');
          safeTag.setAttribute('data-tag-name', 'safe');
          card.append(safeTag);
        }
        card.append(element);
        list.append(card);
      }
      document.body.replaceChildren(list);
    },
    { userId: USER_ID, artworkId: ARTWORK_ID, tag: SPECIAL_TAG },
  );

  await expect(page.locator('#user-card')).toHaveCSS('display', 'none');
  await expect(page.locator('#tag-card')).toHaveCSS('display', 'none');
  await expect(page.locator('#safe-card')).not.toHaveCSS('display', 'none');
  expect(
    await page.locator('#safe-card').getAttribute('data-pf-user-id'),
  ).toBeNull();
});

test('旧sessionStorageキーを削除し、ストレージ変更時も復元しない', async ({
  context,
}) => {
  await setStorage(context, { blockUsers: [], blockTags: [] });
  const page = await openSyntheticPage(context);
  await page.evaluate(() => {
    sessionStorage.setItem('pf-blockUsers', 'legacy-users');
    sessionStorage.setItem('pf-blockTags', 'legacy-tags');
  });
  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() => [
        sessionStorage.getItem('pf-blockUsers'),
        sessionStorage.getItem('pf-blockTags'),
      ]),
    )
    .toEqual([null, null]);

  await setStorage(context, {
    blockUsers: [{ userId: 'synthetic-user', userName: 'Synthetic User' }],
    blockTags: ['synthetic-tag'],
  });
  await page.route('**/ajax/search/artworks/**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        data: [
          { userId: 'synthetic-user' },
          { tags: ['synthetic-tag'] },
          { id: 'safe' },
        ],
      }),
    }),
  );
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await fetch('/ajax/search/artworks/test')).json(),
      ),
    )
    .toEqual({ data: [{ id: 'safe' }] });
  await expect
    .poll(() =>
      page.evaluate(() => [
        sessionStorage.getItem('pf-blockUsers'),
        sessionStorage.getItem('pf-blockTags'),
      ]),
    )
    .toEqual([null, null]);
});

test('ブロックボタンは完全一致するタグとユーザーのみ非表示にし、無関係なカードを選択しない', async ({
  context,
}) => {
  await setStorage(context, { blockUsers: [], blockTags: [] });
  const page = await openSyntheticPage(context);
  const tags = ['quote"tag', 'slash\\tag', 'x"], [data-tag-name="safe'];
  await page.evaluate(
    ({ tags, userId }) => {
      const list = document.createElement('ul');
      [...tags, 'safe'].forEach((tag, i) => {
        const card = document.createElement('li');
        card.id = `tag-${i}`;
        const link = document.createElement('a');
        link.href = `/artworks/${i}`;
        link.setAttribute('data-gtm-value', String(i));
        link.textContent = tag;
        card.append(link);
        list.append(card);
      });
      const userCard = document.createElement('li');
      userCard.id = 'user-button-card';
      const user = document.createElement('div');
      user.setAttribute('aria-haspopup', 'true');
      const link = document.createElement('a');
      link.href = `/users/${encodeURIComponent(userId)}`;
      link.setAttribute('data-gtm-value', userId);
      link.textContent = 'Synthetic User';
      user.append(link);
      userCard.append(user);
      list.append(userCard);
      document.body.append(list);
    },
    { tags, userId: USER_ID },
  );
  await page.route('**/ajax/search/artworks/**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        data: [...tags, 'safe'].map((tag, i) => ({
          id: String(i),
          tags: [tag],
        })),
      }),
    }),
  );
  await page.evaluate(async () => {
    await fetch('/ajax/search/artworks/test');
  });
  await expect(page.locator('.pf-tag-container')).toHaveCount(4);
  for (let i = 0; i < tags.length; i++) {
    await page
      .locator(`#tag-${i} .pf-tag-ng-button`)
      .evaluate((element: HTMLElement) => element.click());
    await expect(page.locator(`#tag-${i}`)).toHaveCSS('display', 'none');
    await expect(page.locator('#tag-3')).not.toHaveCSS('display', 'none');
  }
  await page.locator('#user-button-card .pf-user-ng-button').click();
  await expect(page.locator('#user-button-card')).toHaveCSS('display', 'none');
  await expect
    .poll(() => readStorage(context))
    .toEqual({
      blockUsers: [{ userId: USER_ID, userName: 'Synthetic User' }],
      blockTags: tags,
    });
});

test('不正なブリッジメッセージを例外や状態変更なしに無視し、有効なリクエストを処理する', async ({
  context,
}) => {
  await setStorage(context, {
    blockUsers: [{ userId: 'blocked-user', userName: 'Synthetic User' }],
    blockTags: ['blocked-tag'],
  });
  const page = await openSyntheticPage(context);
  const { client, exceptions } = await startExceptionCapture(page);
  const originalStorage = await readStorage(context);

  const malformedResult = await page.evaluate(
    () =>
      new Promise<unknown>((resolve) => {
        const id = crypto.randomUUID();
        const listener = (event: MessageEvent) => {
          if (
            event.data?.type !== 'pixiv-filter:response:v1' ||
            event.data.id !== id
          )
            return;
          window.removeEventListener('message', listener);
          resolve(event.data.json);
        };
        window.addEventListener('message', listener);
        const messages: unknown[] = [
          null,
          [null],
          ['old-untyped-array'],
          { type: 'wrong:type', id: crypto.randomUUID(), json: '{}' },
          { type: 'pixiv-filter:request:v1', id, json: '{' },
        ];
        for (const message of messages)
          window.postMessage(message, location.origin);
      }),
  );
  expect(malformedResult).toBeNull();
  expect(exceptions).toEqual([]);
  expect(await readStorage(context)).toEqual(originalStorage);
  await expect(page.locator('.pf-tag-container')).toHaveCount(0);

  const filtered = await page.evaluate(
    ({ artworkId }) =>
      new Promise<unknown>((resolve) => {
        const card = document.createElement('li');
        const link = document.createElement('a');
        link.setAttribute('data-gtm-value', artworkId);
        link.href = `/artworks/${encodeURIComponent(artworkId)}`;
        card.append(link);
        document.body.append(card);
        const id = crypto.randomUUID();
        const listener = (event: MessageEvent) => {
          const message = event.data;
          if (message?.type !== 'pixiv-filter:response:v1' || message.id !== id)
            return;
          window.removeEventListener('message', listener);
          resolve(message.json === null ? null : JSON.parse(message.json));
        };
        window.addEventListener('message', listener);
        window.postMessage(
          {
            type: 'pixiv-filter:request:v1',
            id,
            json: JSON.stringify({
              data: [
                { id: 'blocked', userId: 'blocked-user' },
                { id: artworkId, tags: ['safe-tag'] },
              ],
            }),
          },
          location.origin,
        );
      }),
    { artworkId: ARTWORK_ID },
  );
  expect(filtered).toEqual({ data: [{ id: ARTWORK_ID, tags: ['safe-tag'] }] });
  await expect(page.locator('.pf-tag-container')).toHaveCount(1);
  expect(exceptions).toEqual([]);
  await client.detach();
});

test('ブリッジのタイムアウト時は元の応答を返し、リクエストIDが一致しない応答を無視する', async ({
  context,
}) => {
  const page = await openSyntheticPage(context);
  await page.route('**/ajax/search/artworks/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{"ok":true}',
    }),
  );
  const result = await page.evaluate(async () => {
    const originalPost = window.postMessage.bind(window);
    window.postMessage = (
      message: unknown,
      targetOrigin: string | WindowPostMessageOptions = {},
      transfer?: Transferable[],
    ) => {
      if (
        typeof message === 'object' &&
        message !== null &&
        'type' in message &&
        message.type === 'pixiv-filter:request:v1'
      ) {
        originalPost(
          {
            type: 'pixiv-filter:response:v1',
            id: crypto.randomUUID(),
            json: '{"ok":false}',
          },
          location.origin,
        );
        return;
      }
      originalPost(
        message,
        typeof targetOrigin === 'string'
          ? { targetOrigin, transfer }
          : targetOrigin,
      );
    };
    const started = performance.now();
    const response = await window.fetch('/ajax/search/artworks/');
    const elapsed = performance.now() - started;
    window.postMessage = originalPost;
    return { body: await response.json(), elapsed };
  });
  expect(result.body).toEqual({ ok: true });
  expect(result.elapsed).toBeGreaterThanOrEqual(1400);
  expect(result.elapsed).toBeLessThan(4000);
});
