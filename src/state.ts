import type { AppState, LogType, ScannedUser, XList } from './types';
import { nowTimeStr, STORAGE_KEY_MANUAL_LISTS, STORAGE_KEY_SETTINGS } from './utils';

export const state: AppState = {
  isOpen: false,
  step: 1,

  users: new Map(),
  selectedUsers: new Set(),
  userQuery: '',
  userFilter: 'all',
  excludeListId: '',
  isScanning: false,
  scanTimer: null,
  scanIdleCount: 0,

  lists: [],
  selectedLists: new Set(),
  listQuery: '',
  isLoadingLists: false,
  listError: '',
  showManualAdd: false,
  manualListInput: '',
  manualListName: '',
  listMembers: new Map(),
  allListedUsers: new Set(),
  memberSyncStatus: 'idle',
  memberSyncText: '',

  delaySec: 5,
  jitter: true,
  isRunning: false,
  isPaused: false,
  abortRequested: false,
  progress: { done: 0, total: 0, success: 0, failed: 0 },
  logs: [],

  quickOpen: false,
  quickTargetHandle: null,
  quickListQuery: '',
  quickBusyListIds: new Set(),
  quickToast: null
};

// 保存済み設定の読み込み
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_SETTINGS) || '{}');
  if (typeof saved.delaySec === 'number' && saved.delaySec >= 1 && saved.delaySec <= 15) {
    state.delaySec = saved.delaySec;
  }
  if (typeof saved.jitter === 'boolean') {
    state.jitter = saved.jitter;
  }
} catch (_) {
  // ignore storage errors
}

export function saveSettings(): void {
  try {
    localStorage.setItem(
      STORAGE_KEY_SETTINGS,
      JSON.stringify({ delaySec: state.delaySec, jitter: state.jitter })
    );
  } catch (_) {}
}

export function loadManualLists(): XList[] {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_KEY_MANUAL_LISTS) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

export function saveManualLists(manualLists: XList[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_MANUAL_LISTS, JSON.stringify(manualLists));
  } catch (_) {}
}

export function addLog(message: string, type: LogType = 'info'): void {
  state.logs.push({ time: nowTimeStr(), message, type });
  if (state.logs.length > 300) state.logs.shift();
}

export function rebuildAllListedUsers(): void {
  const merged = new Set<string>();
  for (const set of state.listMembers.values()) {
    for (const k of set) merged.add(k);
  }
  state.allListedUsers = merged;
}

export function markUserAsListed(listId: string, handleKey: string): void {
  const id = String(listId);
  const key = String(handleKey).toLowerCase();
  if (!state.listMembers.has(id)) {
    state.listMembers.set(id, new Set());
  }
  state.listMembers.get(id)!.add(key);
  state.allListedUsers.add(key);
}

export function unmarkUserAsListed(listId: string, handleKey: string): void {
  const id = String(listId);
  const key = String(handleKey).toLowerCase();
  const set = state.listMembers.get(id);
  if (set) {
    set.delete(key);
  }
  rebuildAllListedUsers();
}

export function getUserListNames(handleKey: string): string[] {
  const names: string[] = [];
  for (const l of state.lists) {
    const members = state.listMembers.get(String(l.id));
    if (members && members.has(handleKey)) {
      names.push(l.name);
    }
  }
  return names;
}

export function getFilteredUsers(): ScannedUser[] {
  const q = state.userQuery.trim().toLowerCase();
  const list = Array.from(state.users.values());
  return list.filter((u) => {
    if (state.userFilter === 'unlisted' && state.allListedUsers.has(u.key)) return false;
    if (state.userFilter === 'mutual' && !u.mutual) return false;
    if (state.userFilter === 'verified' && !u.verified) return false;
    if (state.userFilter === 'selected' && !state.selectedUsers.has(u.key)) return false;

    if (state.excludeListId === '__ALL__') {
      if (state.allListedUsers.has(u.key)) return false;
    } else if (state.excludeListId) {
      const members = state.listMembers.get(String(state.excludeListId));
      if (members && members.has(u.key)) return false;
    }

    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.handle.toLowerCase().includes(q) ||
      u.bio.toLowerCase().includes(q)
    );
  });
}

export function getFilteredLists(): XList[] {
  const q = state.listQuery.trim().toLowerCase();
  if (!q) return state.lists;
  return state.lists.filter((l) => l.name.toLowerCase().includes(q) || String(l.id).includes(q));
}
