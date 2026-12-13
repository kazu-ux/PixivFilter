import {
  FILTER_REQUEST, FILTER_RESPONSE, FILTER_TIMEOUT_MS,
  isRecord, isRequestId, MAX_JSON_LENGTH, parseFilterJson,
} from './entrypoints/content/utils/filter_bridge';

const targetUrls = [
  '/ajax/search/top/',
  '/ajax/search/artworks/',
  '/ajax/search/illustrations/',
  '/ajax/search/manga/',
  '/ajax/search/novels/',
  // '/ajax/follow_latest/illust',
  // '/ajax/follow_latest/novel',
  // '/ajax/discovery/novels',
  // '/ajax/discovery/artworks',
  // '/ajax/discovery/users',
  // '/ajax/user/',
  // '/ajax/top/illust',
  // '/ajax/top/manga',
  '/ajax/illust/',
];

// 元の fetch を保存
const originalFetch = window.fetch;

const pending = new Map<string, (json: string | null) => void>();
window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const message = event.data;
  if (!isRecord(message) || message.type !== FILTER_RESPONSE ||
    !isRequestId(message.id) ||
    !(message.json === null || (typeof message.json === 'string' &&
      message.json.length <= MAX_JSON_LENGTH))) return;
  pending.get(message.id)?.(message.json);
});

function requestFilter(json: string): Promise<string | null> {
  if (json.length > MAX_JSON_LENGTH || pending.size >= 64) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const finish = (result: string | null) => {
      clearTimeout(timer);
      pending.delete(id);
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), FILTER_TIMEOUT_MS);
    pending.set(id, finish);
    window.postMessage({ type: FILTER_REQUEST, id, json }, location.origin);
  });
}

// fetch を上書き
window.fetch = async function (...args) {
  // リクエストの詳細を表示
  const requestUrl = args[0];

  // 元の fetch を呼び出し
  const response = await originalFetch.apply(this, args);

  // 開いているページが検索結果ページかどうかを判定する
  // if (!location.href.includes('/tags/')) return response;

  // 対象の URL をチェック
  const url = new URL(requestUrl instanceof Request ? requestUrl.url : requestUrl.toString(), location.href);
  if (url.origin !== location.origin || !targetUrls.some((path) => url.pathname.startsWith(path)))
    return response;

  // レスポンスをクローンして内容を取得
  const clonedResponse = response.clone();

  try {
    // Fail open on timeout, malformed JSON or an unavailable content script.
    // Page messages are not authenticated, even when source === window.
    const json = await requestFilter(await clonedResponse.text());
    if (json === null) return response;
    parseFilterJson(json);
    return new Response(json, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  } catch (error) {
    console.error('Failed to parse JSON:', error);
    return response;
  }
};
