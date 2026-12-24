import { expect, test } from './fixtures/extension';
import { openSyntheticPage, setStorage } from './fixtures/synthetic-page';

test('ブロックリスト変更時は既存カードを再判定し、通常の追加時は再判定しない', async ({
  context,
}) => {
  await setStorage(context, { blockUsers: [], blockTags: [] });
  const page = await openSyntheticPage(context);
  await page.evaluate(() => {
    const app = document.querySelector('#app');
    if (!app) throw new Error('Missing #app');
    app.innerHTML = `
      <li id="user" data-pf-user-id="42"></li>
      <li id="tag"><button data-tag-name="blocked"></button></li>
      <li id="safe" style="display:grid" data-pf-user-id="420"></li>`;
  });
  await expect(page.locator('#user')).not.toHaveCSS('display', 'none');
  await setStorage(context, {
    blockUsers: [{ userId: '42', userName: 'Test' }],
  });
  await expect(page.locator('#user')).toHaveCSS('display', 'none');
  await expect(page.locator('#tag')).not.toHaveCSS('display', 'none');
  await setStorage(context, { blockUsers: [], blockTags: ['blocked'] });
  await expect(page.locator('#tag')).toHaveCSS('display', 'none');
  await expect(page.locator('#user')).toHaveCSS('display', 'none');
  await page.evaluate(() => {
    const tag = document.querySelector<HTMLElement>('#tag');
    if (!tag) throw new Error('Missing #tag');
    tag.style.display = 'flex';
    document.body.insertAdjacentHTML(
      'beforeend',
      '<li id="new" data-pf-user-id="42"></li>',
    );
    const card = document.querySelector('#new');
    if (!card) throw new Error('Missing #new');
    card.insertAdjacentHTML('beforeend', '<span></span>');
  });
  await expect(page.locator('#new')).not.toHaveCSS('display', 'none');
  await page.locator('#new span').evaluate((span) => {
    span.insertAdjacentHTML(
      'beforeend',
      '<button data-tag-name="blocked"></button>',
    );
  });
  await expect(page.locator('#new')).toHaveCSS('display', 'none');
  await expect(page.locator('#tag')).toHaveCSS('display', 'flex');
  await expect(page.locator('#safe')).toHaveCSS('display', 'grid');
});

test('後から付与される小説タグ・遅延するID・既存ラッパー内のリンクに対応する', async ({
  context,
}) => {
  await setStorage(context, {
    blockUsers: [{ userId: '42', userName: 'Test' }],
    blockTags: ['blocked'],
  });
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
    const link = document.querySelector('#late a');
    const span = document.querySelector('#novel span');
    if (!link || !span) throw new Error('Missing #late a or #novel span');
    link.setAttribute('data-gtm-value', '42');
    span.innerHTML =
      '<a class="gtm-novel-searchpage-result-tag" data-gtm-label="blocked"></a>';
  });
  await expect(page.locator('#novel')).toHaveCSS('display', 'none');
  await expect(page.locator('#late')).toHaveCSS('display', 'none');
  await page.locator('#link [aria-haspopup]').evaluate((el) => {
    el.innerHTML = '<a href="/users/42" data-gtm-value="42"></a>';
  });
  await expect(page.locator('#link')).toHaveCSS('display', 'none');
  await expect(page.locator('.pf-user-ng-button')).toHaveCount(2);
  await expect(page.locator('.pf-wrapper')).toHaveCount(2);
  await expect(page.locator('.pf-tag-ng-button')).toHaveCount(1);
});

test('作品リンクの前後どちらに届いたAPIタグも、SPA復帰時も適用する', async ({
  context,
}) => {
  await setStorage(context, { blockUsers: [], blockTags: ['blocked'] });
  const page = await openSyntheticPage(context);
  await page.route('**/ajax/search/artworks/**', (route) =>
    route.fulfill({
      json: {
        data: ['first', 'second'].map((id) => ({ id, tags: ['blocked'] })),
      },
    }),
  );
  await page.evaluate(async () => {
    const app = document.querySelector('#app');
    if (!app) throw new Error('Missing #app');
    app.innerHTML = `
      <li id="first"><a href="/artworks/first" data-gtm-value="first"></a></li>
      <li id="second"></li>`;
    await fetch('/ajax/search/artworks/test');
  });
  await expect(page.locator('#first')).toHaveCSS('display', 'none');
  await page.locator('#second').evaluate((el) => {
    el.innerHTML = '<a href="/artworks/second" data-gtm-value="second"></a>';
  });
  await expect(page.locator('#second')).toHaveCSS('display', 'none');
  await page.evaluate(async () => {
    const first = document.querySelector<HTMLElement>('#first');
    if (!first) throw new Error('Missing #first');
    first.style.display = '';
    await fetch('/ajax/search/artworks/test');
  });
  await expect(page.locator('#first')).toHaveCSS('display', 'none');
  await expect(page.locator('.pf-tag-container')).toHaveCount(2);
  await page.evaluate(() => {
    history.pushState(null, '', '/');
    const app = document.querySelector('#app');
    if (!app) throw new Error('Missing #app');
    app.innerHTML =
      '<li id="replacement"><a href="/artworks/first" data-gtm-value="first"></a></li>';
  });
  await expect(page.locator('.pf-tag-container')).toHaveCount(0);
  await page.evaluate(() => {
    history.pushState(null, '', '/tags/next');
    document.body.append(document.createElement('aside'));
  });
  await expect(page.locator('#replacement')).toHaveCSS('display', 'none');
  await expect(page.locator('.pf-tag-container')).toHaveCount(1);
});
