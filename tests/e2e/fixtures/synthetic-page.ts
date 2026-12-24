import type { BrowserContext, Page } from '@playwright/test';
import { getServiceWorker } from './extension';

export const TEST_URL = 'https://www.pixiv.net/tags/synthetic-test';
export const USER_ID = 'user"[data-pf-user-id="injected';
export const SPECIAL_TAG =
  'quote"tag slash\\tag selector injection x"], [data-tag-name="safe';

export const setStorage = async (context: BrowserContext, value: object) => {
  const worker = await getServiceWorker(context);
  await worker.evaluate((config) => chrome.storage.local.set(config), value);
};

export const readStorage = async (context: BrowserContext) => {
  const worker = await getServiceWorker(context);
  return worker.evaluate(() =>
    chrome.storage.local.get(['blockUsers', 'blockTags']),
  );
};

export const removeStorage = async (
  context: BrowserContext,
  keys: string | string[],
) => {
  const worker = await getServiceWorker(context);
  await worker.evaluate(
    (storageKeys) => chrome.storage.local.remove(storageKeys),
    keys,
  );
};

export const openSyntheticPage = async (
  context: BrowserContext,
): Promise<Page> => {
  const page = await context.newPage();
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === 'chrome-extension:') {
      await route.continue();
      return;
    }
    if (
      url.origin === 'https://www.pixiv.net' &&
      url.pathname.startsWith('/tags/')
    ) {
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
  await page.waitForFunction(
    () => !window.fetch.toString().includes('[native code]'),
  );
  return page;
};
