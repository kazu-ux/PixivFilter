import { isBlockTags, isBlockUsers } from './validation';

const setConfig = async (config: Config) => {
  await chrome.storage.local.set({
    blockUsers: config.blockUsers,
    blockTags: config.blockTags,
  });
  return;
};

//ユーザーをストレージに保存する
const setBlockUser = async (userData: BlockUser) => {
  const savedUsers = await ChromeStorage.getBlockUsers();

  const newUsers = savedUsers.concat(userData);

  await chrome.storage.local.set({ blockUsers: newUsers });
  return;
};

// ストレージからNGユーザーを取得する
const getBlockUsers = async () => {
  const savedUsers = (await chrome.storage.local.get('blockUsers')).blockUsers;
  if (!isBlockUsers(savedUsers)) {
    return [];
  }

  return savedUsers;
};

const addBlockTag = async (tag: string) => {
  const savedTags = await ChromeStorage.getBlockTags();

  const newTags = savedTags.concat(tag);

  await chrome.storage.local.set({ blockTags: newTags });
  return;
};

const getBlockTags = async () => {
  const savedTags = (await chrome.storage.local.get('blockTags')).blockTags;

  if (!isBlockTags(savedTags)) return [];
  return savedTags;
};

export const ChromeStorage = {
  setConfig,
  getBlockUsers,
  setBlockUser,
  addBlockTag,
  getBlockTags,
};
