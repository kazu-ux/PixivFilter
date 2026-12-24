import { expect, getServiceWorker, test } from './fixtures/extension';

const TEST_URL = 'https://www.pixiv.net/tags/風景';

test.describe('Pixiv検索ページ', { tag: '@live' }, () => {
  test.describe.configure({ retries: 0, timeout: 60000 });

  test.beforeEach(async ({ context, page }) => {
    const worker = await getServiceWorker(context);
    await worker.evaluate(() =>
      chrome.storage.local.set({ blockUsers: [], blockTags: [] }),
    );

    await page.route('**/*', (route) => {
      const type = route.request().resourceType();
      return ['image', 'media', 'font'].includes(type)
        ? route.abort()
        : route.continue();
    });
    await page.goto(TEST_URL, { waitUntil: 'domcontentloaded' });
  });

  test('UIの注入とタグ操作', async ({ page }) => {
    const card = page
      .locator('li')
      .filter({ has: page.locator('.pf-tag-toggle-button') })
      .filter({
        has: page.locator('.pf-tag-container .pf-tag-ng-button[data-tag-name]'),
      })
      .first();
    const toggle = card.locator('.pf-tag-toggle-button');
    const tags = card.locator('.pf-tag-container');

    await test.step('検索結果にブロックUIが追加される', async () => {
      await expect(page.locator('.pf-user-ng-button').first()).toBeVisible({
        timeout: 10000,
      });
      await expect(toggle).toBeVisible({ timeout: 20000 });
      await expect(tags).toHaveCSS('display', 'none');
      await expect(toggle).toHaveText('▼');
    });

    await test.step('タグを表示する', async () => {
      await toggle.click();
      await expect(tags).toBeVisible();
      await expect(toggle).toHaveText('▲');
    });

    await test.step('再クリックでタグを閉じる', async () => {
      await toggle.click();
      await expect(tags).toHaveCSS('display', 'none');
      await expect(toggle).toHaveText('▼');
    });

    await test.step('タグをブロックすると対象作品が非表示になる', async () => {
      await toggle.click();
      const button = tags.locator('.pf-tag-ng-button[data-tag-name]').first();
      await expect(button).toHaveAttribute('data-tag-name', /.+/);
      await button.click();
      await expect(card).toHaveCSS('display', 'none');
    });
  });

  test('ユーザーブロックと遷移後の反映', async ({ page }) => {
    const userId =
      await test.step('ブロックしたユーザーの作品が非表示になる', async () => {
        const card = page.locator('[data-pf-user-id]').first();
        await expect(card).toBeVisible({ timeout: 10000 });
        const id = await card.getAttribute('data-pf-user-id');
        if (!id) throw new Error('data-pf-user-id が取得できませんでした');
        await card.locator('.pf-user-ng-button').click();
        await expect(card).toHaveCSS('display', 'none');
        return id;
      });

    const blocked = page.locator(`[data-pf-user-id="${userId}"]`);
    await test.step('再読み込み後もブロックした作品が除外される', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-pf-user-id]').first()).toBeVisible({
        timeout: 15000,
      });
      await expect(blocked).toHaveCount(0);
    });

    await test.step('イラストへのSPA遷移後もブロックが有効', async () => {
      await page.locator('a[href$="/illustrations"]').first().click();
      await expect(page).toHaveURL(/\/illustrations/, { timeout: 10000 });
      await expect(page.locator('.pf-user-ng-button').first()).toBeVisible({
        timeout: 15000,
      });
      await expect(page.locator('.pf-tag-container').first()).toBeAttached({
        timeout: 20000,
      });
      await expect(blocked).toHaveCount(0);
    });
  });
});
