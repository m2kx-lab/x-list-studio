import type { AddMemberResult, GraphQLOpInfo, XList } from './types';
import { loadManualLists, rebuildAllListedUsers, state } from './state';
import {
  buildApiHeaders,
  getCookie,
  sleep,
  STORAGE_KEY_AUTH_CACHE,
  STORAGE_KEY_GQL_CACHE
} from './utils';

interface GMXhrOptions {
  method: string;
  url: string;
  onload?: (res: { status: number; responseText?: string }) => void;
  onerror?: () => void;
  ontimeout?: () => void;
}

declare const GM: { xmlHttpRequest?: (opts: GMXhrOptions) => void } | undefined;
declare const GM_xmlhttpRequest: ((opts: GMXhrOptions) => void) | undefined;

const graphqlOpCache = new Map<string, GraphQLOpInfo>();
let cachedBearerToken: string | null = null;
let cachedInitialFeatureConfig: {
  userCfg: Record<string, { value?: boolean }>;
  defCfg: Record<string, { value?: boolean }>;
} | null = null;

function loadCachedBearerToken(): string | null {
  try {
    const entry = JSON.parse(localStorage.getItem(STORAGE_KEY_AUTH_CACHE) || 'null');
    if (
      entry &&
      typeof entry.token === 'string' &&
      entry.token.length > 40 &&
      Date.now() - (entry.savedAt || 0) < 24 * 60 * 60 * 1000
    ) {
      return entry.token;
    }
  } catch (_) {}
  return null;
}

function saveCachedBearerToken(token: string): void {
  try {
    localStorage.setItem(
      STORAGE_KEY_AUTH_CACHE,
      JSON.stringify({ token, savedAt: Date.now() })
    );
  } catch (_) {}
}

function clearCachedBearerToken(): void {
  cachedBearerToken = null;
  try {
    localStorage.removeItem(STORAGE_KEY_AUTH_CACHE);
  } catch (_) {}
}

function loadCachedGqlOp(opName: string): GraphQLOpInfo | null {
  try {
    const store = JSON.parse(localStorage.getItem(STORAGE_KEY_GQL_CACHE) || '{}');
    const entry = store[opName];
    if (entry && entry.queryId && Date.now() - (entry.savedAt || 0) < 24 * 60 * 60 * 1000) {
      return entry as GraphQLOpInfo;
    }
  } catch (_) {}
  return null;
}

function saveCachedGqlOp(opName: string, info: GraphQLOpInfo): void {
  try {
    const store = JSON.parse(localStorage.getItem(STORAGE_KEY_GQL_CACHE) || '{}');
    store[opName] = { ...info, savedAt: Date.now() };
    localStorage.setItem(STORAGE_KEY_GQL_CACHE, JSON.stringify(store));
  } catch (_) {}
}

function clearCachedGqlOp(opName: string): void {
  graphqlOpCache.delete(opName);
  try {
    const store = JSON.parse(localStorage.getItem(STORAGE_KEY_GQL_CACHE) || '{}');
    delete store[opName];
    localStorage.setItem(STORAGE_KEY_GQL_CACHE, JSON.stringify(store));
  } catch (_) {}
}

function fetchTextBypassCors(url: string): Promise<string> {
  const gmXhr =
    (typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function'
      ? GM.xmlHttpRequest.bind(GM)
      : null) || (typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null);

  if (gmXhr) {
    return new Promise((resolve, reject) => {
      try {
        gmXhr({
          method: 'GET',
          url,
          onload: (res) => {
            if (res && res.status >= 200 && res.status < 300) {
              resolve(res.responseText || '');
            } else {
              reject(new Error(`HTTP ${res ? res.status : 0}`));
            }
          },
          onerror: () => reject(new Error('GM_xhr error')),
          ontimeout: () => reject(new Error('GM_xhr timeout'))
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  return fetch(url).then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  });
}

function collectLoadedJsUrls(): string[] {
  const urlSet = new Set<string>();
  document.querySelectorAll('script[src]').forEach((s) => {
    const src = (s as HTMLScriptElement).src;
    if (src) urlSet.add(src);
  });
  if (window.performance && typeof performance.getEntriesByType === 'function') {
    performance.getEntriesByType('resource').forEach((entry) => {
      if (entry && entry.name && /\.js(\?|$)/.test(entry.name)) {
        urlSet.add(entry.name);
      }
    });
  }
  return Array.from(urlSet).filter((u) => /twimg\.com/i.test(u));
}

function extractBearerFromSource(src: string): string | null {
  // X Webクライアントのバンドルに含まれる標準OAuth2 Bearerトークン形式を動的抽出
  const directBearer = src.match(/Bearer\s+(A{10,}[A-Za-z0-9%+/=_-]{40,})/);
  if (directBearer) return `Bearer ${directBearer[1]}`;

  const quotedToken = src.match(/["'](A{15,}[A-Za-z0-9%+/=_-]{50,})["']/);
  if (quotedToken) return `Bearer ${quotedToken[1]}`;

  return null;
}

export async function resolveBearerToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh) {
    if (cachedBearerToken) return cachedBearerToken;
    const cached = loadCachedBearerToken();
    if (cached) {
      cachedBearerToken = cached;
      return cached;
    }
  }

  // 1. Main World の webpack チャンクから検索
  const win = window as unknown as Record<string, unknown>;
  const chunks = win.webpackChunk_twitter_responsive_web;
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) {
      const modules = chunk && (chunk as unknown[])[1];
      if (!modules || typeof modules !== 'object') continue;
      for (const modFn of Object.values(modules as Record<string, unknown>)) {
        if (typeof modFn !== 'function') continue;
        try {
          const src = Function.prototype.toString.call(modFn);
          if (!src.includes('AAAAAAAAAA')) continue;
          const token = extractBearerFromSource(src);
          if (token) {
            cachedBearerToken = token;
            saveCachedBearerToken(token);
            return token;
          }
        } catch (_) {}
      }
    }
  }

  // 2. ページに読み込まれている main / vendor JS バンドルから抽出
  const jsUrls = collectLoadedJsUrls();
  jsUrls.sort((a, b) => {
    const score = (u: string) => (/\/main\./i.test(u) ? 0 : /\/vendor\./i.test(u) ? 1 : 2);
    return score(a) - score(b);
  });

  for (const url of jsUrls) {
    try {
      const text = await fetchTextBypassCors(url);
      const token = extractBearerFromSource(text);
      if (token) {
        cachedBearerToken = token;
        saveCachedBearerToken(token);
        return token;
      }
    } catch (_) {}
  }

  throw new Error(
    'ページからセッション用認証ヘッダーを取得できませんでした。ページを再読み込みしてお試しください。'
  );
}

function parseOpFromSource(src: string, opName: string): GraphQLOpInfo | null {
  const escaped = opName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`queryId\\s*:\\s*["']([^"']+)["']\\s*,\\s*operationName\\s*:\\s*["']${escaped}["']`),
    new RegExp(`operationName\\s*:\\s*["']${escaped}["']\\s*,\\s*queryId\\s*:\\s*["']([^"']+)["']`)
  ];
  let m: RegExpMatchArray | null = null;
  for (const re of patterns) {
    m = src.match(re);
    if (m) break;
  }
  if (!m || m.index === undefined) return null;

  const queryId = m[1];
  const start = Math.max(0, m.index - 300);
  const slice = src.slice(start, m.index + 3500);
  const fsMatch = slice.match(/featureSwitches\s*:\s*\[([^\]]*)\]/);
  const ftMatch = slice.match(/fieldToggles\s*:\s*\[([^\]]*)\]/);
  const parseStrArr = (raw: string): string[] =>
    raw ? Array.from(raw.matchAll(/["']([^"']+)["']/g)).map((x) => x[1]) : [];

  return {
    queryId,
    operationName: opName,
    featureSwitches: parseStrArr(fsMatch ? fsMatch[1] : ''),
    fieldToggles: parseStrArr(ftMatch ? ftMatch[1] : '')
  };
}

function extractChunkUrlsFromText(text: string, baseUrl: string): string[] {
  const urls: string[] = [];
  if (!baseUrl || !text) return urls;
  const baseDir = baseUrl.replace(/[^/]+$/, '');
  const seen = new Set<string>();

  const addCandidate = (name: string, hash: string) => {
    const key = `${name}:${hash}`;
    if (seen.has(key)) return;
    seen.add(key);
    urls.push(`${baseDir}${name}.${hash}a.js`);
    urls.push(`${baseDir}${name}.${hash}.js`);
  };

  const directRe =
    /["']?([A-Za-z0-9_.~-]*(?:api|endpoints|List|list)[A-Za-z0-9_.~-]*)["']?\s*:\s*["']([0-9a-f]{6,12})["']/g;
  let m: RegExpExecArray | null;
  while ((m = directRe.exec(text)) !== null) {
    addCandidate(m[1], m[2]);
  }

  const idToNames = new Map<string, Set<string>>();
  const nameMapRe =
    /(?:^|[{,\s])(\d{1,7})\s*:\s*["']([^"']*(?:api|endpoints|List|list)[^"']*)["']/g;
  while ((m = nameMapRe.exec(text)) !== null) {
    const id = m[1];
    const name = m[2];
    if (name.length > 120 || /\s/.test(name)) continue;
    if (!idToNames.has(id)) idToNames.set(id, new Set());
    idToNames.get(id)!.add(name);
  }

  if (idToNames.size > 0) {
    const hashMapRe = /(?:^|[{,\s])(\d{1,7})\s*:\s*["']([0-9a-f]{6,12})["']/g;
    while ((m = hashMapRe.exec(text)) !== null) {
      const names = idToNames.get(m[1]);
      if (names) {
        for (const name of names) addCandidate(name, m[2]);
      }
    }
  }

  return urls;
}

function findOpInJson(node: unknown, opName: string, depth = 0): GraphQLOpInfo | null {
  if (!node || typeof node !== 'object' || depth > 8) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findOpInJson(item, opName, depth + 1);
      if (hit) return hit;
    }
    return null;
  }

  const rec = node as Record<string, unknown>;
  const exp = rec.exports as Record<string, unknown> | undefined;
  const op = rec.operationName || (exp && exp.operationName);
  const qid = rec.queryId || (exp && exp.queryId);

  if (op === opName && typeof qid === 'string' && qid) {
    const target = (rec.queryId ? rec : exp) as Record<string, unknown>;
    const meta = (target.metadata || {}) as Record<string, unknown>;
    const rawFs = meta.featureSwitches || target.featureSwitches || target.features || [];
    const rawFt = meta.fieldToggles || target.fieldToggles || [];
    return {
      queryId: qid,
      operationName: opName,
      featureSwitches: Array.isArray(rawFs)
        ? (rawFs as string[])
        : Object.keys(rawFs as Record<string, unknown>),
      featureDefaults:
        !Array.isArray(rawFs) && rawFs && typeof rawFs === 'object'
          ? (rawFs as Record<string, boolean>)
          : null,
      fieldToggles: Array.isArray(rawFt)
        ? (rawFt as string[])
        : Object.keys(rawFt as Record<string, unknown>)
    };
  }

  if (rec[opName] && typeof rec[opName] === 'object') {
    const hit = findOpInJson(rec[opName], opName, depth + 1);
    if (hit) return hit;
    const entry = rec[opName] as Record<string, unknown>;
    if (typeof entry.url === 'string') {
      const um = entry.url.match(/\/graphql\/([^/]+)\//);
      if (um) {
        const rawFs = entry.features || {};
        const rawFt = entry.fieldToggles || {};
        return {
          queryId: um[1],
          operationName: opName,
          featureSwitches: Array.isArray(rawFs)
            ? (rawFs as string[])
            : Object.keys(rawFs as Record<string, unknown>),
          featureDefaults:
            !Array.isArray(rawFs) && typeof rawFs === 'object'
              ? (rawFs as Record<string, boolean>)
              : null,
          fieldToggles: Array.isArray(rawFt)
            ? (rawFt as string[])
            : Object.keys(rawFt as Record<string, unknown>)
        };
      }
    }
  }

  for (const val of Object.values(rec)) {
    if (val && typeof val === 'object') {
      const hit = findOpInJson(val, opName, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

async function fetchOpFromPublicRegistry(opName: string): Promise<GraphQLOpInfo | null> {
  const urls = [
    'https://raw.githubusercontent.com/fa0311/TwitterInternalAPIDocument/master/docs/json/GraphQL.json',
    'https://raw.githubusercontent.com/fa0311/TwitterInternalAPIDocument/master/docs/json/API.json'
  ];
  for (const url of urls) {
    try {
      const text = await fetchTextBypassCors(url);
      const json = JSON.parse(text);
      const found = findOpInJson(json, opName);
      if (found) return found;
    } catch (_) {}
  }
  return null;
}

async function discoverGraphQLOperation(
  opName: string,
  forceRefresh = false
): Promise<GraphQLOpInfo> {
  if (!forceRefresh) {
    const inMem = graphqlOpCache.get(opName);
    if (inMem) return inMem;
    const cached = loadCachedGqlOp(opName);
    if (cached) {
      graphqlOpCache.set(opName, cached);
      return cached;
    }
  }

  const win = window as unknown as Record<string, unknown>;
  const chunks = win.webpackChunk_twitter_responsive_web;
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) {
      const modules = chunk && (chunk as unknown[])[1];
      if (!modules || typeof modules !== 'object') continue;
      for (const modFn of Object.values(modules as Record<string, unknown>)) {
        if (typeof modFn !== 'function') continue;
        let src = '';
        try {
          src = Function.prototype.toString.call(modFn);
        } catch (_) {
          continue;
        }
        if (!src.includes(`"${opName}"`) && !src.includes(`'${opName}'`)) continue;
        const parsed = parseOpFromSource(src, opName);
        if (parsed) {
          graphqlOpCache.set(opName, parsed);
          saveCachedGqlOp(opName, parsed);
          return parsed;
        }
      }
    }
  }

  const allJsUrls = collectLoadedJsUrls();
  const scoreUrl = (u: string) => {
    if (/\/(api|endpoints|.*List)/i.test(u)) return 0;
    if (/\/main\./i.test(u)) return 1;
    if (/\/ondemand\./i.test(u)) return 2;
    return 3;
  };
  allJsUrls.sort((a, b) => scoreUrl(a) - scoreUrl(b));

  const fetched = new Set<string>();
  let okCount = 0;
  const extraChunkUrls: string[] = [];

  for (const url of allJsUrls) {
    if (fetched.has(url)) continue;
    fetched.add(url);
    try {
      const text = await fetchTextBypassCors(url);
      okCount++;
      if (!cachedBearerToken) {
        const token = extractBearerFromSource(text);
        if (token) {
          cachedBearerToken = token;
          saveCachedBearerToken(token);
        }
      }
      const parsed = parseOpFromSource(text, opName);
      if (parsed) {
        graphqlOpCache.set(opName, parsed);
        saveCachedGqlOp(opName, parsed);
        return parsed;
      }
      extraChunkUrls.push(...extractChunkUrlsFromText(text, url));
    } catch (_) {}
  }

  const baseHint = allJsUrls.find((u) => /\/main\./i.test(u)) || allJsUrls[0] || '';
  if (baseHint) {
    for (const s of Array.from(document.scripts)) {
      if (!s.src && s.textContent && s.textContent.length > 200) {
        extraChunkUrls.push(...extractChunkUrlsFromText(s.textContent, baseHint));
      }
    }
  }

  for (const url of extraChunkUrls) {
    if (fetched.has(url)) continue;
    fetched.add(url);
    try {
      const text = await fetchTextBypassCors(url);
      okCount++;
      const parsed = parseOpFromSource(text, opName);
      if (parsed) {
        graphqlOpCache.set(opName, parsed);
        saveCachedGqlOp(opName, parsed);
        return parsed;
      }
    } catch (_) {}
  }

  const regInfo = await fetchOpFromPublicRegistry(opName);
  if (regInfo) {
    graphqlOpCache.set(opName, regInfo);
    saveCachedGqlOp(opName, regInfo);
    return regInfo;
  }

  throw new Error(`GraphQL定義 (${opName}) が見つかりませんでした (${okCount}/${fetched.size}件読込)。`);
}

function getInitialFeatureConfig() {
  if (cachedInitialFeatureConfig) return cachedInitialFeatureConfig;

  const win = window as unknown as Record<string, unknown>;
  const initState = win.__INITIAL_STATE__ as
    | {
        featureSwitch?: {
          user?: { config?: Record<string, { value?: boolean }> };
          defaultConfig?: Record<string, { value?: boolean }>;
        };
      }
    | undefined;

  if (initState && initState.featureSwitch) {
    cachedInitialFeatureConfig = {
      userCfg: (initState.featureSwitch.user && initState.featureSwitch.user.config) || {},
      defCfg: initState.featureSwitch.defaultConfig || {}
    };
    return cachedInitialFeatureConfig;
  }

  try {
    for (const s of Array.from(document.scripts)) {
      if (s.src || !s.textContent) continue;
      const idx = s.textContent.indexOf('window.__INITIAL_STATE__=');
      if (idx === -1) continue;
      const raw = s.textContent.slice(idx + 'window.__INITIAL_STATE__='.length);
      const endIdx = raw.indexOf(';window.__META_DATA__');
      const jsonStr = (endIdx !== -1 ? raw.slice(0, endIdx) : raw.replace(/;\s*$/, '')).trim();
      const parsed = JSON.parse(jsonStr);
      if (parsed && parsed.featureSwitch) {
        cachedInitialFeatureConfig = {
          userCfg: (parsed.featureSwitch.user && parsed.featureSwitch.user.config) || {},
          defCfg: parsed.featureSwitch.defaultConfig || {}
        };
        return cachedInitialFeatureConfig;
      }
    }
  } catch (_) {}

  cachedInitialFeatureConfig = { userCfg: {}, defCfg: {} };
  return cachedInitialFeatureConfig;
}

function buildGraphQLFeatures(
  featureSwitches: string[],
  featureDefaults: Record<string, boolean> | null = null
): Record<string, boolean> {
  const features: Record<string, boolean> = {};
  const { userCfg, defCfg } = getInitialFeatureConfig();

  for (const key of featureSwitches || []) {
    if (userCfg[key] && typeof userCfg[key].value !== 'undefined') {
      features[key] = Boolean(userCfg[key].value);
    } else if (defCfg[key] && typeof defCfg[key].value !== 'undefined') {
      features[key] = Boolean(defCfg[key].value);
    } else if (featureDefaults && typeof featureDefaults[key] !== 'undefined') {
      features[key] = Boolean(featureDefaults[key]);
    } else {
      features[key] = false;
    }
  }
  return features;
}

function extractScreenNamesAndCursor(json: unknown): {
  names: string[];
  bottomCursor: string | null;
} {
  const names: string[] = [];
  let bottomCursor: string | null = null;

  const j = json as {
    data?: {
      list?: {
        members_timeline?: {
          timeline?: {
            instructions?: Array<{
              entries?: Array<Record<string, unknown>>;
              entry?: Record<string, unknown>;
            }>;
          };
        };
      };
    };
  };

  const instructions = j?.data?.list?.members_timeline?.timeline?.instructions || [];

  for (const inst of instructions) {
    const entries = Array.isArray(inst.entries) ? inst.entries : inst.entry ? [inst.entry] : [];
    for (const entry of entries) {
      const content = entry?.content as Record<string, unknown> | undefined;
      if (!content) continue;
      if (content.cursorType === 'Bottom' && typeof content.value === 'string') {
        bottomCursor = content.value;
        continue;
      }
      const itemContent = content.itemContent as
        | {
            user_results?: {
              result?: {
                core?: { screen_name?: string };
                legacy?: { screen_name?: string };
              };
            };
          }
        | undefined;
      const userResult = itemContent?.user_results?.result;
      if (userResult) {
        const sn = userResult.core?.screen_name || userResult.legacy?.screen_name;
        if (sn) names.push(String(sn).toLowerCase());
      }
    }
  }

  return { names, bottomCursor };
}

export async function fetchOwnedLists(onRender: () => void, retried = false): Promise<void> {
  state.isLoadingLists = true;
  state.listError = '';
  onRender();

  const manualLists = loadManualLists();
  const merged = new Map<string, XList>();
  manualLists.forEach((l) => merged.set(String(l.id), { ...l, manual: true }));

  try {
    const ct0 = getCookie('ct0');
    if (!ct0) {
      throw new Error('ログイン情報（ct0）が見つかりません。Xにログインした状態で実行してください。');
    }

    const bearer = await resolveBearerToken(retried);
    const res = await fetch('/i/api/1.1/lists/ownerships.json?count=100', {
      method: 'GET',
      credentials: 'include',
      headers: buildApiHeaders(bearer)
    });

    if (res.status === 401 && !retried) {
      clearCachedBearerToken();
      return fetchOwnedLists(onRender, true);
    }

    if (!res.ok) {
      throw new Error(
        `リスト一覧の取得に失敗しました (HTTP ${res.status})。下の「手動追加」からリストURLを貼って使うこともできます。`
      );
    }

    const data = await res.json();
    const apiLists = Array.isArray(data.lists) ? data.lists : [];

    apiLists.forEach((item: Record<string, unknown>) => {
      const id = String(item.id_str || item.id);
      merged.set(id, {
        id,
        name: String(item.name || `List ${id}`),
        count: typeof item.member_count === 'number' ? item.member_count : 0,
        isPrivate: item.mode === 'private',
        manual: false
      });
    });

    state.lists = Array.from(merged.values());
  } catch (err) {
    state.lists = Array.from(merged.values());
    state.listError = err instanceof Error ? err.message : String(err);
  } finally {
    state.isLoadingLists = false;
    onRender();
  }
}

export async function fetchListMembers(listId: string, retried = false): Promise<Set<string>> {
  const bearer = await resolveBearerToken(retried);
  const op = await discoverGraphQLOperation('ListMembers', retried);
  const features = buildGraphQLFeatures(op.featureSwitches, op.featureDefaults || null);
  const fieldToggles: Record<string, boolean> = {};
  for (const k of op.fieldToggles || []) {
    fieldToggles[k] = false;
  }

  const members = new Set<string>();
  let cursor: string | null = null;
  let prevCursor: string | null = null;

  for (let page = 0; page < 50; page++) {
    const variables: Record<string, unknown> = {
      listId: String(listId),
      count: 100
    };
    if (cursor) variables.cursor = cursor;

    const params = new URLSearchParams({
      variables: JSON.stringify(variables),
      features: JSON.stringify(features)
    });
    if (Object.keys(fieldToggles).length > 0) {
      params.set('fieldToggles', JSON.stringify(fieldToggles));
    }

    const url = `/i/api/graphql/${encodeURIComponent(op.queryId)}/ListMembers?${params.toString()}`;
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: buildApiHeaders(bearer)
    });

    if ((res.status === 401 || res.status === 404 || res.status === 400) && !retried) {
      if (res.status === 401) clearCachedBearerToken();
      else clearCachedGqlOp('ListMembers');
      return fetchListMembers(listId, true);
    }

    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        if (errJson?.errors?.[0]?.message) {
          msg += `: ${errJson.errors[0].message}`;
        }
      } catch (_) {}
      throw new Error(`リストメンバー取得失敗 (${msg})`);
    }

    const json = await res.json();
    const { names, bottomCursor } = extractScreenNamesAndCursor(json);
    const before = members.size;
    for (const n of names) members.add(n);

    if (!bottomCursor || bottomCursor === prevCursor || members.size === before) {
      break;
    }
    prevCursor = cursor;
    cursor = bottomCursor;
    await sleep(300);
  }

  return members;
}

export async function syncSingleListMembers(
  listId: string,
  force: boolean,
  onRender: () => void,
  onPartialUpdate: () => void
): Promise<void> {
  const id = String(listId);
  if (!force && state.listMembers.has(id)) {
    onPartialUpdate();
    return;
  }
  state.memberSyncStatus = 'loading';
  const target = state.lists.find((l) => String(l.id) === id);
  state.memberSyncText = `「${target ? target.name : id}」の登録済みを取得中...`;
  onRender();

  try {
    const members = await fetchListMembers(id);
    state.listMembers.set(id, members);
    rebuildAllListedUsers();
    state.memberSyncStatus = 'done';
    state.memberSyncText = `同期済 (${state.allListedUsers.size}人)`;
  } catch (err) {
    state.memberSyncStatus = 'error';
    state.memberSyncText = err instanceof Error ? err.message : '同期エラー';
  }
  onRender();
}

export async function syncAllListMembers(
  force: boolean,
  onRender: () => void,
  onPartialUpdate: () => void
): Promise<void> {
  if (state.memberSyncStatus === 'loading') return;
  if (
    !force &&
    state.memberSyncStatus === 'done' &&
    state.lists.length > 0 &&
    state.lists.every((l) => state.listMembers.has(String(l.id)))
  ) {
    onPartialUpdate();
    return;
  }

  state.memberSyncStatus = 'loading';
  state.memberSyncText = 'リスト一覧を確認中...';
  onRender();

  if (state.lists.length === 0) {
    await fetchOwnedLists(onRender);
  }

  if (state.lists.length === 0) {
    state.memberSyncStatus = 'error';
    state.memberSyncText = '対象リストがありません';
    onRender();
    return;
  }

  try {
    for (let i = 0; i < state.lists.length; i++) {
      const l = state.lists[i];
      const id = String(l.id);
      if (!force && state.listMembers.has(id)) continue;
      state.memberSyncText = `登録済み確認中 (${i + 1}/${state.lists.length}): ${l.name}`;
      onRender();
      const members = await fetchListMembers(id);
      state.listMembers.set(id, members);
      if (i < state.lists.length - 1) await sleep(300);
    }
    rebuildAllListedUsers();
    state.memberSyncStatus = 'done';
    state.memberSyncText = `全${state.lists.length}リスト同期済 (${state.allListedUsers.size}人)`;
  } catch (err) {
    rebuildAllListedUsers();
    state.memberSyncStatus = 'error';
    state.memberSyncText = err instanceof Error ? err.message : '同期中にエラーが発生しました';
  }
  onRender();
}

export async function addMemberToList(
  listId: string,
  screenName: string,
  retried = false
): Promise<AddMemberResult> {
  const bearer = await resolveBearerToken(retried);
  const body = new URLSearchParams({
    list_id: String(listId),
    screen_name: String(screenName)
  });

  const res = await fetch('/i/api/1.1/lists/members/create.json', {
    method: 'POST',
    credentials: 'include',
    headers: buildApiHeaders(bearer, 'application/x-www-form-urlencoded'),
    body: body.toString()
  });

  if (res.status === 401 && !retried) {
    clearCachedBearerToken();
    return addMemberToList(listId, screenName, true);
  }

  if (res.status === 429) {
    return { ok: false, rateLimited: true, status: 429, message: 'レート制限 (HTTP 429)' };
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    let errorCode: number | null = null;
    try {
      const errJson = await res.json();
      if (errJson?.errors?.[0]) {
        errorCode = errJson.errors[0].code;
        detail = `${errJson.errors[0].message} (code ${errorCode})`;
      }
    } catch (_) {}
    return { ok: false, rateLimited: false, errorCode, status: res.status, message: detail };
  }

  return { ok: true, status: res.status };
}

export async function removeMemberFromList(
  listId: string,
  screenName: string,
  retried = false
): Promise<AddMemberResult> {
  const bearer = await resolveBearerToken(retried);
  const body = new URLSearchParams({
    list_id: String(listId),
    screen_name: String(screenName)
  });

  const res = await fetch('/i/api/1.1/lists/members/destroy.json', {
    method: 'POST',
    credentials: 'include',
    headers: buildApiHeaders(bearer, 'application/x-www-form-urlencoded'),
    body: body.toString()
  });

  if (res.status === 401 && !retried) {
    clearCachedBearerToken();
    return removeMemberFromList(listId, screenName, true);
  }

  if (res.status === 429) {
    return { ok: false, rateLimited: true, status: 429, message: 'レート制限 (HTTP 429)' };
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    let errorCode: number | null = null;
    try {
      const errJson = await res.json();
      if (errJson?.errors?.[0]) {
        errorCode = errJson.errors[0].code;
        detail = `${errJson.errors[0].message} (code ${errorCode})`;
      }
    } catch (_) {}
    return { ok: false, rateLimited: false, errorCode, status: res.status, message: detail };
  }

  return { ok: true, status: res.status };
}
