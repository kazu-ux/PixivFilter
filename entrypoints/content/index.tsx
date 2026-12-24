import { ChromeStorage } from '../utils/chrome_storage';
import { isBlockUsers, isBlockTags } from '../utils/validation';
import collectArrays from './utils/collect_arrays';
import filterData from './utils/filter_json';
import { forEachMatch, getCardContainer, HideWorks } from './utils/hide_works';
import {
  FILTER_REQUEST,
  FILTER_RESPONSE,
  isRecord,
  isRequestId,
  isWorkTags,
  parseFilterJson,
  type WorkTags,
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
    let blockTags = new Set<string>();
    let blockUserIds = new Set<string>();
    const settingsReady = Promise.all([
      ChromeStorage.getBlockUsers(),
      ChromeStorage.getBlockTags(),
    ]).then(([users, tags]) => {
      blockTags = new Set(tags);
      blockUserIds = new Set(users.map((user) => user.userId));
    });

    // Remove values left by older versions; keep settings only in this world.
    sessionStorage.removeItem('pf-blockUsers');
    sessionStorage.removeItem('pf-blockTags');
    sessionStorage.removeItem('pf-work-tags');

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || (!changes.blockTags && !changes.blockUsers))
        return;
      if (changes.blockTags) {
        const tags = changes.blockTags.newValue;
        blockTags = new Set(isBlockTags(tags) ? tags : []);
      }
      if (changes.blockUsers) {
        const users = changes.blockUsers.newValue;
        blockUserIds = new Set(
          isBlockUsers(users) ? users.map((user) => user.userId) : [],
        );
      }
      hideBlockedWorks();
    });

    // --- Helpers ---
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
        const oldest = workTagsCache.keys().next();
        if (oldest.done) break;
        workTagsCache.delete(oldest.value);
      }
    };

    const appendTagContainer = (link: Element, tags: string[]) => {
      const card = getCardContainer(link);
      if (!card) return;
      if (!card.querySelector('.pf-tag-container'))
        card.append(createTagContainer(tags));
      if (tags.some((tag) => blockTags.has(tag))) card.style.display = 'none';
    };

    const setTagContainer = (worksData: WorkTags[]) => {
      cacheWorkTags(worksData);

      worksData.forEach((workData) => {
        const artworkLink = document.querySelector<HTMLElement>(
          `a[data-gtm-value="${CSS.escape(workData.id)}"][href*="/artworks/"]`,
        );
        if (artworkLink) appendTagContainer(artworkLink, workData.tags);
      });
    };

    const handleMessage = async (event: MessageEvent<unknown>) => {
      if (event.source !== window || event.origin !== location.origin) return;
      const message = event.data;
      if (
        !isRecord(message) ||
        message.type !== FILTER_REQUEST ||
        !isRequestId(message.id)
      )
        return;
      // This is an untrusted page-data interface, not an authenticated channel.
      // It exposes neither storage operations nor a block-list read operation.
      try {
        const data = parseFilterJson(message.json);
        await settingsReady;
        const works = collectArrays(data).filter(isWorkTags);
        const filtered = filterData(data, blockUserIds, blockTags);
        window.postMessage(
          {
            type: FILTER_RESPONSE,
            id: message.id,
            json: JSON.stringify(filtered),
          },
          location.origin,
        );
        setTagContainer(works);
      } catch {
        window.postMessage(
          { type: FILTER_RESPONSE, id: message.id, json: null },
          location.origin,
        );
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
    const hideBlockedWorks = (root: Document | Element = document) => {
      HideWorks.inRoot(root, blockUserIds, blockTags);
    };

    // --- User element processing ---
    // data-gtm-value が React hydration 後に付与される場合があるため、
    // 設定できなかった場合は 1 秒後に 1 度だけ再試行する
    const trySetUserId = (element: Element): boolean => {
      const card = getCardContainer(element);
      if (!card || card.hasAttribute('data-pf-user-id')) return true;

      const userId = element
        .querySelector('[data-gtm-value][href*="/users/"]')
        ?.getAttribute('data-gtm-value');
      if (userId) {
        card.setAttribute('data-pf-user-id', userId);
        if (blockUserIds.has(userId)) {
          card.style.display = 'none';
        }
        return true;
      }
      return false;
    };

    const pendingRetries = new WeakSet<Element>();
    const processUserElement = (element: Element) => {
      if (!element.querySelector('[href*="/users/"]')) return;
      if (!trySetUserId(element) && !pendingRetries.has(element)) {
        pendingRetries.add(element);
        setTimeout(() => {
          pendingRetries.delete(element);
          trySetUserId(element);
        }, 1000);
      }

      if (element.closest('.pf-wrapper')) return;

      const wrapper = document.createElement('div');
      wrapper.className = 'pf-wrapper';
      element.parentNode?.insertBefore(wrapper, element);
      wrapper.appendChild(element);

      wrapper.append(createUserBlockButton());

      const card = getCardContainer(element);
      const isNovel = !!card?.querySelector('a[href*="/novel/"]');
      if (!isNovel) {
        wrapper.append(createTagToggleButton());
      }
    };

    const processRoot = (root: Document | Element) => {
      forEachMatch(root, '[aria-haspopup]', processUserElement);
      // ユーザーリンクだけが既存の要素に追加される場合もある。
      if (root instanceof Element) {
        const parent = root.parentElement?.closest(
          '[aria-haspopup], .pf-wrapper',
        );
        if (
          parent &&
          (root.matches('[href*="/users/"]') ||
            root.querySelector('[href*="/users/"]'))
        ) {
          processUserElement(parent);
        }
      }
      forEachMatch(root, '.gtm-novel-searchpage-result-tag', (element) => {
        const tag = element.getAttribute('data-gtm-label');
        const span = element.closest('span');
        if (!tag || !span) return;
        if (!span.querySelector('.pf-tag-ng-button'))
          span.append(createTagBlockButton(tag));
        if (blockTags.has(tag)) {
          const card = getCardContainer(span);
          if (card) card.style.display = 'none';
        }
      });
      forEachMatch(root, 'a[data-gtm-value][href*="/artworks/"]', (link) => {
        const workId = link.getAttribute('data-gtm-value');
        const tags = workId && workTagsCache.get(workId);
        if (tags) appendTagContainer(link, tags);
      });
      hideBlockedWorks(root);
    };

    // 初回処理
    await settingsReady;
    let onTargetPage = isTargetPage();
    if (onTargetPage) processRoot(document);

    // --- MutationObserver (setInterval の代替) ---
    const observer = new MutationObserver((mutations) => {
      if (!isTargetPage()) {
        onTargetPage = false;
        return;
      }

      const added = new Set<Element>();
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof Element && node.isConnected) added.add(node);
        }
      }
      if (!added.size) return;
      if (!onTargetPage) {
        onTargetPage = true;
        processRoot(document);
        return;
      }
      for (const root of added) {
        let parent = root.parentElement;
        while (parent && !added.has(parent)) parent = parent.parentElement;
        if (!parent) processRoot(root);
      }
    });

    observer.observe(
      document.querySelector('body') ?? document.documentElement,
      {
        childList: true,
        subtree: true,
      },
    );
  },
});
