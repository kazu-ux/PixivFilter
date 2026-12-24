import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/extension';
import {
  readStorage,
  removeStorage,
  setStorage,
} from './fixtures/synthetic-page';

const createUserResponse = (title: unknown) => ({
  status: 200,
  contentType: 'text/html',
  body: `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { meta: { ogp: { title } } } },
  })}</script>`,
});

const readMessages = async (page: Page) =>
  page.evaluate(() => ({
    addButton: chrome.i18n.getMessage('addButton'),
    uniqueError: chrome.i18n.getMessage('uniqueError'),
  }));

const userAddButton = (page: Page, addButton: string) =>
  page
    .locator('.ng-config-container')
    .filter({ has: page.locator('.user-select') })
    .getByRole('button', { name: addButton, exact: true });

test.beforeEach(async ({ context }) => {
  await setStorage(context, { blockUsers: [], blockTags: [] });
});

test('別画面からの変更と削除を設定画面に反映する', async ({
  context,
  extensionId,
  page,
}) => {
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await expect(page.locator('.tag-select')).toBeVisible();
  await expect(page.locator('.tag-remove-button')).toHaveCSS('opacity', '0.5');
  await expect(page.locator('.user-remove-button')).toHaveCSS('opacity', '0.5');
  await setStorage(context, {
    blockTags: ['external'],
    blockUsers: [{ userId: '101', userName: 'External' }],
  });
  await expect(page.locator('.tag-select option')).toHaveText('external');
  await expect(page.locator('.user-select option')).toHaveText('External');
  await expect(page.locator('.tag-remove-button')).toHaveCSS('opacity', '0.5');
  await expect(page.locator('.user-remove-button')).toHaveCSS('opacity', '0.5');
  await removeStorage(context, ['blockTags', 'blockUsers']);
  await expect(page.locator('.tag-select option')).toHaveCount(0);
  await expect(page.locator('.user-select option')).toHaveCount(0);
  await expect(page.locator('.tag-remove-button')).toHaveCSS('opacity', '0.5');
  await expect(page.locator('.user-remove-button')).toHaveCSS('opacity', '0.5');
});

test('入力中の重複表示が別画面での登録・削除に追従する', async ({
  context,
  extensionId,
  page,
}) => {
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  const { addButton, uniqueError } = await readMessages(page);
  await page.locator('.tag-add-button').click();
  await expect(page.locator('input[name="keyword"]')).toBeFocused();
  await page.locator('input[name="keyword"]').fill('external');
  const tagError = page
    .locator('.modal_overlay')
    .getByText(uniqueError, { exact: true });
  await setStorage(context, { blockTags: ['external'] });
  await expect(tagError).toBeVisible();
  await removeStorage(context, 'blockTags');
  await expect(tagError).toBeHidden();
  await page.keyboard.press('Escape');

  await userAddButton(page, addButton).click();
  await expect(page.locator('input[name="q"]')).toBeFocused();
  await page.locator('input[name="q"]').fill('12345');
  const submit = page.locator('.modal_overlay button[type="submit"]');
  await setStorage(context, {
    blockUsers: [{ userName: 'External', userId: '12345' }],
  });
  await expect(submit).toBeDisabled();
  await removeStorage(context, 'blockUsers');
  await expect(submit).toBeEnabled();
});

test('タグを追加し、重複登録を拒否する', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  const { uniqueError } = await readMessages(page);

  const tagSelect = page.locator('select.tag-select');
  await expect(tagSelect).toBeAttached();
  await page.locator('.tag-add-button').click();
  await page.locator('input[name="keyword"]').fill('landscape');
  await page.locator('.modal_overlay form button[type="submit"]').click();

  await expect(tagSelect.locator('option')).toHaveCount(1);
  await expect(tagSelect.locator('option')).toHaveText('landscape');
  await expect(page.locator('.tags-count')).toHaveText('(1)');

  await expect
    .poll(async () => (await readStorage(context)).blockTags)
    .toEqual(['landscape']);

  await page.locator('.tag-add-button').click();
  const tagError = page
    .locator('.modal_overlay')
    .getByText(uniqueError, { exact: true });
  await expect(tagError).toBeHidden();
  await page.locator('input[name="keyword"]').fill('landscape');
  await expect(tagError).toBeVisible();
  await page.locator('.modal_overlay form button[type="submit"]').click();
  await expect(tagError).toBeVisible();
  await expect(tagSelect.locator('option')).toHaveCount(1);
  await expect(page.locator('.tags-count')).toHaveText('(1)');
});

test('選択したタグだけを削除する', async ({ context, extensionId }) => {
  await setStorage(context, {
    blockUsers: [],
    blockTags: ['landscape', 'portrait', 'illustration'],
  });

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  const tagSelect = page.locator('select.tag-select');
  const tagRemoveButton = page.locator('.tag-remove-button');
  await expect(tagSelect.locator('option')).toHaveCount(3);
  await expect(tagRemoveButton).toHaveCSS('opacity', '0.5');
  await expect(page.locator('.user-remove-button')).toHaveCSS('opacity', '0.5');
  await tagSelect.selectOption(['landscape', 'illustration']);
  await expect(tagRemoveButton).toHaveCSS('opacity', '1');
  await expect(page.locator('.user-remove-button')).toHaveCSS('opacity', '0.5');
  await tagSelect.selectOption([]);
  await expect(tagRemoveButton).toHaveCSS('opacity', '0.5');
  await tagSelect.selectOption(['landscape', 'illustration']);
  await expect(tagRemoveButton).toHaveCSS('opacity', '1');
  await tagRemoveButton.click();

  await expect(tagSelect.locator('option')).toHaveCount(1);
  await expect(tagSelect.locator('option')).toHaveText('portrait');
  await expect(tagRemoveButton).toHaveCSS('opacity', '0.5');
  await expect(page.locator('.tags-count')).toHaveText('(1)');
  await expect
    .poll(async () => (await readStorage(context)).blockTags)
    .toEqual(['portrait']);
});

test('ユーザーを追加し、重複IDの送信を拒否する', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.route('https://www.pixiv.net/users/12345', (route) =>
    route.fulfill(createUserResponse('Test Artist')),
  );
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  const { addButton } = await readMessages(page);

  const userSelect = page.locator('select.user-select');
  await expect(userSelect).toBeAttached();
  await userAddButton(page, addButton).click();
  await page
    .locator('.modal_overlay input[name="q"]')
    .fill('https://www.pixiv.net/users/12345');
  await page.locator('.modal_overlay form button[type="submit"]').click();

  await expect(userSelect.locator('option')).toHaveCount(1, { timeout: 10000 });
  await expect(userSelect.locator('option')).toHaveText('Test Artist');
  await expect(page.locator('.users-count')).toHaveText('(1)');

  await expect
    .poll(async () => (await readStorage(context)).blockUsers)
    .toEqual([{ userName: 'Test Artist', userId: '12345' }]);

  await userAddButton(page, addButton).click();
  const userInput = page.locator('.modal_overlay input[name="q"]');
  await userInput.fill('12345');
  await expect(
    page.locator('.modal_overlay form button[type="submit"]'),
  ).toBeDisabled();
  await expect(page.locator('.user-hidden')).toBeVisible();
  await expect(userSelect.locator('option')).toHaveCount(1);
});

test('送信時にも重複ユーザーIDを登録しない', async ({
  context,
  extensionId,
}) => {
  await setStorage(context, {
    blockUsers: [{ userName: 'Existing Artist', userId: '12345' }],
    blockTags: [],
  });

  const page = await context.newPage();
  await page.route('https://www.pixiv.net/users/12345', (route) =>
    route.fulfill(createUserResponse('Duplicate Artist')),
  );
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  const { addButton, uniqueError } = await readMessages(page);

  const userSelect = page.locator('select.user-select');
  await expect(userSelect.locator('option')).toHaveCount(1);
  await userAddButton(page, addButton).click();
  const submit = page.locator('.modal_overlay form button[type="submit"]');
  const duplicateWarning = page
    .locator('.modal_overlay')
    .getByText(uniqueError, { exact: true });
  await page.locator('.modal_overlay input[name="q"]').fill('12345');
  await expect(duplicateWarning).toBeVisible();
  await expect(submit).toBeDisabled();
  await page
    .locator('.modal_overlay form')
    .evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
    });

  await expect(submit).toBeDisabled();
  await expect(submit).toHaveText(addButton);
  await expect(duplicateWarning).toBeVisible();
  await expect(userSelect.locator('option')).toHaveCount(1);
  await expect
    .poll(async () => (await readStorage(context)).blockUsers)
    .toEqual([{ userName: 'Existing Artist', userId: '12345' }]);
});

for (const [reason, response] of [
  ['通信失敗', null],
  ['ユーザー名の欠落', createUserResponse(undefined)],
  ['ユーザー名の型不正', createUserResponse(123)],
] as const) {
  test(`${reason}でも設定を変更せずユーザー取得を再試行できる`, async ({
    context,
    extensionId,
  }) => {
    const page = await context.newPage();
    let requestCount = 0;
    await page.route('https://www.pixiv.net/users/12345', (route) => {
      requestCount += 1;
      if (requestCount === 1)
        return response ? route.fulfill(response) : route.abort();
      return route.fulfill(createUserResponse('Recovered Artist'));
    });
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    const { addButton } = await readMessages(page);

    await userAddButton(page, addButton).click();
    await page.locator('.modal_overlay input[name="q"]').fill('12345');
    const submit = page.locator('.modal_overlay form button[type="submit"]');
    const dialogPromise = page.waitForEvent('dialog');
    await submit.click();
    const dialog = await dialogPromise;
    expect(dialog.message()).toBe(
      // biome-ignore lint/security/noSecrets: 日英併記のエラー文の期待値
      'ユーザー名が取得できませんでした。\nThe username could not be retrieved.',
    );
    await dialog.accept();

    expect(requestCount).toBe(1);
    await expect(submit).toBeEnabled();
    await expect(page.locator('.modal_overlay')).toBeVisible();
    await expect(page.locator('select.user-select option')).toHaveCount(0);
    await expect
      .poll(() => readStorage(context))
      .toEqual({ blockUsers: [], blockTags: [] });

    await submit.click();
    await expect(page.locator('select.user-select option')).toHaveCount(1, {
      timeout: 10000,
    });
    await expect(page.locator('select.user-select option')).toHaveText(
      'Recovered Artist',
    );
    expect(requestCount).toBe(2);
    await expect
      .poll(() => readStorage(context))
      .toEqual({
        blockUsers: [{ userName: 'Recovered Artist', userId: '12345' }],
        blockTags: [],
      });
  });
}

test('選択したユーザーだけを削除する', async ({ context, extensionId }) => {
  await setStorage(context, {
    blockUsers: [
      { userName: 'Artist One', userId: '101' },
      { userName: 'Artist Two', userId: '202' },
      { userName: 'Artist Three', userId: '303' },
    ],
    blockTags: [],
  });

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  const userSelect = page.locator('select.user-select');
  const userRemoveButton = page.locator('.user-remove-button');
  await expect(userSelect.locator('option')).toHaveCount(3);
  await expect(userRemoveButton).toHaveCSS('opacity', '0.5');
  await expect(page.locator('.tag-remove-button')).toHaveCSS('opacity', '0.5');
  await userSelect.selectOption(['101', '303']);
  await expect(userRemoveButton).toHaveCSS('opacity', '1');
  await expect(page.locator('.tag-remove-button')).toHaveCSS('opacity', '0.5');
  await userSelect.selectOption([]);
  await expect(userRemoveButton).toHaveCSS('opacity', '0.5');
  await userSelect.selectOption(['101', '303']);
  await expect(userRemoveButton).toHaveCSS('opacity', '1');
  await userRemoveButton.click();

  await expect(userSelect.locator('option')).toHaveCount(1);
  await expect(userSelect.locator('option')).toHaveText('Artist Two');
  await expect(userRemoveButton).toHaveCSS('opacity', '0.5');
  await expect(page.locator('.users-count')).toHaveText('(1)');
  await expect
    .poll(async () => (await readStorage(context)).blockUsers)
    .toEqual([{ userName: 'Artist Two', userId: '202' }]);
});
