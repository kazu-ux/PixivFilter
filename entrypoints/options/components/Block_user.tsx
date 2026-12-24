import type React from 'react';
import { useState, useRef } from 'react';
import { useChromeStorage } from '../hooks/use_chrome_storage';
import { isBlockUsers } from '../../utils/validation';
import { ChromeStorage } from '../../utils/chrome_storage';
import Modal from './myModal';
import {
  addButtonStr,
  addUserDescriptionStr,
  blockUsersStr,
  removeButtonStr,
  uniqueErrorStr,
} from '../locales/locales';

function getUserName(data: unknown): string | undefined {
  for (const key of ['props', 'pageProps', 'meta', 'ogp', 'title']) {
    if (typeof data !== 'object' || data === null || !Object.hasOwn(data, key))
      return;
    data = Reflect.get(data, key);
  }
  return typeof data === 'string' ? data : undefined;
}

export const BlockUser = () => {
  const selectRef = useRef<HTMLSelectElement>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const [inputValue, setInputValue] = useState('');
  const openModal = () => setIsModalOpen(true);
  const closeModal = () => {
    setIsModalOpen(false);
    setInputValue('');
  };

  const { value: blockUsers, setValue: setBlockUsers } = useChromeStorage(
    'blockUsers',
    isBlockUsers,
  );
  const userId = inputValue.replace(/[^0-9]/g, '');
  const isDuplicate = blockUsers.some((user) => user.userId === userId);

  const onRemoveClick = () => {
    const select = selectRef.current;
    if (!select || select.selectedOptions.length === 0) return;
    const selected = new Set(
      Array.from(select.selectedOptions, (option) => option.value),
    );
    setBlockUsers(
      blockUsers.filter((user) => !selected.has(user.userId)),
    ).catch(console.error);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isLoading || isDuplicate) return;
    if (!userId) {
      alert('不正な値です。\nInvalid value.');
      return;
    }

    setIsLoading(true);

    // Pixivサーバーに負荷をかけないため3秒待機
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 3000);
    });

    const url = `https://www.pixiv.net/users/${userId}`;
    try {
      const request = await fetch(url, {
        method: 'GET',
        referrer: 'https://www.pixiv.net/',
      });

      if (!request.ok) {
        throw new Error('Pixiv user request failed');
      }

      const response = await request.text();
      const parser = new DOMParser();
      const document = parser.parseFromString(response, 'text/html');
      const html = document.querySelector('#__NEXT_DATA__');
      const json: unknown = JSON.parse(html?.textContent || '');
      const userName = getUserName(json);

      if (!userName) throw new Error('Pixiv user name was missing');

      // ユーザー名の取得中に他の画面から追加された設定も保持する。
      const current = await ChromeStorage.getBlockUsers();
      if (current.some((user) => user.userId === userId)) return;
      await setBlockUsers([...current, { userName, userId }]);
      closeModal();
    } catch {
      alert(
        // biome-ignore lint/security/noSecrets: ユーザーに表示する日英併記のエラー文
        'ユーザー名が取得できませんでした。\nThe username could not be retrieved.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="ng-config-container">
      <div className="title-container">
        <div className="ng-user-title">{blockUsersStr}</div>
        <div className="users-count">({blockUsers.length})</div>
      </div>

      <div className="select-container">
        <select
          ref={selectRef}
          className="user-select"
          multiple
          name="userNames"
        >
          {blockUsers.map((user) => {
            return (
              <option value={user.userId} key={user.userId}>
                {user.userName}
              </option>
            );
          })}
        </select>
        <div className="button-container">
          <Modal isOpen={isModalOpen} onClose={closeModal}>
            <form
              action=""
              method="get"
              target="_blank"
              rel="noopener noreferrer"
              onSubmit={(e) => {
                onSubmit(e).catch(console.error);
              }}
            >
              <div>{addUserDescriptionStr}</div>
              <input
                type="text"
                name="q"
                autoComplete="off"
                // biome-ignore lint/a11y/noAutofocus: Focus the input when the user opens the modal.
                autoFocus
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
              />
              <button type="submit" disabled={isLoading || isDuplicate}>
                {isLoading ? <span className="loader"></span> : addButtonStr}
              </button>
              {isDuplicate && (
                <div className="user-hidden">{uniqueErrorStr}</div>
              )}
            </form>
          </Modal>
          <button type="button" onClick={openModal}>
            {addButtonStr}
          </button>
          <button
            type="button"
            className="user-remove-button"
            name="remove"
            onClick={onRemoveClick}
          >
            {removeButtonStr}
          </button>
        </div>
      </div>
    </div>
  );
};
