export default defineBackground(() => {
  // Firefox MV2 では型定義にある action が実行時には存在しない。
  const api: Partial<typeof browser> = browser;
  const action = api.action ?? browser.browserAction;
  action.onClicked.addListener(() => {
    browser.runtime.openOptionsPage().catch(console.error);
  });
});
