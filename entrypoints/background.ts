export default defineBackground(() => {
  const action = browser.action ?? browser.browserAction;
  action.onClicked.addListener(() => {
    browser.runtime.openOptionsPage().catch(console.error);
  });
});
