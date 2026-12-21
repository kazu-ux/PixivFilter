import { expect, getServiceWorker, test } from './fixtures/extension';
import type { BrowserContext, Page } from '@playwright/test';

const TEST_URL = 'https://www.pixiv.net/tags/synthetic-test';
const USER_ID = 'user"[data-pf-user-id="injected';
const ARTWORK_ID = 'work"[data-gtm-value="injected';
const SPECIAL_TAG = 'quote"tag slash\\tag selector injection x"], [data-tag-name="safe';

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

test('同一オリジンの対象パスのみfetchの絞り込みを依頼する', async ({ context }) => {
  await setStorage(context, {
    blockUsers: [{ userId: USER_ID, userName: 'Synthetic User' }],
    blockTags: [],
  });
  const page = await openSyntheticPage(context);
  const safe = { id: 'safe', userId: 'safe-user' };
  const body = JSON.stringify({ illust: [{ id: 'blocked', userId: USER_ID }, safe] }, null, 2);
  const target = '/ajax/search/artworks/test';
  const paths = { unrelated: '/ajax/user/123', crossOrigin: `https://example.test${target}`, target };
  for (const path of Object.values(paths)) {
    await page.route(new URL(path, TEST_URL).href, (route) => route.fulfill({
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': new URL(TEST_URL).origin },
      body,
    }));
  }

  const { unrelated, crossOrigin, matching } = await page.evaluate(async (urls) => {
    const originalPost = window.postMessage;
    let requests = 0;
    window.postMessage = new Proxy(originalPost, {
      apply(post, receiver, args) {
        const message: unknown = args[0];
        if (typeof message === 'object' && message !== null && 'type' in message &&
            message.type === 'pixiv-filter:request:v1') requests++;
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
  }, paths);

  expect(unrelated).toEqual({ body, requests: 0 });
  expect(crossOrigin).toEqual({ body, requests: 0 });
  expect(matching.requests).toBe(1);
  expect(JSON.parse(matching.body)).toEqual({ illust: [safe] });
});

test('特殊な文字を含むユーザーID・作品ID・タグにエスケープしたセレクターを使う', async ({ context }) => {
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

test('ブロックリスト変更時は既存カードを再判定し、通常の追加時は再判定しない', async ({ context }) => {
  await setStorage(context, { blockUsers: [], blockTags: [] });
  const page = await openSyntheticPage(context);
  await page.evaluate(() => {
    document.querySelector('#app')!.innerHTML = `
      <li id="user" data-pf-user-id="42"></li>
      <li id="tag"><button data-tag-name="blocked"></button></li>
      <li id="safe" style="display:grid" data-pf-user-id="420"></li>`;
  });
  await expect(page.locator('#user')).not.toHaveCSS('display', 'none');
  await setStorage(context, { blockUsers: [{ userId: '42', userName: 'Test' }] });
  await expect(page.locator('#user')).toHaveCSS('display', 'none');
  await expect(page.locator('#tag')).not.toHaveCSS('display', 'none');
  await setStorage(context, { blockUsers: [], blockTags: ['blocked'] });
  await expect(page.locator('#tag')).toHaveCSS('display', 'none');
  await expect(page.locator('#user')).toHaveCSS('display', 'none');
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('#tag')!.style.display = 'flex';
    document.body.insertAdjacentHTML('beforeend', '<li id="new" data-pf-user-id="42"></li>');
    document.querySelector('#new')!.insertAdjacentHTML('beforeend', '<span></span>');
  });
  await expect(page.locator('#new')).not.toHaveCSS('display', 'none');
  await page.locator('#new span').evaluate(span => {
    span.insertAdjacentHTML('beforeend', '<button data-tag-name="blocked"></button>');
  });
  await expect(page.locator('#new')).toHaveCSS('display', 'none');
  await expect(page.locator('#tag')).toHaveCSS('display', 'flex');
  await expect(page.locator('#safe')).toHaveCSS('display', 'grid');
});

test('後から付与される小説タグ・遅延するID・既存ラッパー内のリンクに対応する', async ({ context }) => {
  await setStorage(context, { blockUsers: [{ userId: '42', userName: 'Test' }], blockTags: ['blocked'] });
  const page = await openSyntheticPage(context);
  await page.evaluate(() => {
    const list = document.createElement('ul');
    document.body.append(list);
    list.innerHTML = `
      <li id="novel"><a href="/novel/1"></a><span></span></li>
      <li id="late"><div aria-haspopup="true"><a href="/users/42"></a></div></li>
      <li id="link"><div aria-haspopup="true"><a href="/users/42"></a></div></li>`;
  });
  await expect(page.locator('.pf-wrapper')).toHaveCount(2);
  await page.evaluate(() => {
    document.querySelector('#late a')!.setAttribute('data-gtm-value', '42');
    document.querySelector('#novel span')!.innerHTML = '<a class="gtm-novel-searchpage-result-tag" data-gtm-label="blocked"></a>';
  });
  await expect(page.locator('#novel')).toHaveCSS('display', 'none');
  await expect(page.locator('#late')).toHaveCSS('display', 'none');
  await page.locator('#link [aria-haspopup]').evaluate(el => {
    el.innerHTML = '<a href="/users/42" data-gtm-value="42"></a>';
  });
  await expect(page.locator('#link')).toHaveCSS('display', 'none');
  await expect(page.locator('.pf-user-ng-button')).toHaveCount(2);
  await expect(page.locator('.pf-wrapper')).toHaveCount(2);
  await expect(page.locator('.pf-tag-ng-button')).toHaveCount(1);
});

test('作品リンクの前後どちらに届いたAPIタグも、SPA復帰時も適用する', async ({ context }) => {
  await setStorage(context, { blockUsers: [], blockTags: ['blocked'] });
  const page = await openSyntheticPage(context);
  await page.route('**/ajax/search/artworks/**', route => route.fulfill({
    json: { data: ['first', 'second'].map(id => ({ id, tags: ['blocked'] })) },
  }));
  await page.evaluate(async () => {
    document.querySelector('#app')!.innerHTML = `
      <li id="first"><a href="/artworks/first" data-gtm-value="first"></a></li>
      <li id="second"></li>`;
    await fetch('/ajax/search/artworks/test');
  });
  await expect(page.locator('#first')).toHaveCSS('display', 'none');
  await page.locator('#second').evaluate(el => {
    el.innerHTML = '<a href="/artworks/second" data-gtm-value="second"></a>';
  });
  await expect(page.locator('#second')).toHaveCSS('display', 'none');
  await page.evaluate(async () => {
    document.querySelector<HTMLElement>('#first')!.style.display = '';
    await fetch('/ajax/search/artworks/test');
  });
  await expect(page.locator('#first')).toHaveCSS('display', 'none');
  await expect(page.locator('.pf-tag-container')).toHaveCount(2);
  await page.evaluate(() => {
    history.pushState(null, '', '/');
    document.querySelector('#app')!.innerHTML = '<li id="replacement"><a href="/artworks/first" data-gtm-value="first"></a></li>';
  });
  await expect(page.locator('.pf-tag-container')).toHaveCount(0);
  await page.evaluate(() => {
    history.pushState(null, '', '/tags/next');
    document.body.append(document.createElement('aside'));
  });
  await expect(page.locator('#replacement')).toHaveCSS('display', 'none');
  await expect(page.locator('.pf-tag-container')).toHaveCount(1);
});

test('旧sessionStorageキーを削除し、ストレージ変更時も復元しない', async ({ context }) => {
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

test('ブロックボタンは完全一致するタグとユーザーのみ非表示にし、無関係なカードを選択しない', async ({ context }) => {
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

test('不正なブリッジメッセージを例外や状態変更なしに無視し、有効なリクエストを処理する', async ({ context }) => {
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

test('ブリッジのタイムアウト時は元の応答を返し、リクエストIDが一致しない応答を無視する', async ({ context }) => {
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
