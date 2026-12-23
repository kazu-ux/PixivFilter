import { isBlockTags, isBlockUsers } from './validation';

const setConfig = (config: Config) =>
  chrome.storage.local.set({
    blockUsers: config.blockUsers,
    blockTags: config.blockTags,
  });

//ユーザーをストレージに保存する
const setBlockUser = async (userData: BlockUser) => {
  const savedUsers = await getBlockUsers();
  await chrome.storage.local.set({ blockUsers: savedUsers.concat(userData) });
};

// ストレージからNGユーザーを取得する
const getBlockUsers = async () => {
  const savedUsers = (await chrome.storage.local.get('blockUsers')).blockUsers;
  return isBlockUsers(savedUsers) ? savedUsers : [];
};

const addBlockTag = async (tag: string) => {
  const savedTags = await getBlockTags();
  await chrome.storage.local.set({ blockTags: savedTags.concat(tag) });
};

const getBlockTags = async () => {
  const savedTags = (await chrome.storage.local.get('blockTags')).blockTags;

  return isBlockTags(savedTags) ? savedTags : [];
};

export const ChromeStorage = {
  setConfig,
  getBlockUsers,
  setBlockUser,
  addBlockTag,
  getBlockTags,
};
