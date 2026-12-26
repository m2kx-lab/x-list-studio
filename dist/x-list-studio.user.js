// ==UserScript==
// @name         List Studio for X - フォローからリスト一括登録 (PC/スマホ対応)
// @namespace    https://github.com/m2kx-lab/x-list-studio
// @version      2.1.1
// @author       m2kx-lab
// @description  Xのフォロー一覧から手動チェック＆絞り込みで複数リストへ安全に一括登録できる非公式管理ツール（Mac/Windows Chrome・Safari & iPhone Safari対応）
// @license      MIT
// @downloadURL  https://raw.githubusercontent.com/m2kx-lab/x-list-studio/main/dist/x-list-studio.user.js
// @updateURL    https://raw.githubusercontent.com/m2kx-lab/x-list-studio/main/dist/x-list-studio.user.js
// @match        https://x.com/*
// @match        https://twitter.com/*
// @match        https://mobile.x.com/*
// @match        https://mobile.twitter.com/*
// @connect      abs.twimg.com
// @connect      x.com
// @connect      raw.githubusercontent.com
// @grant        GM.xmlHttpRequest
// @grant        GM_xmlhttpRequest
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const STORAGE_KEY_SETTINGS = "x_list_studio_settings_v2";
  const STORAGE_KEY_MANUAL_LISTS = "x_list_studio_manual_lists_v1";
  const STORAGE_KEY_GQL_CACHE = "x_list_studio_gql_cache_v1";
  const STORAGE_KEY_AUTH_CACHE = "x_list_studio_auth_cache_v1";
  const MAX_BATCH_JOBS = 30;
  function escapeHtml(str) {
    return String(str ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function getCookie(name) {
    const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]) : "";
  }
  function buildApiHeaders(bearerToken, contentType) {
    const ct0 = getCookie("ct0");
    const headers = {
      authorization: bearerToken.startsWith("Bearer ") ? bearerToken : `Bearer ${bearerToken}`,
      "x-csrf-token": ct0,
      "x-twitter-active-user": "yes",
      "x-twitter-auth-type": "OAuth2Session",
      "x-twitter-client-language": navigator.language || "ja"
    };
    if (contentType) {
      headers["content-type"] = contentType;
    }
    return headers;
  }
  const RESERVED_PROFILE_PATHS = /* @__PURE__ */ new Set([
    "home",
    "explore",
    "notifications",
    "messages",
    "i",
    "search",
    "settings",
    "compose",
    "intent",
    "tos",
    "privacy",
    "login",
    "logout",
    "signup",
    "jobs",
    "grok",
    "communities",
    "bookmarks",
    "lists",
    "premium",
    "verified",
    "download"
  ]);
  function isOnFollowingPage() {
    return /\/following(\?.*)?$/.test(location.pathname);
  }
  function getProfileHandleFromUrl() {
    const m = location.pathname.match(
      /^\/([A-Za-z0-9_]{1,20})(?:\/(with_replies|highlights|articles|media|likes))?\/?$/
    );
    if (!m) return null;
    const handle = m[1];
    if (RESERVED_PROFILE_PATHS.has(handle.toLowerCase())) return null;
    return handle;
  }
  function nowTimeStr() {
    const d = /* @__PURE__ */ new Date();
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
  }
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  const state = {
    isOpen: false,
    step: 1,
    users: /* @__PURE__ */ new Map(),
    selectedUsers: /* @__PURE__ */ new Set(),
    userQuery: "",
    userFilter: "all",
    excludeListId: "",
    isScanning: false,
    scanTimer: null,
    scanIdleCount: 0,
    lists: [],
    selectedLists: /* @__PURE__ */ new Set(),
    listQuery: "",
    isLoadingLists: false,
    listError: "",
    showManualAdd: false,
    manualListInput: "",
    manualListName: "",
    listMembers: /* @__PURE__ */ new Map(),
    allListedUsers: /* @__PURE__ */ new Set(),
    memberSyncStatus: "idle",
    memberSyncText: "",
    delaySec: 5,
    jitter: true,
    isRunning: false,
    isPaused: false,
    abortRequested: false,
    progress: { done: 0, total: 0, success: 0, failed: 0 },
    logs: [],
    quickOpen: false,
    quickTargetHandle: null,
    quickListQuery: "",
    quickBusyListIds: /* @__PURE__ */ new Set(),
    quickToast: null
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_SETTINGS) || "{}");
    if (typeof saved.delaySec === "number" && saved.delaySec >= 1 && saved.delaySec <= 15) {
      state.delaySec = saved.delaySec;
    }
    if (typeof saved.jitter === "boolean") {
      state.jitter = saved.jitter;
    }
  } catch (_) {
  }
  function saveSettings() {
    try {
      localStorage.setItem(
        STORAGE_KEY_SETTINGS,
        JSON.stringify({ delaySec: state.delaySec, jitter: state.jitter })
      );
    } catch (_) {
    }
  }
  function loadManualLists() {
    try {
      const arr = JSON.parse(localStorage.getItem(STORAGE_KEY_MANUAL_LISTS) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }
  function saveManualLists(manualLists) {
    try {
      localStorage.setItem(STORAGE_KEY_MANUAL_LISTS, JSON.stringify(manualLists));
    } catch (_) {
    }
  }
  function addLog(message, type = "info") {
    state.logs.push({ time: nowTimeStr(), message, type });
    if (state.logs.length > 300) state.logs.shift();
  }
  function rebuildAllListedUsers() {
    const merged = /* @__PURE__ */ new Set();
    for (const set of state.listMembers.values()) {
      for (const k of set) merged.add(k);
    }
    state.allListedUsers = merged;
  }
  function markUserAsListed(listId, handleKey) {
    const id = String(listId);
    const key = String(handleKey).toLowerCase();
    if (!state.listMembers.has(id)) {
      state.listMembers.set(id, /* @__PURE__ */ new Set());
    }
    state.listMembers.get(id).add(key);
    state.allListedUsers.add(key);
  }
  function unmarkUserAsListed(listId, handleKey) {
    const id = String(listId);
    const key = String(handleKey).toLowerCase();
    const set = state.listMembers.get(id);
    if (set) {
      set.delete(key);
    }
    rebuildAllListedUsers();
  }
  function getUserListNames(handleKey) {
    const names = [];
    for (const l of state.lists) {
      const members = state.listMembers.get(String(l.id));
      if (members && members.has(handleKey)) {
        names.push(l.name);
      }
    }
    return names;
  }
  function getFilteredUsers() {
    const q = state.userQuery.trim().toLowerCase();
    const list = Array.from(state.users.values());
    return list.filter((u) => {
      if (state.userFilter === "unlisted" && state.allListedUsers.has(u.key)) return false;
      if (state.userFilter === "mutual" && !u.mutual) return false;
      if (state.userFilter === "verified" && !u.verified) return false;
      if (state.userFilter === "selected" && !state.selectedUsers.has(u.key)) return false;
      if (state.excludeListId === "__ALL__") {
        if (state.allListedUsers.has(u.key)) return false;
      } else if (state.excludeListId) {
        const members = state.listMembers.get(String(state.excludeListId));
        if (members && members.has(u.key)) return false;
      }
      if (!q) return true;
      return u.name.toLowerCase().includes(q) || u.handle.toLowerCase().includes(q) || u.bio.toLowerCase().includes(q);
    });
  }
  function getFilteredLists() {
    const q = state.listQuery.trim().toLowerCase();
    if (!q) return state.lists;
    return state.lists.filter((l) => l.name.toLowerCase().includes(q) || String(l.id).includes(q));
  }
  const graphqlOpCache = /* @__PURE__ */ new Map();
  let cachedBearerToken = null;
  let cachedInitialFeatureConfig = null;
  function loadCachedBearerToken() {
    try {
      const entry = JSON.parse(localStorage.getItem(STORAGE_KEY_AUTH_CACHE) || "null");
      if (entry && typeof entry.token === "string" && entry.token.length > 40 && Date.now() - (entry.savedAt || 0) < 24 * 60 * 60 * 1e3) {
        return entry.token;
      }
    } catch (_) {
    }
    return null;
  }
  function saveCachedBearerToken(token) {
    try {
      localStorage.setItem(
        STORAGE_KEY_AUTH_CACHE,
        JSON.stringify({ token, savedAt: Date.now() })
      );
    } catch (_) {
    }
  }
  function clearCachedBearerToken() {
    cachedBearerToken = null;
    try {
      localStorage.removeItem(STORAGE_KEY_AUTH_CACHE);
    } catch (_) {
    }
  }
  function loadCachedGqlOp(opName) {
    try {
      const store = JSON.parse(localStorage.getItem(STORAGE_KEY_GQL_CACHE) || "{}");
      const entry = store[opName];
      if (entry && entry.queryId && Date.now() - (entry.savedAt || 0) < 24 * 60 * 60 * 1e3) {
        return entry;
      }
    } catch (_) {
    }
    return null;
  }
  function saveCachedGqlOp(opName, info) {
    try {
      const store = JSON.parse(localStorage.getItem(STORAGE_KEY_GQL_CACHE) || "{}");
      store[opName] = { ...info, savedAt: Date.now() };
      localStorage.setItem(STORAGE_KEY_GQL_CACHE, JSON.stringify(store));
    } catch (_) {
    }
  }
  function clearCachedGqlOp(opName) {
    graphqlOpCache.delete(opName);
    try {
      const store = JSON.parse(localStorage.getItem(STORAGE_KEY_GQL_CACHE) || "{}");
      delete store[opName];
      localStorage.setItem(STORAGE_KEY_GQL_CACHE, JSON.stringify(store));
    } catch (_) {
    }
  }
  function fetchTextBypassCors(url) {
    const gmXhr = (typeof GM !== "undefined" && typeof GM.xmlHttpRequest === "function" ? GM.xmlHttpRequest.bind(GM) : null) || (typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest : null);
    if (gmXhr) {
      return new Promise((resolve, reject) => {
        try {
          gmXhr({
            method: "GET",
            url,
            onload: (res) => {
              if (res && res.status >= 200 && res.status < 300) {
                resolve(res.responseText || "");
              } else {
                reject(new Error(`HTTP ${res ? res.status : 0}`));
              }
            },
            onerror: () => reject(new Error("GM_xhr error")),
            ontimeout: () => reject(new Error("GM_xhr timeout"))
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
  function collectLoadedJsUrls() {
    const urlSet = /* @__PURE__ */ new Set();
    document.querySelectorAll("script[src]").forEach((s) => {
      const src = s.src;
      if (src) urlSet.add(src);
    });
    if (window.performance && typeof performance.getEntriesByType === "function") {
      performance.getEntriesByType("resource").forEach((entry) => {
        if (entry && entry.name && /\.js(\?|$)/.test(entry.name)) {
          urlSet.add(entry.name);
        }
      });
    }
    return Array.from(urlSet).filter((u) => /twimg\.com/i.test(u));
  }
  function extractBearerFromSource(src) {
    const directBearer = src.match(/Bearer\s+(A{10,}[A-Za-z0-9%+/=_-]{40,})/);
    if (directBearer) return `Bearer ${directBearer[1]}`;
    const quotedToken = src.match(/["'](A{15,}[A-Za-z0-9%+/=_-]{50,})["']/);
    if (quotedToken) return `Bearer ${quotedToken[1]}`;
    return null;
  }
  async function resolveBearerToken(forceRefresh = false) {
    if (!forceRefresh) {
      if (cachedBearerToken) return cachedBearerToken;
      const cached = loadCachedBearerToken();
      if (cached) {
        cachedBearerToken = cached;
        return cached;
      }
    }
    const win = window;
    const chunks = win.webpackChunk_twitter_responsive_web;
    if (Array.isArray(chunks)) {
      for (const chunk of chunks) {
        const modules = chunk && chunk[1];
        if (!modules || typeof modules !== "object") continue;
        for (const modFn of Object.values(modules)) {
          if (typeof modFn !== "function") continue;
          try {
            const src = Function.prototype.toString.call(modFn);
            if (!src.includes("AAAAAAAAAA")) continue;
            const token = extractBearerFromSource(src);
            if (token) {
              cachedBearerToken = token;
              saveCachedBearerToken(token);
              return token;
            }
          } catch (_) {
          }
        }
      }
    }
    const jsUrls = collectLoadedJsUrls();
    jsUrls.sort((a, b) => {
      const score = (u) => /\/main\./i.test(u) ? 0 : /\/vendor\./i.test(u) ? 1 : 2;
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
      } catch (_) {
      }
    }
    throw new Error(
      "ページからセッション用認証ヘッダーを取得できませんでした。ページを再読み込みしてお試しください。"
    );
  }
  function parseOpFromSource(src, opName) {
    const escaped = opName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const patterns = [
      new RegExp(`queryId\\s*:\\s*["']([^"']+)["']\\s*,\\s*operationName\\s*:\\s*["']${escaped}["']`),
      new RegExp(`operationName\\s*:\\s*["']${escaped}["']\\s*,\\s*queryId\\s*:\\s*["']([^"']+)["']`)
    ];
    let m = null;
    for (const re of patterns) {
      m = src.match(re);
      if (m) break;
    }
    if (!m || m.index === void 0) return null;
    const queryId = m[1];
    const start = Math.max(0, m.index - 300);
    const slice = src.slice(start, m.index + 3500);
    const fsMatch = slice.match(/featureSwitches\s*:\s*\[([^\]]*)\]/);
    const ftMatch = slice.match(/fieldToggles\s*:\s*\[([^\]]*)\]/);
    const parseStrArr = (raw) => raw ? Array.from(raw.matchAll(/["']([^"']+)["']/g)).map((x) => x[1]) : [];
    return {
      queryId,
      operationName: opName,
      featureSwitches: parseStrArr(fsMatch ? fsMatch[1] : ""),
      fieldToggles: parseStrArr(ftMatch ? ftMatch[1] : "")
    };
  }
  function extractChunkUrlsFromText(text, baseUrl) {
    const urls = [];
    if (!baseUrl || !text) return urls;
    const baseDir = baseUrl.replace(/[^/]+$/, "");
    const seen = /* @__PURE__ */ new Set();
    const addCandidate = (name, hash) => {
      const key = `${name}:${hash}`;
      if (seen.has(key)) return;
      seen.add(key);
      urls.push(`${baseDir}${name}.${hash}a.js`);
      urls.push(`${baseDir}${name}.${hash}.js`);
    };
    const directRe = /["']?([A-Za-z0-9_.~-]*(?:api|endpoints|List|list)[A-Za-z0-9_.~-]*)["']?\s*:\s*["']([0-9a-f]{6,12})["']/g;
    let m;
    while ((m = directRe.exec(text)) !== null) {
      addCandidate(m[1], m[2]);
    }
    const idToNames = /* @__PURE__ */ new Map();
    const nameMapRe = /(?:^|[{,\s])(\d{1,7})\s*:\s*["']([^"']*(?:api|endpoints|List|list)[^"']*)["']/g;
    while ((m = nameMapRe.exec(text)) !== null) {
      const id = m[1];
      const name = m[2];
      if (name.length > 120 || /\s/.test(name)) continue;
      if (!idToNames.has(id)) idToNames.set(id, /* @__PURE__ */ new Set());
      idToNames.get(id).add(name);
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
  function findOpInJson(node, opName, depth = 0) {
    if (!node || typeof node !== "object" || depth > 8) return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = findOpInJson(item, opName, depth + 1);
        if (hit) return hit;
      }
      return null;
    }
    const rec = node;
    const exp = rec.exports;
    const op = rec.operationName || exp && exp.operationName;
    const qid = rec.queryId || exp && exp.queryId;
    if (op === opName && typeof qid === "string" && qid) {
      const target = rec.queryId ? rec : exp;
      const meta = target.metadata || {};
      const rawFs = meta.featureSwitches || target.featureSwitches || target.features || [];
      const rawFt = meta.fieldToggles || target.fieldToggles || [];
      return {
        queryId: qid,
        operationName: opName,
        featureSwitches: Array.isArray(rawFs) ? rawFs : Object.keys(rawFs),
        featureDefaults: !Array.isArray(rawFs) && rawFs && typeof rawFs === "object" ? rawFs : null,
        fieldToggles: Array.isArray(rawFt) ? rawFt : Object.keys(rawFt)
      };
    }
    if (rec[opName] && typeof rec[opName] === "object") {
      const hit = findOpInJson(rec[opName], opName, depth + 1);
      if (hit) return hit;
      const entry = rec[opName];
      if (typeof entry.url === "string") {
        const um = entry.url.match(/\/graphql\/([^/]+)\//);
        if (um) {
          const rawFs = entry.features || {};
          const rawFt = entry.fieldToggles || {};
          return {
            queryId: um[1],
            operationName: opName,
            featureSwitches: Array.isArray(rawFs) ? rawFs : Object.keys(rawFs),
            featureDefaults: !Array.isArray(rawFs) && typeof rawFs === "object" ? rawFs : null,
            fieldToggles: Array.isArray(rawFt) ? rawFt : Object.keys(rawFt)
          };
        }
      }
    }
    for (const val of Object.values(rec)) {
      if (val && typeof val === "object") {
        const hit = findOpInJson(val, opName, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  }
  async function fetchOpFromPublicRegistry(opName) {
    const urls = [
      "https://raw.githubusercontent.com/fa0311/TwitterInternalAPIDocument/master/docs/json/GraphQL.json",
      "https://raw.githubusercontent.com/fa0311/TwitterInternalAPIDocument/master/docs/json/API.json"
    ];
    for (const url of urls) {
      try {
        const text = await fetchTextBypassCors(url);
        const json = JSON.parse(text);
        const found = findOpInJson(json, opName);
        if (found) return found;
      } catch (_) {
      }
    }
    return null;
  }
  async function discoverGraphQLOperation(opName, forceRefresh = false) {
    if (!forceRefresh) {
      const inMem = graphqlOpCache.get(opName);
      if (inMem) return inMem;
      const cached = loadCachedGqlOp(opName);
      if (cached) {
        graphqlOpCache.set(opName, cached);
        return cached;
      }
    }
    const win = window;
    const chunks = win.webpackChunk_twitter_responsive_web;
    if (Array.isArray(chunks)) {
      for (const chunk of chunks) {
        const modules = chunk && chunk[1];
        if (!modules || typeof modules !== "object") continue;
        for (const modFn of Object.values(modules)) {
          if (typeof modFn !== "function") continue;
          let src = "";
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
    const scoreUrl = (u) => {
      if (/\/(api|endpoints|.*List)/i.test(u)) return 0;
      if (/\/main\./i.test(u)) return 1;
      if (/\/ondemand\./i.test(u)) return 2;
      return 3;
    };
    allJsUrls.sort((a, b) => scoreUrl(a) - scoreUrl(b));
    const fetched = /* @__PURE__ */ new Set();
    let okCount = 0;
    const extraChunkUrls = [];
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
      } catch (_) {
      }
    }
    const baseHint = allJsUrls.find((u) => /\/main\./i.test(u)) || allJsUrls[0] || "";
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
      } catch (_) {
      }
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
    const win = window;
    const initState = win.__INITIAL_STATE__;
    if (initState && initState.featureSwitch) {
      cachedInitialFeatureConfig = {
        userCfg: initState.featureSwitch.user && initState.featureSwitch.user.config || {},
        defCfg: initState.featureSwitch.defaultConfig || {}
      };
      return cachedInitialFeatureConfig;
    }
    try {
      for (const s of Array.from(document.scripts)) {
        if (s.src || !s.textContent) continue;
        const idx = s.textContent.indexOf("window.__INITIAL_STATE__=");
        if (idx === -1) continue;
        const raw = s.textContent.slice(idx + "window.__INITIAL_STATE__=".length);
        const endIdx = raw.indexOf(";window.__META_DATA__");
        const jsonStr = (endIdx !== -1 ? raw.slice(0, endIdx) : raw.replace(/;\s*$/, "")).trim();
        const parsed = JSON.parse(jsonStr);
        if (parsed && parsed.featureSwitch) {
          cachedInitialFeatureConfig = {
            userCfg: parsed.featureSwitch.user && parsed.featureSwitch.user.config || {},
            defCfg: parsed.featureSwitch.defaultConfig || {}
          };
          return cachedInitialFeatureConfig;
        }
      }
    } catch (_) {
    }
    cachedInitialFeatureConfig = { userCfg: {}, defCfg: {} };
    return cachedInitialFeatureConfig;
  }
  function buildGraphQLFeatures(featureSwitches, featureDefaults = null) {
    const features = {};
    const { userCfg, defCfg } = getInitialFeatureConfig();
    for (const key of featureSwitches || []) {
      if (userCfg[key] && typeof userCfg[key].value !== "undefined") {
        features[key] = Boolean(userCfg[key].value);
      } else if (defCfg[key] && typeof defCfg[key].value !== "undefined") {
        features[key] = Boolean(defCfg[key].value);
      } else if (featureDefaults && typeof featureDefaults[key] !== "undefined") {
        features[key] = Boolean(featureDefaults[key]);
      } else {
        features[key] = false;
      }
    }
    return features;
  }
  function extractScreenNamesAndCursor(json) {
    var _a, _b, _c, _d, _e, _f, _g;
    const names = [];
    let bottomCursor = null;
    const j = json;
    const instructions = ((_d = (_c = (_b = (_a = j == null ? void 0 : j.data) == null ? void 0 : _a.list) == null ? void 0 : _b.members_timeline) == null ? void 0 : _c.timeline) == null ? void 0 : _d.instructions) || [];
    for (const inst of instructions) {
      const entries = Array.isArray(inst.entries) ? inst.entries : inst.entry ? [inst.entry] : [];
      for (const entry of entries) {
        const content = entry == null ? void 0 : entry.content;
        if (!content) continue;
        if (content.cursorType === "Bottom" && typeof content.value === "string") {
          bottomCursor = content.value;
          continue;
        }
        const itemContent = content.itemContent;
        const userResult = (_e = itemContent == null ? void 0 : itemContent.user_results) == null ? void 0 : _e.result;
        if (userResult) {
          const sn = ((_f = userResult.core) == null ? void 0 : _f.screen_name) || ((_g = userResult.legacy) == null ? void 0 : _g.screen_name);
          if (sn) names.push(String(sn).toLowerCase());
        }
      }
    }
    return { names, bottomCursor };
  }
  async function fetchOwnedLists(onRender, retried = false) {
    state.isLoadingLists = true;
    state.listError = "";
    onRender();
    const manualLists = loadManualLists();
    const merged = /* @__PURE__ */ new Map();
    manualLists.forEach((l) => merged.set(String(l.id), { ...l, manual: true }));
    try {
      const ct0 = getCookie("ct0");
      if (!ct0) {
        throw new Error("ログイン情報（ct0）が見つかりません。Xにログインした状態で実行してください。");
      }
      const bearer = await resolveBearerToken(retried);
      const res = await fetch("/i/api/1.1/lists/ownerships.json?count=100", {
        method: "GET",
        credentials: "include",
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
      apiLists.forEach((item) => {
        const id = String(item.id_str || item.id);
        merged.set(id, {
          id,
          name: String(item.name || `List ${id}`),
          count: typeof item.member_count === "number" ? item.member_count : 0,
          isPrivate: item.mode === "private",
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
  async function fetchListMembers(listId, retried = false) {
    var _a, _b;
    const bearer = await resolveBearerToken(retried);
    const op = await discoverGraphQLOperation("ListMembers", retried);
    const features = buildGraphQLFeatures(op.featureSwitches, op.featureDefaults || null);
    const fieldToggles = {};
    for (const k of op.fieldToggles || []) {
      fieldToggles[k] = false;
    }
    const members = /* @__PURE__ */ new Set();
    let cursor = null;
    let prevCursor = null;
    for (let page = 0; page < 50; page++) {
      const variables = {
        listId: String(listId),
        count: 100
      };
      if (cursor) variables.cursor = cursor;
      const params = new URLSearchParams({
        variables: JSON.stringify(variables),
        features: JSON.stringify(features)
      });
      if (Object.keys(fieldToggles).length > 0) {
        params.set("fieldToggles", JSON.stringify(fieldToggles));
      }
      const url = `/i/api/graphql/${encodeURIComponent(op.queryId)}/ListMembers?${params.toString()}`;
      const res = await fetch(url, {
        method: "GET",
        credentials: "include",
        headers: buildApiHeaders(bearer)
      });
      if ((res.status === 401 || res.status === 404 || res.status === 400) && !retried) {
        if (res.status === 401) clearCachedBearerToken();
        else clearCachedGqlOp("ListMembers");
        return fetchListMembers(listId, true);
      }
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          if ((_b = (_a = errJson == null ? void 0 : errJson.errors) == null ? void 0 : _a[0]) == null ? void 0 : _b.message) {
            msg += `: ${errJson.errors[0].message}`;
          }
        } catch (_) {
        }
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
  async function syncSingleListMembers(listId, force, onRender, onPartialUpdate) {
    const id = String(listId);
    if (!force && state.listMembers.has(id)) {
      onPartialUpdate();
      return;
    }
    state.memberSyncStatus = "loading";
    const target = state.lists.find((l) => String(l.id) === id);
    state.memberSyncText = `「${target ? target.name : id}」の登録済みを取得中...`;
    onRender();
    try {
      const members = await fetchListMembers(id);
      state.listMembers.set(id, members);
      rebuildAllListedUsers();
      state.memberSyncStatus = "done";
      state.memberSyncText = `同期済 (${state.allListedUsers.size}人)`;
    } catch (err) {
      state.memberSyncStatus = "error";
      state.memberSyncText = err instanceof Error ? err.message : "同期エラー";
    }
    onRender();
  }
  async function syncAllListMembers(force, onRender, onPartialUpdate) {
    if (state.memberSyncStatus === "loading") return;
    if (!force && state.memberSyncStatus === "done" && state.lists.length > 0 && state.lists.every((l) => state.listMembers.has(String(l.id)))) {
      onPartialUpdate();
      return;
    }
    state.memberSyncStatus = "loading";
    state.memberSyncText = "リスト一覧を確認中...";
    onRender();
    if (state.lists.length === 0) {
      await fetchOwnedLists(onRender);
    }
    if (state.lists.length === 0) {
      state.memberSyncStatus = "error";
      state.memberSyncText = "対象リストがありません";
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
      state.memberSyncStatus = "done";
      state.memberSyncText = `全${state.lists.length}リスト同期済 (${state.allListedUsers.size}人)`;
    } catch (err) {
      rebuildAllListedUsers();
      state.memberSyncStatus = "error";
      state.memberSyncText = err instanceof Error ? err.message : "同期中にエラーが発生しました";
    }
    onRender();
  }
  async function addMemberToList(listId, screenName, retried = false) {
    var _a;
    const bearer = await resolveBearerToken(retried);
    const body = new URLSearchParams({
      list_id: String(listId),
      screen_name: String(screenName)
    });
    const res = await fetch("/i/api/1.1/lists/members/create.json", {
      method: "POST",
      credentials: "include",
      headers: buildApiHeaders(bearer, "application/x-www-form-urlencoded"),
      body: body.toString()
    });
    if (res.status === 401 && !retried) {
      clearCachedBearerToken();
      return addMemberToList(listId, screenName, true);
    }
    if (res.status === 429) {
      return { ok: false, rateLimited: true, status: 429, message: "レート制限 (HTTP 429)" };
    }
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      let errorCode = null;
      try {
        const errJson = await res.json();
        if ((_a = errJson == null ? void 0 : errJson.errors) == null ? void 0 : _a[0]) {
          errorCode = errJson.errors[0].code;
          detail = `${errJson.errors[0].message} (code ${errorCode})`;
        }
      } catch (_) {
      }
      return { ok: false, rateLimited: false, errorCode, status: res.status, message: detail };
    }
    return { ok: true, status: res.status };
  }
  async function removeMemberFromList(listId, screenName, retried = false) {
    var _a;
    const bearer = await resolveBearerToken(retried);
    const body = new URLSearchParams({
      list_id: String(listId),
      screen_name: String(screenName)
    });
    const res = await fetch("/i/api/1.1/lists/members/destroy.json", {
      method: "POST",
      credentials: "include",
      headers: buildApiHeaders(bearer, "application/x-www-form-urlencoded"),
      body: body.toString()
    });
    if (res.status === 401 && !retried) {
      clearCachedBearerToken();
      return removeMemberFromList(listId, screenName, true);
    }
    if (res.status === 429) {
      return { ok: false, rateLimited: true, status: 429, message: "レート制限 (HTTP 429)" };
    }
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      let errorCode = null;
      try {
        const errJson = await res.json();
        if ((_a = errJson == null ? void 0 : errJson.errors) == null ? void 0 : _a[0]) {
          errorCode = errJson.errors[0].code;
          detail = `${errJson.errors[0].message} (code ${errorCode})`;
        }
      } catch (_) {
      }
      return { ok: false, rateLimited: false, errorCode, status: res.status, message: detail };
    }
    return { ok: true, status: res.status };
  }
  async function startBulkExecution(onRender) {
    if (state.isRunning) return;
    const targetHandles = Array.from(state.selectedUsers);
    const targetListIds = Array.from(state.selectedLists);
    if (targetHandles.length === 0 || targetListIds.length === 0) return;
    const listMap = new Map(state.lists.map((l) => [String(l.id), l]));
    const allJobs = [];
    let skippedAlreadyListed = 0;
    for (const listId of targetListIds) {
      const idStr = String(listId);
      const listObj = listMap.get(idStr) || {
        id: idStr,
        name: `List ${idStr}`,
        count: 0,
        isPrivate: false,
        manual: false
      };
      const existingMembers = state.listMembers.get(idStr);
      for (const handleKey of targetHandles) {
        const userObj = state.users.get(handleKey);
        if (!userObj) continue;
        if (existingMembers && existingMembers.has(userObj.key)) {
          skippedAlreadyListed++;
          continue;
        }
        allJobs.push({ list: listObj, user: userObj });
      }
    }
    if (allJobs.length === 0) {
      state.logs = [];
      addLog("選択中のユーザーはすべて対象リストへ登録済みのためスキップしました。", "info");
      onRender();
      return;
    }
    const jobs = allJobs.slice(0, MAX_BATCH_JOBS);
    const remainingAfterCap = Math.max(0, allJobs.length - jobs.length);
    state.isRunning = true;
    state.isPaused = false;
    state.abortRequested = false;
    state.progress = { done: 0, total: jobs.length, success: 0, failed: 0 };
    state.logs = [];
    let consecutive104 = 0;
    addLog(
      `一括登録を開始します（今回 ${jobs.length} 件 / 上限 ${MAX_BATCH_JOBS}件 / 間隔 ${state.delaySec}秒）`,
      "info"
    );
    if (skippedAlreadyListed > 0) {
      addLog(`登録済み ${skippedAlreadyListed} 件は自動スキップしました。`, "info");
    }
    if (remainingAfterCap > 0) {
      addLog(
        `※ 残り ${remainingAfterCap} 件は選択状態のまま保持します（時間をおいて再実行できます）。`,
        "warn"
      );
    }
    onRender();
    for (let i = 0; i < jobs.length; i++) {
      while (state.isPaused && !state.abortRequested) {
        await sleep(300);
      }
      if (state.abortRequested) {
        addLog("ユーザー操作により処理を中断しました。", "warn");
        break;
      }
      const { list, user } = jobs[i];
      const result = await addMemberToList(list.id, user.handle);
      state.progress.done++;
      if (result.ok) {
        consecutive104 = 0;
        state.progress.success++;
        markUserAsListed(list.id, user.key);
        const doneForAllSelectedLists = targetListIds.every((lid) => {
          const m = state.listMembers.get(String(lid));
          return Boolean(m && m.has(user.key));
        });
        if (doneForAllSelectedLists) {
          state.selectedUsers.delete(user.key);
        }
        addLog(`✓ @${user.handle} → 「${list.name}」`, "success");
      } else if (result.rateLimited) {
        consecutive104 = 0;
        state.progress.failed++;
        state.isPaused = true;
        addLog(
          `⚠ レート制限検知 (@${user.handle})。安全のため自動一時停止しました。15分〜1時間ほど待ってから再開してください。`,
          "error"
        );
      } else {
        state.progress.failed++;
        addLog(`✕ @${user.handle} → 「${list.name}」失敗: ${result.message || "不明なエラー"}`, "error");
        if (result.errorCode === 104) {
          consecutive104++;
          if (consecutive104 >= 2) {
            consecutive104 = 0;
            state.isPaused = true;
            addLog(
              "⚠ code 104 が連続したため自動一時停止しました（アクセス過多による一時制限の可能性）。15分〜1時間ほど待ってから「▶ 再開」を押してください。",
              "warn"
            );
          }
        } else {
          consecutive104 = 0;
        }
      }
      onRender();
      if (i < jobs.length - 1 && !state.abortRequested) {
        const jitterMs = state.jitter ? Math.floor((Math.random() - 0.3) * 1e3) : 0;
        const waitMs = Math.max(800, state.delaySec * 1e3 + jitterMs);
        const chunks = Math.ceil(waitMs / 250);
        for (let c = 0; c < chunks; c++) {
          if (state.abortRequested) break;
          while (state.isPaused && !state.abortRequested) {
            await sleep(250);
          }
          await sleep(250);
        }
      }
    }
    if (!state.abortRequested) {
      addLog(
        `完了: 成功 ${state.progress.success}件 / 失敗 ${state.progress.failed}件`,
        state.progress.failed === 0 ? "success" : "warn"
      );
      if (remainingAfterCap > 0) {
        addLog(
          `⏸ 1回の上限（${MAX_BATCH_JOBS}件）に達したため安全停止しました。残り ${remainingAfterCap} 件は少し時間をおいてから再実行してください。`,
          "warn"
        );
      }
    }
    state.isRunning = false;
    state.isPaused = false;
    onRender();
  }
  const RESERVED_PATHS = /* @__PURE__ */ new Set([
    "home",
    "explore",
    "notifications",
    "messages",
    "i",
    "search",
    "settings"
  ]);
  const UI_LABEL_RE = /^(フォロー中|フォロー|フォローバック|フォローされています|フォローリクエスト済み|ブロック中|クリックして.*|Following|Follow|Follows you|Pending|Blocked|Subscribe|購読する)$/i;
  function scanVisibleUserCells() {
    const cells = document.querySelectorAll('[data-testid="UserCell"]');
    let addedCount = 0;
    cells.forEach((cell) => {
      let handle = "";
      const links = cell.querySelectorAll('a[href^="/"]');
      for (const a of Array.from(links)) {
        const href = a.getAttribute("href") || "";
        const m = href.match(/^\/([A-Za-z0-9_]{1,20})\/?$/);
        if (m && !RESERVED_PATHS.has(m[1].toLowerCase())) {
          handle = m[1];
          break;
        }
      }
      if (!handle) {
        const textMatch = (cell.innerText || "").match(/@([A-Za-z0-9_]{1,20})/);
        if (textMatch) handle = textMatch[1];
      }
      if (!handle) return;
      const key = handle.toLowerCase();
      let name = handle;
      const nameLink = cell.querySelector(`a[href="/${handle}"] span`);
      if (nameLink && nameLink.textContent && nameLink.textContent.trim()) {
        name = nameLink.textContent.trim();
      } else {
        const lines = (cell.innerText || "").split("\n").map((s) => s.trim()).filter(Boolean);
        if (lines[0] && !lines[0].startsWith("@")) name = lines[0];
      }
      let bio = "";
      const dirAutoEls = cell.querySelectorAll('div[dir="auto"]');
      const bioCandidates = [];
      for (const el of Array.from(dirAutoEls)) {
        const closestBtn = el.closest('button, [role="button"]');
        if (closestBtn && closestBtn !== cell) continue;
        if (el.closest("a")) continue;
        if (el.closest('[data-testid="userFollowIndicator"]')) continue;
        const t = (el.innerText || el.textContent || "").trim();
        if (!t) continue;
        if (t === "@" + handle || t.toLowerCase() === "@" + key || t === name) continue;
        if (UI_LABEL_RE.test(t)) continue;
        bioCandidates.push(t);
      }
      if (bioCandidates.length > 0) {
        bio = Array.from(new Set(bioCandidates)).join(" ").replace(/\s+/g, " ").trim();
      }
      if (!bio) {
        const rawLines = (cell.innerText || "").split("\n").map((s) => s.trim()).filter(Boolean);
        const filteredLines = rawLines.filter((line) => {
          if (line === name) return false;
          if (line === "@" + handle || line.toLowerCase() === "@" + key) return false;
          if (UI_LABEL_RE.test(line)) return false;
          return true;
        });
        if (filteredLines.length > 0) {
          bio = filteredLines.join(" ").replace(/\s+/g, " ").trim();
        }
      }
      const img = cell.querySelector('img[src*="profile_images"]');
      const avatar = img ? img.src : "";
      const verified = Boolean(cell.querySelector('svg[data-testid="icon-verified"]'));
      const mutual = Boolean(cell.querySelector('[data-testid="userFollowIndicator"]'));
      if (!state.users.has(key)) addedCount++;
      state.users.set(key, {
        key,
        handle,
        name,
        bio,
        avatar,
        verified,
        mutual
      });
    });
    return addedCount;
  }
  function startAutoScan(onRender) {
    if (state.isScanning) return;
    state.isScanning = true;
    state.scanIdleCount = 0;
    scanVisibleUserCells();
    onRender();
    const stepScan = () => {
      if (!state.isScanning) return;
      const beforeSize = state.users.size;
      window.scrollBy({ top: Math.floor(window.innerHeight * 0.78), behavior: "smooth" });
      state.scanTimer = window.setTimeout(() => {
        if (!state.isScanning) return;
        scanVisibleUserCells();
        const afterSize = state.users.size;
        if (afterSize === beforeSize) {
          state.scanIdleCount++;
        } else {
          state.scanIdleCount = 0;
        }
        if (state.scanIdleCount >= 5) {
          stopAutoScan(onRender);
          return;
        }
        onRender();
        stepScan();
      }, 950);
    };
    stepScan();
  }
  function stopAutoScan(onRender) {
    state.isScanning = false;
    if (state.scanTimer !== null) {
      clearTimeout(state.scanTimer);
      state.scanTimer = null;
    }
    onRender();
  }
  const STYLES = `
  :host {
    --bg: #0f1419;
    --surface: #16181c;
    --surface-2: #1e2228;
    --border: #2f3336;
    --text: #e7e9ea;
    --muted: #8b98a5;
    --primary: #1d9bf0;
    --primary-hover: #1a8cd8;
    --primary-text: #ffffff;
    --success: #00ba7c;
    --warn: #ffd400;
    --danger: #f4212e;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Hiragino Kaku Gothic ProN", sans-serif;
    color: var(--text);
    -webkit-font-smoothing: antialiased;
  }

  @media (prefers-color-scheme: light) {
    :host {
      --bg: #ffffff;
      --surface: #f7f9f9;
      --surface-2: #eff3f4;
      --border: #cfd9de;
      --text: #0f1419;
      --muted: #536471;
    }
  }

  * {
    box-sizing: border-box;
    -webkit-tap-highlight-color: transparent;
  }

  button, input, select {
    font-family: inherit;
    color: inherit;
    touch-action: manipulation;
  }

  /* Floating Action Button */
  .fab {
    pointer-events: auto;
    position: fixed;
    right: 16px;
    bottom: calc(74px + env(safe-area-inset-bottom, 0px));
    height: 48px;
    padding: 0 16px;
    border-radius: 9999px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    background: var(--primary);
    color: var(--primary-text);
    font-size: 14px;
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 8px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    cursor: pointer;
    transition: transform 0.12s ease, background 0.15s ease;
  }
  .fab:hover { background: var(--primary-hover); }
  .fab:active { transform: scale(0.96); }

  @media (min-width: 768px) {
    .fab {
      right: 24px;
      bottom: 24px;
    }
  }

  /* Fullscreen Mobile Modal (100dvh + Safe Area) */
  .overlay-backdrop {
    pointer-events: auto;
    position: fixed;
    inset: 0;
  }

  .overlay {
    pointer-events: auto;
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100vh;
    height: 100dvh;
    background: var(--bg);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .header {
    padding: calc(10px + env(safe-area-inset-top, 0px)) 16px 10px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-shrink: 0;
  }
  .header-title {
    font-size: 16px;
    font-weight: 800;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .badge {
    font-size: 11px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 9999px;
    background: var(--surface-2);
    color: var(--muted);
  }
  .close-btn {
    min-width: 40px;
    height: 36px;
    padding: 0 12px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: var(--bg);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  /* Mobile 3-Step Tabs */
  .tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  }
  .tab-btn {
    height: 44px;
    border: none;
    border-bottom: 3px solid transparent;
    background: transparent;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0 6px;
  }
  .tab-btn.active {
    color: var(--text);
    font-weight: 800;
    border-bottom-color: var(--primary);
  }

  /* Responsive Workspace Container */
  .workspace {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .pane {
    flex: 1;
    min-height: 0;
    display: none;
    flex-direction: column;
    overflow: hidden;
  }
  .pane.mobile-active {
    display: flex;
  }

  .pane-header {
    display: none;
    padding: 10px 14px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    font-size: 13px;
    font-weight: 800;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
  }

  .right-column {
    flex: 1;
    min-height: 0;
    display: none;
    flex-direction: column;
    overflow: hidden;
  }
  .right-column.mobile-active {
    display: flex;
  }

  /* Desktop 2-Pane Layout (>= 768px) */
  @media (min-width: 768px) {
    .overlay-backdrop {
      background: rgba(0, 0, 0, 0.58);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .overlay {
      position: relative;
      inset: auto;
      width: min(1060px, 95vw);
      height: min(820px, 90dvh);
      border-radius: 20px;
      border: 1px solid var(--border);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.48);
    }
    .header {
      padding: 12px 18px;
    }
    .tabs {
      display: none;
    }
    .workspace {
      display: grid;
      grid-template-columns: 1.25fr 1fr;
    }
    .pane {
      display: flex;
    }
    .pane-users {
      border-right: 1px solid var(--border);
    }
    .right-column {
      display: grid;
      grid-template-rows: 1fr 1.1fr;
    }
    .pane-lists {
      border-bottom: 1px solid var(--border);
    }
    .pane-header {
      display: flex;
    }
    .mobile-only-footer {
      display: none !important;
    }
  }

  /* Sub-toolbar */
  .toolbar {
    padding: 10px 14px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex-shrink: 0;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .row-between {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  /* iOS Safari 16px+ font-size prevents auto-zoom on focus */
  .input {
    width: 100%;
    height: 40px;
    padding: 0 12px;
    border-radius: 12px;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text);
    font-size: 16px;
    outline: none;
  }
  .input:focus {
    border-color: var(--primary);
  }

  .select {
    flex: 1;
    min-width: 0;
    height: 36px;
    padding: 0 10px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text);
    font-size: 16px;
    outline: none;
  }
  .select:focus {
    border-color: var(--primary);
  }

  .btn {
    height: 38px;
    padding: 0 14px;
    border-radius: 11px;
    border: 1px solid var(--border);
    background: var(--surface-2);
    color: var(--text);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
  }
  .btn:hover:not(:disabled) { filter: brightness(1.06); }
  .btn:active:not(:disabled) { opacity: 0.8; }
  .btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .btn-primary {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--primary-text);
  }
  .btn-danger {
    background: var(--danger);
    border-color: var(--danger);
    color: #fff;
  }
  .btn-sm {
    height: 34px;
    padding: 0 10px;
    font-size: 12px;
    border-radius: 9px;
  }

  .chips {
    display: flex;
    gap: 6px;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
  }
  .chips::-webkit-scrollbar { display: none; }
  .chip {
    height: 32px;
    padding: 0 12px;
    border-radius: 9999px;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    flex-shrink: 0;
    cursor: pointer;
  }
  .chip.active {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--primary-text);
  }

  /* Scrollable Body */
  .scroll-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
  }

  /* User & List Items */
  .user-item {
    padding: 11px 14px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: flex-start;
    gap: 12px;
    cursor: pointer;
    min-height: 62px;
  }
  .user-item:hover {
    background: var(--surface);
  }
  .user-item.selected {
    background: rgba(29, 155, 240, 0.12);
  }

  .checkbox-box {
    width: 22px;
    height: 22px;
    border-radius: 7px;
    border: 2px solid var(--border);
    background: var(--bg);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    font-weight: 900;
    flex-shrink: 0;
    margin-top: 4px;
  }
  .checkbox-box.checked {
    background: var(--primary);
    border-color: var(--primary);
    color: #fff;
  }

  .avatar {
    width: 38px;
    height: 38px;
    border-radius: 9999px;
    background: var(--surface-2);
    object-fit: cover;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 700;
    font-size: 13px;
    color: var(--muted);
  }

  .user-meta {
    flex: 1;
    min-width: 0;
  }
  .profile-link {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 15px;
    font-weight: 700;
    flex-shrink: 0;
    margin-top: 2px;
  }
  .profile-link:hover {
    border-color: var(--primary);
    color: var(--primary);
  }
  .profile-link:active {
    opacity: 0.75;
  }
  .user-name {
    font-size: 14px;
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .user-handle {
    font-size: 12px;
    color: var(--muted);
    margin-top: 1px;
  }
  .user-bio {
    font-size: 12px;
    color: var(--text);
    opacity: 0.85;
    margin-top: 4px;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    line-height: 1.4;
  }

  .list-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 5px;
  }
  .list-tag {
    font-size: 11px;
    padding: 1px 7px;
    border-radius: 6px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
    max-width: 150px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .list-card {
    margin: 8px 14px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid var(--border);
    background: var(--surface);
    display: flex;
    align-items: center;
    gap: 12px;
    cursor: pointer;
  }
  .list-card.selected {
    border-color: var(--primary);
    background: rgba(29, 155, 240, 0.12);
  }

  /* Execute Panel Cards */
  .panel-card {
    margin: 10px 14px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid var(--border);
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .stat-row {
    display: flex;
    justify-content: space-between;
    font-size: 13px;
  }
  .stat-label { color: var(--muted); }
  .stat-val { font-weight: 700; }

  .progress-track {
    width: 100%;
    height: 8px;
    border-radius: 9999px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .progress-fill {
    height: 100%;
    background: var(--primary);
    transition: width 0.25s ease;
  }

  .log-box {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 10px;
    max-height: 180px;
    overflow-y: auto;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    line-height: 1.5;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .log-success { color: var(--success); }
  .log-error { color: var(--danger); }
  .log-warn { color: var(--warn); }
  .log-info { color: var(--muted); }

  .notice {
    margin: 10px 14px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--border);
    background: var(--surface-2);
    font-size: 13px;
    line-height: 1.5;
  }
  .notice-error {
    border-color: var(--danger);
    color: var(--danger);
  }

  .empty-state {
    padding: 28px 18px;
    text-align: center;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.6;
  }

  /* Footer */
  .footer {
    padding: 10px 14px calc(12px + env(safe-area-inset-bottom, 0px));
    background: var(--surface);
    border-top: 1px solid var(--border);
    display: flex;
    align-items: center;
    gap: 10px;
    flex-shrink: 0;
  }
  .footer .btn-main {
    flex: 1;
    height: 44px;
    font-size: 14px;
  }
  .footer .btn-back {
    height: 44px;
    padding: 0 14px;
  }

  /* Scanning Floating Banner */
  .scan-banner {
    pointer-events: auto;
    position: fixed;
    top: calc(12px + env(safe-area-inset-top, 0px));
    left: 12px;
    right: 12px;
    max-width: 520px;
    margin: 0 auto;
    padding: 12px 14px;
    border-radius: 16px;
    border: 1px solid var(--primary);
    background: var(--surface);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  /* FAB Group on Profile Pages */
  .fab-group {
    pointer-events: auto;
    position: fixed;
    right: 16px;
    bottom: calc(74px + env(safe-area-inset-bottom, 0px));
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .fab-group .fab {
    position: static;
    right: auto;
    bottom: auto;
  }
  .fab-secondary {
    pointer-events: auto;
    width: 48px;
    height: 48px;
    border-radius: 9999px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font-size: 18px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
    cursor: pointer;
  }
  .fab-secondary:active { transform: scale(0.95); }

  @media (min-width: 768px) {
    .fab-group {
      right: 24px;
      bottom: 24px;
    }
  }

  /* Quick Profile List Add/Remove Sheet (Mobile bottom sheet / Desktop floating card) */
  .quick-backdrop {
    pointer-events: auto;
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.45);
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }
  .quick-sheet {
    width: 100%;
    max-width: 520px;
    max-height: 78dvh;
    background: var(--bg);
    border-top: 1px solid var(--border);
    border-radius: 22px 22px 0 0;
    box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.45);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }

  @media (min-width: 768px) {
    .quick-backdrop {
      align-items: flex-end;
      justify-content: flex-end;
      padding: 24px;
      background: rgba(0, 0, 0, 0.25);
    }
    .quick-sheet {
      width: 380px;
      max-height: min(600px, 82dvh);
      border: 1px solid var(--border);
      border-radius: 18px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45);
      padding-bottom: 0;
    }
  }

  .quick-toast {
    padding: 8px 14px;
    font-size: 12px;
    font-weight: 600;
    border-top: 1px solid var(--border);
    background: var(--surface);
    flex-shrink: 0;
  }

  input[type="range"] {
    width: 100%;
    height: 28px;
    accent-color: var(--primary);
  }
`;
  let shadow;
  let root;
  let lastObservedPathname = location.pathname;
  function mountUI() {
    const host = document.createElement("div");
    host.id = "x-list-studio-host";
    host.style.cssText = "position:fixed;z-index:2147483640;inset:0;pointer-events:none;";
    document.documentElement.appendChild(host);
    shadow = host.attachShadow({ mode: "open" });
    const styleEl = document.createElement("style");
    styleEl.textContent = STYLES;
    shadow.appendChild(styleEl);
    root = document.createElement("div");
    shadow.appendChild(root);
    const checkUrlChange = () => {
      if (location.pathname === lastObservedPathname) return;
      lastObservedPathname = location.pathname;
      if (state.quickOpen) {
        state.quickOpen = false;
        state.quickToast = null;
      }
      if (!state.isOpen && !state.isScanning) {
        render();
      }
    };
    window.addEventListener("popstate", checkUrlChange);
    window.setInterval(checkUrlChange, 600);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.quickOpen) {
        state.quickOpen = false;
        render();
      }
    });
    render();
  }
  function setBodyScrollLock(locked) {
    document.documentElement.style.overflow = locked ? "hidden" : "";
    document.body.style.overflow = locked ? "hidden" : "";
  }
  function buildUserListHtml(filteredUsers) {
    const hint = !isOnFollowingPage() && state.users.size === 0 ? `<div class="notice">
          <strong>ヒント:</strong> ご自身のプロフィールから「<strong>フォロー中</strong>」ページ（<code>/following</code>）を開いて「画面を取込」または「自動スクロール収集」を押してください。
        </div>` : "";
    if (filteredUsers.length === 0) {
      return hint + `<div class="empty-state">
        ${state.users.size === 0 ? "まだフォロー一覧が読み込まれていません。<br>上の「画面を取込」または「↓ 自動スクロール収集」をタップしてください。" : "絞り込み条件に一致するアカウントがありません。"}
      </div>`;
    }
    return hint + filteredUsers.map((u) => {
      const checked = state.selectedUsers.has(u.key);
      const memberLists = getUserListNames(u.key);
      const listTagsHtml = memberLists.length > 0 ? `<div class="list-tags">
                ${memberLists.slice(0, 2).map((n) => `<span class="list-tag">📌 ${escapeHtml(n)}</span>`).join("")}
                ${memberLists.length > 2 ? `<span class="list-tag">+${memberLists.length - 2}</span>` : ""}
              </div>` : "";
      return `
          <div class="user-item ${checked ? "selected" : ""}" data-user-key="${escapeHtml(u.key)}">
            <div class="checkbox-box ${checked ? "checked" : ""}">${checked ? "✓" : ""}</div>
            ${u.avatar ? `<img class="avatar" src="${escapeHtml(u.avatar)}" alt="" loading="lazy" />` : `<div class="avatar">${escapeHtml(u.handle.slice(0, 2).toUpperCase())}</div>`}
            <div class="user-meta">
              <div class="user-name">
                <span>${escapeHtml(u.name)}</span>
                ${u.verified ? '<span style="color:var(--primary);">✔</span>' : ""}
              </div>
              <div class="user-handle">@${escapeHtml(u.handle)}${u.mutual ? " · 相互フォロー" : ""}</div>
              ${u.bio ? `<div class="user-bio">${escapeHtml(u.bio)}</div>` : ""}
              ${listTagsHtml}
            </div>
            <a
              class="profile-link"
              href="https://x.com/${encodeURIComponent(u.handle)}"
              target="_blank"
              rel="noopener noreferrer"
              title="プロフィールを新しいタブで開く"
              aria-label="@${escapeHtml(u.handle)} のプロフィールを開く"
            >↗</a>
          </div>
        `;
    }).join("");
  }
  function buildListCardsHtml(filteredLists) {
    const err = state.listError ? `<div class="notice notice-error">${escapeHtml(state.listError)}</div>` : "";
    if (state.isLoadingLists) {
      return err + `<div class="empty-state">自分のリスト一覧を取得しています...</div>`;
    }
    if (filteredLists.length === 0) {
      return err + `<div class="empty-state">表示できるリストがありません。「↻ リスト再取得」または「＋ URL/IDで手動追加」をお試しください。</div>`;
    }
    return err + filteredLists.map((l) => {
      const checked = state.selectedLists.has(String(l.id));
      return `
          <div class="list-card ${checked ? "selected" : ""}" data-list-id="${escapeHtml(l.id)}">
            <div class="checkbox-box ${checked ? "checked" : ""}" style="margin-top:0;">${checked ? "✓" : ""}</div>
            <div class="user-meta">
              <div class="user-name">${l.isPrivate ? "🔒 " : ""}${escapeHtml(l.name)}</div>
              <div class="user-handle">
                ID: ${escapeHtml(l.id)}${l.manual ? " · 手動追加" : ` · 現在 ${l.count} メンバー`}
              </div>
            </div>
          </div>
        `;
    }).join("");
  }
  function updateSummaryAndCountsInPlace() {
    const totalJobs = state.selectedUsers.size * state.selectedLists.size;
    const batchJobs = Math.min(totalJobs, MAX_BATCH_JOBS);
    const estSeconds = batchJobs * state.delaySec;
    const setText = (id, text) => {
      const el = shadow.getElementById(id);
      if (el) el.textContent = text;
    };
    setText("tab-user-btn", `① ユーザー (${state.selectedUsers.size})`);
    setText("tab-list-btn", `② リスト (${state.selectedLists.size})`);
    setText("pane-user-count", `${state.selectedUsers.size}人選択`);
    setText("pane-list-count", `${state.selectedLists.size}リスト選択`);
    setText("chip-selected-btn", `選択中 (${state.selectedUsers.size})`);
    setText("footer-next-step2", `次へ：リスト選択 (${state.selectedUsers.size}人選択中) →`);
    setText("footer-next-step3", `次へ：実行確認 (${state.selectedLists.size}リスト) →`);
    setText("stat-selected-users", `${state.selectedUsers.size} 人`);
    setText("stat-selected-lists", `${state.selectedLists.size} リスト`);
    setText(
      "stat-batch-jobs",
      `${batchJobs} 件${totalJobs > MAX_BATCH_JOBS ? ` / 全 ${totalJobs} 件` : ""}`
    );
    setText(
      "stat-est-time",
      `約 ${estSeconds < 60 ? `${estSeconds} 秒` : `${Math.ceil(estSeconds / 60)} 分`}`
    );
    const capNotice = shadow.getElementById("stat-cap-notice");
    if (capNotice) {
      if (totalJobs > MAX_BATCH_JOBS) {
        capNotice.style.display = "block";
        capNotice.textContent = `※ アカウント保護のため1回の上限は ${MAX_BATCH_JOBS} 件です。完了したユーザーは自動で選択解除されるため、残り ${totalJobs - MAX_BATCH_JOBS} 件は時間をおいてそのまま再実行できます。`;
      } else {
        capNotice.style.display = "none";
      }
    }
    const startBtn = shadow.getElementById("btn-start-exec");
    if (startBtn && !state.isRunning) {
      startBtn.disabled = batchJobs === 0;
      startBtn.textContent = totalJobs > MAX_BATCH_JOBS ? `上限 ${MAX_BATCH_JOBS}件で一括登録を開始 (全${totalJobs}件中)` : `安全モードで一括登録を開始 (${batchJobs}件)`;
    }
  }
  function updateUserListInPlace(preserveScroll = false) {
    const listEl = shadow.getElementById("user-scroll-list");
    if (!listEl) return;
    const prevScrollTop = listEl.scrollTop;
    const filteredUsers = getFilteredUsers();
    listEl.innerHTML = buildUserListHtml(filteredUsers);
    if (preserveScroll) listEl.scrollTop = prevScrollTop;
    const countEl = shadow.getElementById("user-shown-count");
    if (countEl) countEl.textContent = `表示中: ${filteredUsers.length}人`;
    updateSummaryAndCountsInPlace();
    bindUserRowClicks();
  }
  function updateListCardsInPlace(preserveScroll = false) {
    const listEl = shadow.getElementById("list-scroll-body");
    if (!listEl) return;
    const prevScrollTop = listEl.scrollTop;
    const filteredLists = getFilteredLists();
    listEl.innerHTML = buildListCardsHtml(filteredLists);
    if (preserveScroll) listEl.scrollTop = prevScrollTop;
    updateSummaryAndCountsInPlace();
    bindListCardClicks();
  }
  function bindUserRowClicks() {
    shadow.querySelectorAll("[data-user-key]").forEach((row) => {
      row.onclick = (e) => {
        var _a;
        if ((_a = e.target) == null ? void 0 : _a.closest(".profile-link")) return;
        const key = row.dataset.userKey;
        if (!key) return;
        if (state.selectedUsers.has(key)) state.selectedUsers.delete(key);
        else state.selectedUsers.add(key);
        updateUserListInPlace(true);
      };
    });
  }
  function bindListCardClicks() {
    shadow.querySelectorAll("[data-list-id]").forEach((card) => {
      card.onclick = () => {
        const id = String(card.dataset.listId || "");
        if (!id) return;
        if (state.selectedLists.has(id)) state.selectedLists.delete(id);
        else state.selectedLists.add(id);
        updateListCardsInPlace(true);
      };
    });
  }
  function getQuickFilteredLists() {
    const q = state.quickListQuery.trim().toLowerCase();
    if (!q) return state.lists;
    return state.lists.filter((l) => l.name.toLowerCase().includes(q) || String(l.id).includes(q));
  }
  function buildQuickListHtml(targetHandle) {
    const key = targetHandle.toLowerCase();
    const lists = getQuickFilteredLists();
    const err = state.listError ? `<div class="notice notice-error">${escapeHtml(state.listError)}</div>` : "";
    if (state.isLoadingLists) {
      return err + `<div class="empty-state">リスト一覧を読み込んでいます...</div>`;
    }
    if (lists.length === 0) {
      return err + `<div class="empty-state">表示できるリストがありません。「↻ 同期」を押すか、一括スタジオからリストを手動追加してください。</div>`;
    }
    return err + lists.map((l) => {
      const id = String(l.id);
      const members = state.listMembers.get(id);
      const isMember = Boolean(members && members.has(key));
      const isBusy = state.quickBusyListIds.has(id);
      return `
          <div class="list-card ${isMember ? "selected" : ""}" data-quick-list-id="${escapeHtml(id)}" style="opacity:${isBusy ? "0.6" : "1"};">
            <div class="checkbox-box ${isMember ? "checked" : ""}" style="margin-top:0;">${isBusy ? "…" : isMember ? "✓" : ""}</div>
            <div class="user-meta">
              <div class="user-name">${l.isPrivate ? "🔒 " : ""}${escapeHtml(l.name)}</div>
              <div class="user-handle">
                ${isBusy ? "処理中..." : isMember ? "登録済み（タップで削除）" : "未登録（タップで追加）"}
              </div>
            </div>
          </div>
        `;
    }).join("");
  }
  function updateQuickListsInPlace(preserveScroll = false) {
    const targetHandle = state.quickTargetHandle;
    const bodyEl = shadow.getElementById("quick-list-body");
    if (!bodyEl || !targetHandle) return;
    const prevTop = bodyEl.scrollTop;
    bodyEl.innerHTML = buildQuickListHtml(targetHandle);
    if (preserveScroll) bodyEl.scrollTop = prevTop;
    const toastEl = shadow.getElementById("quick-toast");
    if (toastEl) {
      if (state.quickToast) {
        toastEl.style.display = "block";
        toastEl.className = `quick-toast log-${state.quickToast.type}`;
        toastEl.textContent = state.quickToast.text;
      } else {
        toastEl.style.display = "none";
      }
    }
    bindQuickListRowClicks();
  }
  async function handleQuickToggleList(listId) {
    const handle = state.quickTargetHandle;
    if (!handle || state.quickBusyListIds.has(listId)) return;
    const key = handle.toLowerCase();
    const listObj = state.lists.find((l) => String(l.id) === listId);
    const listName = listObj ? listObj.name : listId;
    const existing = state.listMembers.get(listId);
    const currentlyIn = Boolean(existing && existing.has(key));
    state.quickBusyListIds.add(listId);
    state.quickToast = {
      text: currentlyIn ? `「${listName}」から削除中...` : `「${listName}」へ追加中...`,
      type: "info"
    };
    updateQuickListsInPlace(true);
    const result = currentlyIn ? await removeMemberFromList(listId, handle) : await addMemberToList(listId, handle);
    state.quickBusyListIds.delete(listId);
    if (result.ok) {
      if (currentlyIn) {
        unmarkUserAsListed(listId, key);
        state.quickToast = { text: `− @${handle} を「${listName}」から削除しました`, type: "warn" };
      } else {
        markUserAsListed(listId, key);
        state.quickToast = { text: `✓ @${handle} を「${listName}」に追加しました`, type: "success" };
      }
    } else {
      state.quickToast = {
        text: `✕ 失敗 (${listName}): ${result.message || "不明なエラー"}`,
        type: "error"
      };
    }
    updateQuickListsInPlace(true);
  }
  function bindQuickListRowClicks() {
    shadow.querySelectorAll("[data-quick-list-id]").forEach((card) => {
      card.onclick = () => {
        const id = String(card.dataset.quickListId || "");
        if (id) handleQuickToggleList(id);
      };
    });
  }
  function render() {
    if (state.isScanning) {
      setBodyScrollLock(false);
      root.innerHTML = `
      <div class="scan-banner">
        <div style="min-width:0;">
          <div style="font-size:13px; font-weight:800;">↓ フォロー自動収集中...</div>
          <div style="font-size:12px; color:var(--muted);">現在 <strong>${state.users.size}人</strong> 取得済み（末尾で自動停止）</div>
        </div>
        <button class="btn btn-danger btn-sm" id="btn-stop-scan-banner">■ 停止して戻る</button>
      </div>
    `;
      const stopBtn = root.querySelector("#btn-stop-scan-banner");
      if (stopBtn) stopBtn.onclick = () => stopAutoScan(render);
      return;
    }
    if (state.quickOpen && state.quickTargetHandle) {
      setBodyScrollLock(false);
      const handle = state.quickTargetHandle;
      root.innerHTML = `
      <div class="quick-backdrop" id="quick-backdrop">
        <div class="quick-sheet" role="dialog" aria-modal="true" aria-label="クイックリスト管理">
          <div class="header" style="padding-top:12px;">
            <div class="header-title" style="min-width:0;">
              <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">＋ @${escapeHtml(handle)}</span>
              <span class="badge">追加/削除</span>
            </div>
            <div class="row">
              <button class="btn btn-sm" id="btn-quick-sync" ${state.memberSyncStatus === "loading" ? "disabled" : ""}>
                ${state.memberSyncStatus === "loading" ? "同期中..." : "↻ 同期"}
              </button>
              <button class="close-btn" id="btn-quick-close">閉じる</button>
            </div>
          </div>

          <div class="toolbar">
            <input
              id="input-quick-list-search"
              class="input"
              type="search"
              autocapitalize="none"
              autocorrect="off"
              autocomplete="off"
              spellcheck="false"
              value="${escapeHtml(state.quickListQuery)}"
              placeholder="リスト名で絞り込み..."
            />
            ${state.memberSyncText ? `<div style="font-size:11px; color:${state.memberSyncStatus === "error" ? "var(--danger)" : "var(--muted)"};">${escapeHtml(state.memberSyncText)}</div>` : ""}
          </div>

          <div class="scroll-body" id="quick-list-body">
            ${buildQuickListHtml(handle)}
          </div>

          <div id="quick-toast" class="quick-toast ${state.quickToast ? `log-${state.quickToast.type}` : ""}" style="display:${state.quickToast ? "block" : "none"};">
            ${state.quickToast ? escapeHtml(state.quickToast.text) : ""}
          </div>
        </div>
      </div>
    `;
      const backdrop = shadow.getElementById("quick-backdrop");
      if (backdrop) {
        backdrop.onclick = (e) => {
          if (e.target === backdrop) {
            state.quickOpen = false;
            render();
          }
        };
      }
      const closeBtn = shadow.getElementById("btn-quick-close");
      if (closeBtn) {
        closeBtn.onclick = () => {
          state.quickOpen = false;
          render();
        };
      }
      const syncBtn = shadow.getElementById("btn-quick-sync");
      if (syncBtn) {
        syncBtn.onclick = () => {
          syncAllListMembers(true, render, () => updateQuickListsInPlace(true));
        };
      }
      const quickSearch = shadow.getElementById("input-quick-list-search");
      if (quickSearch) {
        quickSearch.oninput = (e) => {
          state.quickListQuery = e.target.value;
          updateQuickListsInPlace(false);
        };
      }
      bindQuickListRowClicks();
      return;
    }
    if (!state.isOpen) {
      setBodyScrollLock(false);
      const profileHandle = getProfileHandleFromUrl();
      if (profileHandle) {
        root.innerHTML = `
        <div class="fab-group">
          <button class="fab-secondary" id="fab-open" title="一括管理スタジオを開く" aria-label="一括管理スタジオを開く">📋</button>
          <button class="fab" id="fab-quick-profile" aria-label="@${escapeHtml(profileHandle)} をリストへ追加・削除">
            <span>＋</span>
            <span>@${escapeHtml(profileHandle)} をリストへ</span>
          </button>
        </div>
      `;
        const quickBtn = root.querySelector("#fab-quick-profile");
        if (quickBtn) {
          quickBtn.onclick = () => {
            state.quickTargetHandle = profileHandle;
            state.quickOpen = true;
            state.quickToast = null;
            render();
            if (state.lists.length === 0 && !state.isLoadingLists) {
              syncAllListMembers(false, render, () => updateQuickListsInPlace(true));
            } else if (state.memberSyncStatus === "idle") {
              syncAllListMembers(false, render, () => updateQuickListsInPlace(true));
            }
          };
        }
      } else {
        root.innerHTML = `
        <button class="fab" id="fab-open" aria-label="リスト一括登録を開く">
          <span>📋</span>
          <span>リスト登録${state.selectedUsers.size > 0 ? ` (${state.selectedUsers.size})` : ""}</span>
        </button>
      `;
      }
      const fab = root.querySelector("#fab-open");
      if (fab) {
        fab.onclick = () => {
          state.isOpen = true;
          scanVisibleUserCells();
          if (state.lists.length === 0 && !state.isLoadingLists) {
            fetchOwnedLists(render);
          }
          render();
        };
      }
      return;
    }
    setBodyScrollLock(true);
    const filteredUsers = getFilteredUsers();
    const filteredLists = getFilteredLists();
    const totalJobs = state.selectedUsers.size * state.selectedLists.size;
    const batchJobs = Math.min(totalJobs, MAX_BATCH_JOBS);
    const estSeconds = batchJobs * state.delaySec;
    const pct = state.progress.total > 0 ? Math.round(state.progress.done / state.progress.total * 100) : 0;
    const execFooterButtons = state.isRunning ? `
      <button class="btn btn-back" id="btn-pause-resume">${state.isPaused ? "▶ 再開" : "⏸ 一時停止"}</button>
      <button class="btn btn-danger btn-main" id="btn-abort">■ 中断する</button>
    ` : `
      <button class="btn btn-back mobile-only-footer" data-go-step="2">← 戻る</button>
      <button class="btn btn-primary btn-main" id="btn-start-exec" ${batchJobs === 0 ? "disabled" : ""}>
        ${totalJobs > MAX_BATCH_JOBS ? `上限 ${MAX_BATCH_JOBS}件で一括登録を開始 (全${totalJobs}件中)` : `安全モードで一括登録を開始 (${batchJobs}件)`}
      </button>
    `;
    root.innerHTML = `
    <div class="overlay-backdrop">
      <div class="overlay" role="dialog" aria-modal="true" aria-label="List Studio for X">
        <div class="header">
          <div class="header-title">
            <span>📋 List Studio for X</span>
            <span class="badge">v2.1.1</span>
          </div>
          <button class="close-btn" id="btn-close-modal">閉じる</button>
        </div>

        <div class="tabs">
          <button class="tab-btn ${state.step === 1 ? "active" : ""}" id="tab-user-btn" data-go-step="1">① ユーザー (${state.selectedUsers.size})</button>
          <button class="tab-btn ${state.step === 2 ? "active" : ""}" id="tab-list-btn" data-go-step="2">② リスト (${state.selectedLists.size})</button>
          <button class="tab-btn ${state.step === 3 ? "active" : ""}" data-go-step="3">③ 実行</button>
        </div>

        <div class="workspace">
          <!-- LEFT PANE (Mobile Step 1): Users -->
          <section class="pane pane-users ${state.step === 1 ? "mobile-active" : ""}">
            <div class="pane-header">
              <span>① フォロー一覧・絞り込み</span>
              <span class="badge" id="pane-user-count">${state.selectedUsers.size}人選択</span>
            </div>

            <div class="toolbar">
              <div class="row-between">
                <div class="row" style="flex:1; min-width:0;">
                  <button class="btn btn-sm" id="btn-scan-now">画面を取込</button>
                  <button class="btn btn-sm btn-primary" id="btn-auto-scan">↓ 自動スクロール収集</button>
                </div>
                <span class="badge">${state.users.size}人取得済</span>
              </div>

              <input
                id="input-user-search"
                class="input"
                type="search"
                autocapitalize="none"
                autocorrect="off"
                autocomplete="off"
                spellcheck="false"
                value="${escapeHtml(state.userQuery)}"
                placeholder="名前・@ID・プロフィールで絞り込み..."
              />

              <div class="row">
                <select id="select-exclude-list" class="select" aria-label="登録済みユーザーの除外">
                  <option value="" ${state.excludeListId === "" ? "selected" : ""}>登録済み除外: なし</option>
                  <option value="__ALL__" ${state.excludeListId === "__ALL__" ? "selected" : ""}>いずれかのリストに登録済みを除外（未登録のみ）</option>
                  ${state.lists.map(
    (l) => `
                    <option value="${escapeHtml(l.id)}" ${state.excludeListId === String(l.id) ? "selected" : ""}>
                      「${escapeHtml(l.name)}」登録済みを除外
                    </option>
                  `
  ).join("")}
                </select>
                <button class="btn btn-sm" id="btn-sync-members" ${state.memberSyncStatus === "loading" ? "disabled" : ""}>
                  ${state.memberSyncStatus === "loading" ? "同期中..." : "↻ 登録済同期"}
                </button>
              </div>
              ${state.memberSyncText ? `<div style="font-size:11px; color:${state.memberSyncStatus === "error" ? "var(--danger)" : "var(--muted)"};">${escapeHtml(state.memberSyncText)}</div>` : ""}

              <div class="row-between">
                <div class="chips">
                  ${[
    ["all", "すべて"],
    ["unlisted", "未登録のみ"],
    ["mutual", "相互"],
    ["verified", "認証済"],
    ["selected", `選択中 (${state.selectedUsers.size})`]
  ].map(
    ([k, label]) => `
                    <button class="chip ${state.userFilter === k ? "active" : ""}" data-ufilter="${k}" ${k === "selected" ? 'id="chip-selected-btn"' : ""}>${label}</button>
                  `
  ).join("")}
                </div>
              </div>

              <div class="row-between" style="font-size:12px;">
                <span id="user-shown-count" style="color:var(--muted);">表示中: ${filteredUsers.length}人</span>
                <div class="row">
                  <button class="btn btn-sm" id="btn-select-shown">表示中を全選択</button>
                  <button class="btn btn-sm" id="btn-clear-users">選択解除</button>
                </div>
              </div>
            </div>

            <div class="scroll-body" id="user-scroll-list">
              ${buildUserListHtml(filteredUsers)}
            </div>

            <div class="footer mobile-only-footer">
              <button class="btn btn-primary btn-main" id="footer-next-step2" data-go-step="2">
                次へ：リスト選択 (${state.selectedUsers.size}人選択中) →
              </button>
            </div>
          </section>

          <!-- RIGHT COLUMN (Desktop 2-Pane / Mobile Step 2 & 3) -->
          <div class="right-column ${state.step !== 1 ? "mobile-active" : ""}">
            <!-- Step 2: Lists -->
            <section class="pane pane-lists ${state.step === 2 ? "mobile-active" : ""}">
              <div class="pane-header">
                <span>② 登録先リスト（複数選択可）</span>
                <span class="badge" id="pane-list-count">${state.selectedLists.size}リスト選択</span>
              </div>

              <div class="toolbar">
                <div class="row">
                  <input
                    id="input-list-search"
                    class="input"
                    type="search"
                    autocapitalize="none"
                    autocorrect="off"
                    autocomplete="off"
                    spellcheck="false"
                    value="${escapeHtml(state.listQuery)}"
                    placeholder="登録先リストを検索（複数選択可）..."
                  />
                </div>
                <div class="row-between">
                  <button class="btn btn-sm" id="btn-reload-lists" ${state.isLoadingLists ? "disabled" : ""}>
                    ${state.isLoadingLists ? "読込中..." : "↻ リスト再取得"}
                  </button>
                  <button class="btn btn-sm" id="btn-toggle-manual">
                    ${state.showManualAdd ? "閉じる" : "＋ URL/IDで手動追加"}
                  </button>
                </div>
                ${state.showManualAdd ? `
                  <div style="display:flex; flex-direction:column; gap:6px; padding-top:4px;">
                    <input id="input-manual-id" class="input" type="text" autocapitalize="none" autocorrect="off" value="${escapeHtml(state.manualListInput)}"
                      placeholder="リストURL (x.com/i/lists/123...) または数字ID" />
                    <div class="row">
                      <input id="input-manual-name" class="input" type="text" value="${escapeHtml(state.manualListName)}"
                        placeholder="表示名（任意）" />
                      <button class="btn btn-primary" id="btn-add-manual-list">追加</button>
                    </div>
                  </div>
                ` : ""}
              </div>

              <div class="scroll-body" id="list-scroll-body">
                ${buildListCardsHtml(filteredLists)}
              </div>

              <div class="footer mobile-only-footer">
                <button class="btn btn-back" data-go-step="1">← 戻る</button>
                <button class="btn btn-primary btn-main" id="footer-next-step3" data-go-step="3">
                  次へ：実行確認 (${state.selectedLists.size}リスト) →
                </button>
              </div>
            </section>

            <!-- Step 3: Execute -->
            <section class="pane pane-exec ${state.step === 3 ? "mobile-active" : ""}">
              <div class="pane-header">
                <span>③ 安全実行・ログ</span>
                <span class="badge">上限 ${MAX_BATCH_JOBS}件 / 回</span>
              </div>

              <div class="scroll-body">
                <div class="panel-card">
                  <div class="stat-row">
                    <span class="stat-label">選択したユーザー</span>
                    <span class="stat-val" id="stat-selected-users">${state.selectedUsers.size} 人</span>
                  </div>
                  <div class="stat-row">
                    <span class="stat-label">登録先リスト</span>
                    <span class="stat-val" id="stat-selected-lists">${state.selectedLists.size} リスト</span>
                  </div>
                  <div class="stat-row">
                    <span class="stat-label">今回の実行件数（上限 ${MAX_BATCH_JOBS}件）</span>
                    <span class="stat-val" id="stat-batch-jobs">${batchJobs} 件${totalJobs > MAX_BATCH_JOBS ? ` / 全 ${totalJobs} 件` : ""}</span>
                  </div>
                  <div class="stat-row">
                    <span class="stat-label">推定所要時間</span>
                    <span class="stat-val" id="stat-est-time">約 ${estSeconds < 60 ? `${estSeconds} 秒` : `${Math.ceil(estSeconds / 60)} 分`}</span>
                  </div>
                  <div id="stat-cap-notice" style="display:${totalJobs > MAX_BATCH_JOBS ? "block" : "none"}; font-size:12px; color:var(--warn); line-height:1.4;">
                    ※ アカウント保護のため1回の上限は ${MAX_BATCH_JOBS} 件です。完了したユーザーは自動で選択解除されるため、残り ${Math.max(0, totalJobs - MAX_BATCH_JOBS)} 件は時間をおいてそのまま再実行できます。
                  </div>
                </div>

                <div class="panel-card">
                  <div class="row-between">
                    <span style="font-size:13px; font-weight:700;">安全待機間隔（レート制限対策）</span>
                    <span id="delay-readout" style="font-size:14px; font-weight:800; color:var(--primary);">${state.delaySec}.0 秒 / 件</span>
                  </div>
                  <input id="input-delay" type="range" min="1" max="15" step="1" value="${state.delaySec}" ${state.isRunning ? "disabled" : ""} />
                  <label class="row" style="font-size:13px; color:var(--muted); cursor:pointer;">
                    <input id="input-jitter" type="checkbox" ${state.jitter ? "checked" : ""} ${state.isRunning ? "disabled" : ""} style="width:18px; height:18px;" />
                    <span>ランダム揺らぎ（±0.5秒）を加えてより安全に実行</span>
                  </label>
                </div>

                <div class="panel-card">
                  <div class="row-between" style="font-size:13px;">
                    <strong>進捗・実行ログ</strong>
                    <span style="font-family:monospace;">${state.progress.done}/${state.progress.total} (${pct}%)</span>
                  </div>
                  <div class="progress-track">
                    <div class="progress-fill" style="width:${pct}%;"></div>
                  </div>
                  ${state.progress.total > 0 ? `<div class="row" style="font-size:12px;">
                          <span class="log-success">成功: ${state.progress.success}</span>
                          <span class="log-error">失敗: ${state.progress.failed}</span>
                        </div>` : ""}
                  <div class="log-box" id="log-box">
                    ${state.logs.length === 0 ? '<div class="log-info">待機中: 下の「一括登録を開始」を押すと処理が始まります。</div>' : state.logs.map((l) => `<div class="log-${l.type}">[${l.time}] ${escapeHtml(l.message)}</div>`).join("")}
                  </div>
                </div>
              </div>

              <div class="footer">
                ${execFooterButtons}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  `;
    bindEvents();
  }
  function bindEvents() {
    const closeBtn = shadow.getElementById("btn-close-modal");
    if (closeBtn) {
      closeBtn.onclick = () => {
        if (state.isScanning) stopAutoScan(render);
        state.isOpen = false;
        render();
      };
    }
    shadow.querySelectorAll("[data-go-step]").forEach((el) => {
      el.onclick = () => {
        const nextStep = Number(el.dataset.goStep);
        if (nextStep === 2 && state.lists.length === 0 && !state.isLoadingLists) {
          fetchOwnedLists(render);
        }
        state.step = nextStep;
        render();
      };
    });
    const scanNowBtn = shadow.getElementById("btn-scan-now");
    if (scanNowBtn) {
      scanNowBtn.onclick = () => {
        scanVisibleUserCells();
        render();
      };
    }
    const autoScanBtn = shadow.getElementById("btn-auto-scan");
    if (autoScanBtn) {
      autoScanBtn.onclick = () => {
        if (state.isScanning) stopAutoScan(render);
        else startAutoScan(render);
      };
    }
    const userSearch = shadow.getElementById("input-user-search");
    if (userSearch) {
      userSearch.oninput = (e) => {
        state.userQuery = e.target.value;
        updateUserListInPlace(false);
      };
    }
    const excludeSelect = shadow.getElementById("select-exclude-list");
    if (excludeSelect) {
      excludeSelect.onchange = (e) => {
        state.excludeListId = e.target.value;
        if (state.excludeListId === "__ALL__") {
          syncAllListMembers(false, render, () => updateUserListInPlace(false));
        } else if (state.excludeListId) {
          syncSingleListMembers(state.excludeListId, false, render, () => updateUserListInPlace(false));
        } else {
          updateUserListInPlace(false);
        }
      };
    }
    const syncMembersBtn = shadow.getElementById("btn-sync-members");
    if (syncMembersBtn) {
      syncMembersBtn.onclick = () => {
        if (state.excludeListId && state.excludeListId !== "__ALL__") {
          syncSingleListMembers(state.excludeListId, true, render, () => updateUserListInPlace(false));
        } else {
          syncAllListMembers(true, render, () => updateUserListInPlace(false));
        }
      };
    }
    shadow.querySelectorAll("[data-ufilter]").forEach((btn) => {
      btn.onclick = () => {
        state.userFilter = btn.dataset.ufilter || "all";
        shadow.querySelectorAll("[data-ufilter]").forEach((b) => {
          b.classList.toggle("active", b.dataset.ufilter === state.userFilter);
        });
        if (state.userFilter === "unlisted") {
          syncAllListMembers(false, render, () => updateUserListInPlace(false));
        } else {
          updateUserListInPlace(false);
        }
      };
    });
    const selectShownBtn = shadow.getElementById("btn-select-shown");
    if (selectShownBtn) {
      selectShownBtn.onclick = () => {
        getFilteredUsers().forEach((u) => state.selectedUsers.add(u.key));
        updateUserListInPlace(true);
      };
    }
    const clearUsersBtn = shadow.getElementById("btn-clear-users");
    if (clearUsersBtn) {
      clearUsersBtn.onclick = () => {
        state.selectedUsers.clear();
        updateUserListInPlace(true);
      };
    }
    bindUserRowClicks();
    const listSearch = shadow.getElementById("input-list-search");
    if (listSearch) {
      listSearch.oninput = (e) => {
        state.listQuery = e.target.value;
        updateListCardsInPlace(false);
      };
    }
    const reloadListsBtn = shadow.getElementById("btn-reload-lists");
    if (reloadListsBtn) {
      reloadListsBtn.onclick = () => fetchOwnedLists(render);
    }
    const toggleManualBtn = shadow.getElementById("btn-toggle-manual");
    if (toggleManualBtn) {
      toggleManualBtn.onclick = () => {
        state.showManualAdd = !state.showManualAdd;
        render();
      };
    }
    const manualIdInput = shadow.getElementById("input-manual-id");
    if (manualIdInput) {
      manualIdInput.oninput = (e) => {
        state.manualListInput = e.target.value;
      };
    }
    const manualNameInput = shadow.getElementById("input-manual-name");
    if (manualNameInput) {
      manualNameInput.oninput = (e) => {
        state.manualListName = e.target.value;
      };
    }
    const addManualBtn = shadow.getElementById("btn-add-manual-list");
    if (addManualBtn) {
      addManualBtn.onclick = () => {
        const raw = state.manualListInput.trim();
        const match = raw.match(/(\d{5,25})/);
        if (!match) {
          state.listError = "有効なリストURLまたは数字のリストIDを入力してください。";
          render();
          return;
        }
        const id = match[1];
        const name = state.manualListName.trim() || `リスト (${id})`;
        const manualLists = loadManualLists().filter((l) => String(l.id) !== id);
        manualLists.push({ id, name, count: 0, isPrivate: false, manual: true });
        saveManualLists(manualLists);
        if (!state.lists.some((l) => String(l.id) === id)) {
          state.lists.unshift({ id, name, count: 0, isPrivate: false, manual: true });
        }
        state.selectedLists.add(id);
        state.manualListInput = "";
        state.manualListName = "";
        state.listError = "";
        state.showManualAdd = false;
        render();
      };
    }
    bindListCardClicks();
    const delayInput = shadow.getElementById("input-delay");
    if (delayInput) {
      delayInput.oninput = (e) => {
        state.delaySec = Number(e.target.value);
        saveSettings();
        const readout = shadow.getElementById("delay-readout");
        if (readout) readout.textContent = `${state.delaySec}.0 秒 / 件`;
        updateSummaryAndCountsInPlace();
      };
    }
    const jitterInput = shadow.getElementById("input-jitter");
    if (jitterInput) {
      jitterInput.onchange = (e) => {
        state.jitter = e.target.checked;
        saveSettings();
      };
    }
    const startExecBtn = shadow.getElementById("btn-start-exec");
    if (startExecBtn) {
      startExecBtn.onclick = () => startBulkExecution(render);
    }
    const pauseBtn = shadow.getElementById("btn-pause-resume");
    if (pauseBtn) {
      pauseBtn.onclick = () => {
        state.isPaused = !state.isPaused;
        addLog(state.isPaused ? "一時停止しました。" : "処理を再開しました。", "info");
        render();
      };
    }
    const abortBtn = shadow.getElementById("btn-abort");
    if (abortBtn) {
      abortBtn.onclick = () => {
        state.abortRequested = true;
        state.isPaused = false;
        render();
      };
    }
    const logBox = shadow.getElementById("log-box");
    if (logBox) {
      logBox.scrollTop = logBox.scrollHeight;
    }
  }
  if (!window.__X_LIST_STUDIO_LOADED__) {
    window.__X_LIST_STUDIO_LOADED__ = true;
    mountUI();
  }

})();