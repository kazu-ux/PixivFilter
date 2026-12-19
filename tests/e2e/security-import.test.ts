import { expect, getServiceWorker, test } from './fixtures/extension';
import type { BrowserContext, Page } from '@playwright/test';

const existingConfig = {
  blockUsers: [{ userName: 'Existing User', userId: '101' }],
  blockTags: ['existing-tag'],
};

const openOptions = async (page: Page, extensionId: string) => {
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await page.locator('.import-button').waitFor();
};

const configureStorage = async (context: BrowserContext, config: object) => {
  const worker = await getServiceWorker(context);
  await worker.evaluate((value) => chrome.storage.local.set(value), config);
  return worker;
};

const readConfig = (context: BrowserContext) =>
  getServiceWorker(context).then((worker) =>
    worker.evaluate(() => chrome.storage.local.get(['blockUsers', 'blockTags']))
  );

const invalidFiles = [
  { name: 'blockUsers object', text: JSON.stringify({ blockUsers: {}, blockTags: ['valid-tag'] }) },
  { name: 'null user entry', text: JSON.stringify({ blockUsers: [null], blockTags: ['valid-tag'] }) },
  { name: 'blockTags object', text: JSON.stringify({ blockUsers: [{ userName: 'Valid', userId: '1' }], blockTags: {} }) },
  { name: 'null tag entry', text: JSON.stringify({ blockUsers: [{ userName: 'Valid', userId: '1' }], blockTags: [null] }) },
  { name: 'non-string userName', text: JSON.stringify({ blockUsers: [{ userName: 1, userId: '2' }], blockTags: [] }) },
  { name: 'non-string userId', text: JSON.stringify({ blockUsers: [{ userName: 'Name', userId: null }], blockTags: [] }) },
  { name: 'missing blockUsers', text: JSON.stringify({ blockTags: ['valid-tag'] }) },
  { name: 'missing blockTags', text: JSON.stringify({ blockUsers: [{ userName: 'Valid', userId: '1' }] }) },
  { name: 'malformed JSON', text: '{"blockUsers":[' },
];

const waitForInvalidAlert = (page: Page) =>
  page.waitForEvent('dialog').then(async (dialog) => {
    expect(dialog.message()).toBe('error');
    await dialog.accept();
  });

test('file picker accepts valid current and legacy-shaped exports', async ({
  context,
  extensionId,
}) => {
  await configureStorage(context, existingConfig);
  const page = await context.newPage();
  await openOptions(page, extensionId);

  const navigations: string[] = [];
  page.on('framenavigated', (frame) => navigations.push(frame.url()));
  for (const config of [
    { blockUsers: [{ userName: 'Imported', userId: '202' }], blockTags: ['tag'] },
    {
      blockUsers: [{ userName: 'Legacy', userId: '303', extra: true }],
      blockTags: ['legacy-tag'],
      legacyMetadata: { version: 1 },
    },
  ]) {
    await page.evaluate((contents) => {
      Object.defineProperty(window, 'showOpenFilePicker', {
        configurable: true,
        value: async () => [
          {
            getFile: async () => new File([JSON.stringify(contents)], 'config.json'),
          },
        ],
      });
    }, config);
    await page.locator('.import-button').click();
    await expect(page.locator('.user-select option')).toHaveText(config.blockUsers.map(user => user.userName));
    await expect(page.locator('.tag-select option')).toHaveText(config.blockTags);
    expect(navigations).toEqual([]);
    await expect.poll(() => readConfig(context)).toEqual({
      blockUsers: config.blockUsers,
      blockTags: config.blockTags,
    });
  }
});

test('file picker rejects malformed config without replacing settings', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await configureStorage(context, existingConfig);
  await openOptions(page, extensionId);

  for (const file of invalidFiles) {
    await page.evaluate((contents) => {
      Object.defineProperty(window, 'showOpenFilePicker', {
        configurable: true,
        value: async () => [
            { getFile: async () => new File([contents], 'bad.json') },
        ],
      });
    }, file.text);
    const alert = waitForInvalidAlert(page);
    await page.locator('.import-button').click();
    await alert;
    await expect.poll(() => readConfig(context)).toEqual(existingConfig);
  }
});

test('canceling either picker preserves settings and enables retry', async ({ context, page, extensionId }) => {
  await configureStorage(context, existingConfig);
  await openOptions(page, extensionId);
  const button = page.locator('.import-button');
  const alerts: string[] = [];
  page.on('dialog', async dialog => {
    alerts.push(dialog.message());
    await dialog.dismiss();
  });
  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: () => Promise.reject(new DOMException('Canceled', 'AbortError')),
    });
  });
  await button.click();
  await expect(button).toBeEnabled();

  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
  });
  const chooser = page.waitForEvent('filechooser');
  await button.click();
  const picker = await chooser;
  await expect(button).toBeDisabled();
  await picker.element().dispatchEvent('cancel');
  await expect(button).toBeEnabled();
  expect(alerts).toEqual([]);
  expect(await readConfig(context)).toEqual(existingConfig);
});

test('fallback picker accepts valid and rejects malformed config', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  const worker = await configureStorage(context, existingConfig);
  await openOptions(page, extensionId);

  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => {
        throw new TypeError('Picker unavailable');
      },
    });
  });
  const validChooserPromise = page.waitForEvent('filechooser');
  await page.locator('.import-button').click();
  const validChooser = await validChooserPromise;
  await validChooser.setFiles({
    name: 'valid.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ blockUsers: [], blockTags: ['imported'] })),
  });
  await expect(page.locator('.tag-select option')).toHaveText('imported');
  await expect(page.locator('.user-select option')).toHaveCount(0);
  await expect.poll(() => readConfig(context)).toEqual({ blockUsers: [], blockTags: ['imported'] });

  for (const file of invalidFiles) {
    await worker.evaluate((value) => chrome.storage.local.set(value), existingConfig);
    await page.evaluate(() => {
      Object.defineProperty(window, 'showOpenFilePicker', {
        configurable: true,
        value: async () => {
          throw new TypeError('Picker unavailable');
        },
      });
    });
    const invalidChooserPromise = page.waitForEvent('filechooser');
    await page.locator('.import-button').click();
    const invalidChooser = await invalidChooserPromise;
    const alert = waitForInvalidAlert(page);
    await invalidChooser.setFiles({
      name: 'invalid.json',
      mimeType: 'application/json',
      buffer: Buffer.from(file.text),
    });
    await alert;
    await expect.poll(() => readConfig(context)).toEqual(existingConfig);
  }
});
