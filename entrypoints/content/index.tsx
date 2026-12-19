import { ChromeStorage } from '../utils/chrome_storage';
import { isBlockUsers, isBlockTags } from '../utils/validation';
import collectArrays from './utils/collect_arrays';
import filterData from './utils/filter_json';
import {
  FILTER_REQUEST, FILTER_RESPONSE, isRecord, isRequestId, isWorkTags,
  parseFilterJson, type WorkTags,
} from './utils/filter_bridge';

import './styles/style.css';
import {
  createTagBlockButton,
  createTagContainer,
  createTagToggleButton,
  createUserBlockButton,
} from './create_elements';

export default defineContentScript({
  matches: ['https://www.pixiv.net/*'],
  runAt: 'document_start',

  async main() {
    // --- In-memory block list cache ---
    let blockUsers: BlockUser[] = [];
    let blockTags: string[] = [];
    let blockUserIds = new Set<string>();
    const settingsReady = Promise.all([
      ChromeStorage.getBlockUsers(), ChromeStorage.getBlockTags(),
    ]).then(([users, tags]) => {
      blockUsers = users;
      blockTags = tags;
      blockUserIds = new Set(users.map((user) => user.userId));
    });

    // Remove values left by older versions; keep settings only in this world.
    sessionStorage.removeItem('pf-blockUsers');
    sessionStorage.removeItem('pf-blockTags');
    sessionStorage.removeItem('pf-work-tags');

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.blockTags) {
        blockTags = isBlockTags(changes.blockTags.newValue) ? changes.blockTags.newValue : [];
      }
      if (changes.blockUsers) {
        blockUsers = isBlockUsers(changes.blockUsers.newValue) ? changes.blockUsers.newValue : [];
        blockUserIds = new Set(blockUsers.map((u) => u.userId));
      }
      hideBlockedWorks();
    });

    // --- Helpers ---
    const getCardContainer = (element: HTMLElement): Element | null => {
      return element.closest('li') ?? element.closest('[class*="col-span"]');
    };

    const workTagsCache = new Map<string, string[]>();

    const targetUrls = ['/tags/', '/search'];
    const isTargetPage = () =>
      targetUrls.some((url) => location.href.includes(url));

    // --- Tag container ---
    const cacheWorkTags = (worksData: WorkTags[]) => {
      worksData.forEach((workData) => {
        if (workData.tags.length) {
          workTagsCache.set(workData.id, workData.tags);
        }
      });
      while (workTagsCache.size > 5000) {
        workTagsCache.delete(workTagsCache.keys().next().value!);
      }
    };

    const setTagContainer = (worksData: WorkTags[]) => {
      cacheWorkTags(worksData);

      worksData.forEach((workData) => {
        const artworkLink = document.querySelector<HTMLElement>(
          `a[data-gtm-value="${CSS.escape(workData.id)}"][href*="/artworks/"]`,
        );
        if (!artworkLink) return;

        const cardContainer = getCardContainer(artworkLink);
        if (!cardContainer) return;
        if (cardContainer.querySelector('.pf-tag-container')) return;

        cardContainer.append(createTagContainer(workData.tags));
      });
    };

    const handleMessage = async (event: MessageEvent<unknown>) => {
      if (event.source !== window || event.origin !== location.origin) return;
      const message = event.data;
      if (!isRecord(message) || message.type !== FILTER_REQUEST || !isRequestId(message.id)) return;
      // This is an untrusted page-data interface, not an authenticated channel.
      // It exposes neither storage operations nor a block-list read operation.
      try {
        const data = parseFilterJson(message.json);
        await settingsReady;
        const works = collectArrays(data).filter(isWorkTags);
        const filtered = filterData(data, blockUserIds, new Set(blockTags));
        window.postMessage({ type: FILTER_RESPONSE, id: message.id, json: JSON.stringify(filtered) }, location.origin);
        setTagContainer(works);
        hideBlockedWorks();
      } catch {
        window.postMessage({ type: FILTER_RESPONSE, id: message.id, json: null }, location.origin);
      }
    };
    window.addEventListener('message', (event) => {
      handleMessage(event).catch(console.error);
    });

    // Register the bridge before injecting the fetch hook.
    const script = document.createElement('script');
    script.type = 'module';
    script.src = chrome.runtime.getURL('filter.js');
    // document_start では head や body がまだない場合がある。
    (document.querySelector('head') ?? document.documentElement).append(script);

    // --- Hide blocked works (in-memory リストを使用) ---
    const hideBlockedWorks = () => {
      blockUsers.forEach(({ userId }) => {
        document
          .querySelectorAll<HTMLElement>(`[data-pf-user-id="${CSS.escape(userId)}"]`)
          .forEach((card) => {
            card.style.display = 'none';
          });
      });

      blockTags.forEach((tag) => {
        document
          .querySelectorAll<HTMLElement>(`[data-tag-name="${CSS.escape(tag)}"]`)
          .forEach((button) => {
            const card = getCardContainer(button);
            if (card instanceof HTMLElement) card.style.display = 'none';
          });
      });
    };

    // --- User element processing ---
    // data-gtm-value が React hydration 後に付与される場合があるため、
    // 設定できなかった場合は 1 秒後に 1 度だけ再試行する
    const trySetUserId = (element: HTMLElement): boolean => {
      const card =
        element.closest('li') ?? element.closest('[class*="col-span"]');
      if (!card || card.hasAttribute('data-pf-user-id')) return true;

      const userId = element
        .querySelector('[data-gtm-value][href*="/users/"]')
        ?.getAttribute('data-gtm-value');
      if (userId) {
        card.setAttribute('data-pf-user-id', userId);
        if (blockUserIds.has(userId)) {
          (card as HTMLElement).style.display = 'none';
        }
        return true;
      }
      return false;
    };

    const processUserElement = (element: HTMLElement) => {
      if (!trySetUserId(element)) {
        setTimeout(() => trySetUserId(element), 1000);
      }

      if (element.closest('.pf-wrapper')) return;

      const wrapper = document.createElement('div');
      wrapper.className = 'pf-wrapper';
      element.parentNode?.insertBefore(wrapper, element);
      wrapper.appendChild(element);

      wrapper.append(createUserBlockButton());

      const card =
        element.closest('li') ?? element.closest('[class*="col-span"]');
      const isNovel = !!card?.querySelector('a[href*="/novel/"]');
      if (!isNovel) {
        wrapper.append(createTagToggleButton());
      }
    };

    const processNovelTags = (root: ParentNode = document) => {
      root
        .querySelectorAll('.gtm-novel-searchpage-result-tag')
        .forEach((element) => {
          const tag = element.getAttribute('data-gtm-label');
          if (!tag) return;
          if (element.closest('span')?.querySelector('.pf-tag-ng-button'))
            return;
          element.closest('span')?.append(createTagBlockButton(tag));
        });
    };

    const applyTagContainerFromCache = (root: ParentNode = document) => {
      root
        .querySelectorAll<HTMLElement>('a[data-gtm-value][href*="/artworks/"]')
        .forEach((link) => {
          const workId = link.getAttribute('data-gtm-value');
          if (!workId) return;

          const cardContainer = getCardContainer(link);
          if (!cardContainer) return;
          if (cardContainer.querySelector('.pf-tag-container')) return;

          const tags = workTagsCache.get(workId);
          if (!tags?.length) return;

          cardContainer.append(createTagContainer(tags));
        });
    };

    // outerHTML.includes() の代わりに querySelector を使用
    const findUserElements = (root: Element): HTMLElement[] =>
      Array.from(
        root.querySelectorAll<HTMLElement>('[aria-haspopup]'),
      ).filter((el) => el.querySelector('[href*="/users/"]'));

    const processAll = () => {
      if (!isTargetPage()) return;
      const root = document.querySelector('body') ?? document.documentElement;
      const elements = findUserElements(root);
      elements.forEach(processUserElement);
      processNovelTags();
      applyTagContainerFromCache();
      hideBlockedWorks();
    };

    // 初回処理
    await settingsReady;
    processAll();

    // --- MutationObserver (setInterval の代替) ---
    const observer = new MutationObserver((mutations) => {
      if (!isTargetPage()) return;

      const newUserElements: HTMLElement[] = [];
      const addedElements: HTMLElement[] = [];

      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          const el = node as HTMLElement;
          addedElements.push(el);

          if (
            el.matches('[aria-haspopup]') &&
            el.querySelector('[href*="/users/"]')
          ) {
            newUserElements.push(el);
          }
          findUserElements(el).forEach((child) => newUserElements.push(child));
        }
      }

      if (addedElements.length === 0) return;

      newUserElements.forEach(processUserElement);

      addedElements.forEach((el) => {
        processNovelTags(el);
        applyTagContainerFromCache(el);
      });

      hideBlockedWorks();
    });

    observer.observe(document.querySelector('body') ?? document.documentElement, {
      childList: true,
      subtree: true,
    });

    console.log('content script');
  },
});
