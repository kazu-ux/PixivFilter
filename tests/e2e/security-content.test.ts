import { expect, test } from './fixtures/extension';
import type { BrowserContext, Page } from '@playwright/test';

const TEST_URL = 'https://www.pixiv.net/tags/synthetic-test';
const USER_ID = 'user"[data-pf-user-id="injected';
const ARTWORK_ID = 'work"[data-gtm-value="injected';
const SPECIAL_TAG = 'quote"tag slash\\tag selector injection x"], [data-tag-name="safe';

const getServiceWorker = async (context: BrowserContext) => {
  const [worker] = context.serviceWorkers();
  return worker ?? context.waitForEvent('serviceworker');
};

const setStorage = async (context: BrowserContext, value: object) => {
  const worker = await getServiceWorker(context);
  await worker.evaluate((config) => chrome.storage.local.set(config), value);
};

const readStorage = async (context: BrowserContext) => {
  const worker = await getServiceWorker(context);
  return worker.evaluate(() => chrome.storage.local.get(['blockUsers', 'blockTags']));
};

const openSyntheticPage = async (context: BrowserContext) => {
  const page = await context.newPage();
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === 'chrome-extension:') {
      await route.continue();
      return;
    }
    if (url.origin === 'https://www.pixiv.net' && url.pathname.startsWith('/tags/')) {
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><head></head><body><main id="app"></main></body></html>',
      });
      return;
    }
    await route.abort();
  });
  await page.goto(TEST_URL);
  await page.waitForFunction(() => !window.fetch.toString().includes('[native code]'));
  return page;
};

const startExceptionCapture = async (page: Page) => {
  const client = await page.context().newCDPSession(page);
  const exceptions: string[] = [];
  client.on('Runtime.exceptionThrown', (event) => {
    exceptions.push(event.exceptionDetails.exception?.description ?? event.exceptionDetails.text);
  });
  await client.send('Runtime.enable');
  return { client, exceptions };
};

test('filters actual fetch responses for blocked users and tags in nested arrays', async ({ context }) => {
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

test('uses escaped selectors for special user IDs, artwork IDs, and tags', async ({ context }) => {
  await setStorage(context, {
    blockUsers: [{ userId: USER_ID, userName: 'Synthetic User' }],
    blockTags: [SPECIAL_TAG],
  });
  const page = await openSyntheticPage(context);
  await page.evaluate(({ userId, artworkId, tag }) => {
    const list = document.createElement('ul');
    for (const [id, attr, value] of [
      ['user-card', 'data-pf-user-id', userId],
      ['tag-card', 'data-tag-name', tag],
      ['safe-card', 'data-gtm-value', artworkId],
    ] as const) {
      const card = document.createElement('li');
      card.id = id;
      const element = document.createElement(id === 'safe-card' ? 'a' : 'button');
      element.setAttribute(attr, value);
      if (id === 'user-card') card.setAttribute(attr, value);
      if (id === 'safe-card') element.setAttribute('href', `/artworks/${encodeURIComponent(artworkId)}`);
      if (id === 'safe-card') {
        const safeTag = document.createElement('button');
        safeTag.setAttribute('data-tag-name', 'safe');
        card.append(safeTag);
      }
      card.append(element);
      list.append(card);
    }
    document.body.replaceChildren(list);
  }, { userId: USER_ID, artworkId: ARTWORK_ID, tag: SPECIAL_TAG });

  await expect(page.locator('#user-card')).toHaveCSS('display', 'none');
  await expect(page.locator('#tag-card')).toHaveCSS('display', 'none');
  await expect(page.locator('#safe-card')).not.toHaveCSS('display', 'none');
  expect(await page.locator('#safe-card').getAttribute('data-pf-user-id')).toBeNull();
});

test('removes legacy session keys without restoring them on storage changes', async ({ context }) => {
  await setStorage(context, { blockUsers: [], blockTags: [] });
  const page = await openSyntheticPage(context);
  await page.evaluate(() => {
    sessionStorage.setItem('pf-blockUsers', 'legacy-users');
    sessionStorage.setItem('pf-blockTags', 'legacy-tags');
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => [
    sessionStorage.getItem('pf-blockUsers'), sessionStorage.getItem('pf-blockTags'),
  ])).toEqual([null, null]);

  await setStorage(context, {
    blockUsers: [{ userId: 'synthetic-user', userName: 'Synthetic User' }],
    blockTags: ['synthetic-tag'],
  });
  await page.route('**/ajax/search/artworks/**', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ data: [{ userId: 'synthetic-user' }, { tags: ['synthetic-tag'] }, { id: 'safe' }] }),
  }));
  await expect.poll(() => page.evaluate(async () =>
    (await fetch('/ajax/search/artworks/test')).json(),
  )).toEqual({ data: [{ id: 'safe' }] });
  await expect.poll(() => page.evaluate(() => [
    sessionStorage.getItem('pf-blockUsers'), sessionStorage.getItem('pf-blockTags'),
  ])).toEqual([null, null]);
});

test('block buttons hide exact tag and user matches without selecting unrelated cards', async ({ context }) => {
  await setStorage(context, { blockUsers: [], blockTags: [] });
  const page = await openSyntheticPage(context);
  const tags = ['quote"tag', 'slash\\tag', 'x"], [data-tag-name="safe'];
  await page.evaluate(({ tags, userId }) => {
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
  }, { tags, userId: USER_ID });
  await page.route('**/ajax/search/artworks/**', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ data: [...tags, 'safe'].map((tag, i) => ({ id: String(i), tags: [tag] })) }),
  }));
  await page.evaluate(async () => { await fetch('/ajax/search/artworks/test'); });
  await expect(page.locator('.pf-tag-container')).toHaveCount(4);
  for (let i = 0; i < tags.length; i++) {
    await page.locator(`#tag-${i} .pf-tag-ng-button`).evaluate((element: HTMLElement) => element.click());
    await expect(page.locator(`#tag-${i}`)).toHaveCSS('display', 'none');
    await expect(page.locator('#tag-3')).not.toHaveCSS('display', 'none');
  }
  await page.locator('#user-button-card .pf-user-ng-button').click();
  await expect(page.locator('#user-button-card')).toHaveCSS('display', 'none');
  await expect.poll(() => readStorage(context)).toEqual({
    blockUsers: [{ userId: USER_ID, userName: 'Synthetic User' }], blockTags: tags,
  });
});

test('ignores malformed bridge messages without exceptions or state changes, then handles valid requests', async ({ context }) => {
  await setStorage(context, {
    blockUsers: [{ userId: 'blocked-user', userName: 'Synthetic User' }],
    blockTags: ['blocked-tag'],
  });
  const page = await openSyntheticPage(context);
  const { client, exceptions } = await startExceptionCapture(page);
  const originalStorage = await readStorage(context);

  const malformedResult = await page.evaluate(() => new Promise<unknown>((resolve) => {
    const id = crypto.randomUUID();
    const listener = (event: MessageEvent) => {
      if (event.data?.type !== 'pixiv-filter:response:v1' || event.data.id !== id) return;
      window.removeEventListener('message', listener);
      resolve(event.data.json);
    };
    window.addEventListener('message', listener);
    const messages: unknown[] = [null, [null], ['old-untyped-array'],
      { type: 'wrong:type', id: crypto.randomUUID(), json: '{}' },
      { type: 'pixiv-filter:request:v1', id, json: '{' }];
    for (const message of messages) window.postMessage(message, location.origin);
  }));
  expect(malformedResult).toBeNull();
  expect(exceptions).toEqual([]);
  expect(await readStorage(context)).toEqual(originalStorage);
  await expect(page.locator('.pf-tag-container')).toHaveCount(0);

  const filtered = await page.evaluate(({ artworkId }) => new Promise<unknown>((resolve) => {
    const card = document.createElement('li');
    const link = document.createElement('a');
    link.setAttribute('data-gtm-value', artworkId);
    link.href = `/artworks/${encodeURIComponent(artworkId)}`;
    card.append(link);
    document.body.append(card);
    const id = crypto.randomUUID();
    const listener = (event: MessageEvent) => {
      const message = event.data;
      if (message?.type !== 'pixiv-filter:response:v1' || message.id !== id) return;
      window.removeEventListener('message', listener);
      resolve(message.json === null ? null : JSON.parse(message.json));
    };
    window.addEventListener('message', listener);
    window.postMessage({ type: 'pixiv-filter:request:v1', id, json: JSON.stringify({
      data: [{ id: 'blocked', userId: 'blocked-user' }, { id: artworkId, tags: ['safe-tag'] }],
    }) }, location.origin);
  }), { artworkId: ARTWORK_ID });
  expect(filtered).toEqual({ data: [{ id: ARTWORK_ID, tags: ['safe-tag'] }] });
  await expect(page.locator('.pf-tag-container')).toHaveCount(1);
  expect(exceptions).toEqual([]);
  await client.detach();
});

test('fails open on bridge timeout and ignores wrong-correlation responses', async ({ context }) => {
  const page = await openSyntheticPage(context);
  await expect.poll(() => page.evaluate(() => typeof window.fetch)).toBe('function');
  await page.route('**/ajax/search/artworks/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '{"ok":true}',
  }));
  const result = await page.evaluate(async () => {
    const originalPost = window.postMessage.bind(window);
    window.postMessage = function (message: unknown, targetOrigin: string | WindowPostMessageOptions = {}, transfer?: Transferable[]) {
      if (typeof message === 'object' && message !== null && 'type' in message &&
          message.type === 'pixiv-filter:request:v1') {
        originalPost({ type: 'pixiv-filter:response:v1', id: crypto.randomUUID(), json: '{"ok":false}' }, location.origin);
        return;
      }
      originalPost(message, typeof targetOrigin === 'string' ? { targetOrigin, transfer } : targetOrigin);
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
