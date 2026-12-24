import { expect, test } from './fixtures/extension';

const config = {
  blockUsers: [{ userId: '123', userName: 'Example' }],
  blockTags: ['landscape'],
};

test.beforeEach(async ({ page, extensionId }) => {
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await page.evaluate((value) => chrome.storage.local.set(value), config);
  await expect(page.locator('.tag-select option')).toHaveText(config.blockTags);
});

const modes = [
  { mode: 'save', label: '保存' },
  { mode: 'cancel', label: 'キャンセル' },
  { mode: 'write-error', label: '書き込みエラー' },
];

for (const { mode, label } of modes) {
  test(`保存ダイアログ: ${label}`, async ({ page }) => {
    await page.evaluate((mode) => {
      const state = document.body.dataset;
      HTMLAnchorElement.prototype.click = () => {
        state.download = 'unexpected';
      };
      Object.defineProperty(window, 'showSaveFilePicker', {
        value: async ({ suggestedName }: SaveFilePickerOptions) => {
          state.filename = suggestedName;
          await new Promise<void>((resolve) => {
            window.addEventListener('finish-picker', () => resolve(), {
              once: true,
            });
          });
          if (mode === 'cancel')
            throw new DOMException('Canceled', 'AbortError');
          return {
            createWritable: () => ({
              write: (text: string) => {
                state.content = text;
                if (mode === 'write-error') throw new TypeError('Write failed');
              },
              close: () => {
                state.closed = 'yes';
              },
            }),
          };
        },
      });
    }, mode);
    const button = page.locator('.export-button');
    const label = await button.innerText();
    await button.click();
    const body = page.locator('body');
    await expect(body).toHaveAttribute('data-filename', 'block_list.json');
    await expect(button).toBeDisabled();
    await expect(button).toHaveText('loading...');
    await page.evaluate(() => window.dispatchEvent(new Event('finish-picker')));
    await expect(button).toBeEnabled();
    await expect(button).toHaveText(label);
    if (mode !== 'cancel') {
      await expect(body).toHaveAttribute(
        'data-content',
        JSON.stringify(config),
      );
    }
    if (mode === 'save')
      await expect(body).toHaveAttribute('data-closed', 'yes');
    else expect(await body.getAttribute('data-closed')).toBeNull();
    expect(await body.getAttribute('data-download')).toBeNull();
  });
}

test('ピッカー非対応: ダウンロードしたバックアップから両方のリストを復元する', async ({
  page,
}) => {
  await page.evaluate(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
  });
  const downloadEvent = page.waitForEvent('download');
  await page.locator('.export-button').click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe('block_list.json');
  const path = await download.path();
  await page.evaluate(() => chrome.storage.local.clear());
  await expect(page.locator('.tag-select option')).toHaveCount(0);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.import-button').click();
  await (await chooser).setFiles(path);
  await expect
    .poll(() =>
      page.evaluate(() =>
        chrome.storage.local.get(['blockUsers', 'blockTags']),
      ),
    )
    .toEqual(config);
});
