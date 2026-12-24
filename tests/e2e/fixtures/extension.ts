import { test as base, chromium, type BrowserContext } from '@playwright/test';
import path from 'node:path';

const extensionPath = path.resolve(process.cwd(), '.output/chrome-mv3');

export const getServiceWorker = async (context: BrowserContext) =>
  context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker');

/**
 * Chrome拡張機能を読み込んだブラウザコンテキストを提供するフィクスチャ
 *
 * テスト実行前に `pnpm build` でビルドしておく必要があります。
 */
export const test = base.extend<{
  context: BrowserContext;
  extensionId: string;
}>({
  // テストごとに独立したブラウザコンテキストを作成
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires object destructuring for fixture dependencies.
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      headless: false,
      locale: 'ja-JP',
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        '--lang=ja',
      ],
    });
    await use(context);
    await context.close();
  },

  // 拡張機能のIDを取得（Service Worker URLから抽出）
  extensionId: async ({ context }, use) => {
    const background = await getServiceWorker(context);
    const extensionId = background.url().split('/')[2];
    if (!extensionId) {
      throw new Error(`Could not read extension ID from ${background.url()}`);
    }
    await use(extensionId);
  },
});

export const expect = test.expect;
