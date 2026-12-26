import {
  addMemberToList,
  fetchOwnedLists,
  removeMemberFromList,
  syncAllListMembers,
  syncSingleListMembers
} from './api';
import { startBulkExecution } from './executor';
import { scanVisibleUserCells, startAutoScan, stopAutoScan } from './scanner';
import {
  addLog,
  getFilteredLists,
  getFilteredUsers,
  getUserListNames,
  loadManualLists,
  markUserAsListed,
  saveManualLists,
  saveSettings,
  state,
  unmarkUserAsListed
} from './state';
import { STYLES } from './styles';
import type { ScannedUser, UserFilterType, XList } from './types';
import { escapeHtml, getProfileHandleFromUrl, isOnFollowingPage, MAX_BATCH_JOBS } from './utils';

let shadow!: ShadowRoot;
let root!: HTMLDivElement;

let lastObservedPathname = location.pathname;

export function mountUI(): void {
  const host = document.createElement('div');
  host.id = 'x-list-studio-host';
  host.style.cssText = 'position:fixed;z-index:2147483640;inset:0;pointer-events:none;';
  document.documentElement.appendChild(host);

  shadow = host.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = STYLES;
  shadow.appendChild(styleEl);

  root = document.createElement('div');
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

  window.addEventListener('popstate', checkUrlChange);
  window.setInterval(checkUrlChange, 600);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.quickOpen) {
      state.quickOpen = false;
      render();
    }
  });

  render();
}

function setBodyScrollLock(locked: boolean): void {
  document.documentElement.style.overflow = locked ? 'hidden' : '';
  document.body.style.overflow = locked ? 'hidden' : '';
}

function buildUserListHtml(filteredUsers: ScannedUser[]): string {
  const hint =
    !isOnFollowingPage() && state.users.size === 0
      ? `<div class="notice">
          <strong>ヒント:</strong> ご自身のプロフィールから「<strong>フォロー中</strong>」ページ（<code>/following</code>）を開いて「画面を取込」または「自動スクロール収集」を押してください。
        </div>`
      : '';

  if (filteredUsers.length === 0) {
    return (
      hint +
      `<div class="empty-state">
        ${
          state.users.size === 0
            ? 'まだフォロー一覧が読み込まれていません。<br>上の「画面を取込」または「↓ 自動スクロール収集」をタップしてください。'
            : '絞り込み条件に一致するアカウントがありません。'
        }
      </div>`
    );
  }

  return (
    hint +
    filteredUsers
      .map((u) => {
        const checked = state.selectedUsers.has(u.key);
        const memberLists = getUserListNames(u.key);
        const listTagsHtml =
          memberLists.length > 0
            ? `<div class="list-tags">
                ${memberLists
                  .slice(0, 2)
                  .map((n) => `<span class="list-tag">📌 ${escapeHtml(n)}</span>`)
                  .join('')}
                ${memberLists.length > 2 ? `<span class="list-tag">+${memberLists.length - 2}</span>` : ''}
              </div>`
            : '';
        return `
          <div class="user-item ${checked ? 'selected' : ''}" data-user-key="${escapeHtml(u.key)}">
            <div class="checkbox-box ${checked ? 'checked' : ''}">${checked ? '✓' : ''}</div>
            ${
              u.avatar
                ? `<img class="avatar" src="${escapeHtml(u.avatar)}" alt="" loading="lazy" />`
                : `<div class="avatar">${escapeHtml(u.handle.slice(0, 2).toUpperCase())}</div>`
            }
            <div class="user-meta">
              <div class="user-name">
                <span>${escapeHtml(u.name)}</span>
                ${u.verified ? '<span style="color:var(--primary);">✔</span>' : ''}
              </div>
              <div class="user-handle">@${escapeHtml(u.handle)}${u.mutual ? ' · 相互フォロー' : ''}</div>
              ${u.bio ? `<div class="user-bio">${escapeHtml(u.bio)}</div>` : ''}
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
      })
      .join('')
  );
}

function buildListCardsHtml(filteredLists: XList[]): string {
  const err = state.listError
    ? `<div class="notice notice-error">${escapeHtml(state.listError)}</div>`
    : '';

  if (state.isLoadingLists) {
    return err + `<div class="empty-state">自分のリスト一覧を取得しています...</div>`;
  }
  if (filteredLists.length === 0) {
    return (
      err +
      `<div class="empty-state">表示できるリストがありません。「↻ リスト再取得」または「＋ URL/IDで手動追加」をお試しください。</div>`
    );
  }

  return (
    err +
    filteredLists
      .map((l) => {
        const checked = state.selectedLists.has(String(l.id));
        return `
          <div class="list-card ${checked ? 'selected' : ''}" data-list-id="${escapeHtml(l.id)}">
            <div class="checkbox-box ${checked ? 'checked' : ''}" style="margin-top:0;">${checked ? '✓' : ''}</div>
            <div class="user-meta">
              <div class="user-name">${l.isPrivate ? '🔒 ' : ''}${escapeHtml(l.name)}</div>
              <div class="user-handle">
                ID: ${escapeHtml(l.id)}${l.manual ? ' · 手動追加' : ` · 現在 ${l.count} メンバー`}
              </div>
            </div>
          </div>
        `;
      })
      .join('')
  );
}

function updateSummaryAndCountsInPlace(): void {
  const totalJobs = state.selectedUsers.size * state.selectedLists.size;
  const batchJobs = Math.min(totalJobs, MAX_BATCH_JOBS);
  const estSeconds = batchJobs * state.delaySec;

  const setText = (id: string, text: string) => {
    const el = shadow.getElementById(id);
    if (el) el.textContent = text;
  };

  setText('tab-user-btn', `① ユーザー (${state.selectedUsers.size})`);
  setText('tab-list-btn', `② リスト (${state.selectedLists.size})`);
  setText('pane-user-count', `${state.selectedUsers.size}人選択`);
  setText('pane-list-count', `${state.selectedLists.size}リスト選択`);
  setText('chip-selected-btn', `選択中 (${state.selectedUsers.size})`);
  setText('footer-next-step2', `次へ：リスト選択 (${state.selectedUsers.size}人選択中) →`);
  setText('footer-next-step3', `次へ：実行確認 (${state.selectedLists.size}リスト) →`);

  setText('stat-selected-users', `${state.selectedUsers.size} 人`);
  setText('stat-selected-lists', `${state.selectedLists.size} リスト`);
  setText(
    'stat-batch-jobs',
    `${batchJobs} 件${totalJobs > MAX_BATCH_JOBS ? ` / 全 ${totalJobs} 件` : ''}`
  );
  setText(
    'stat-est-time',
    `約 ${estSeconds < 60 ? `${estSeconds} 秒` : `${Math.ceil(estSeconds / 60)} 分`}`
  );

  const capNotice = shadow.getElementById('stat-cap-notice');
  if (capNotice) {
    if (totalJobs > MAX_BATCH_JOBS) {
      capNotice.style.display = 'block';
      capNotice.textContent = `※ アカウント保護のため1回の上限は ${MAX_BATCH_JOBS} 件です。完了したユーザーは自動で選択解除されるため、残り ${totalJobs - MAX_BATCH_JOBS} 件は時間をおいてそのまま再実行できます。`;
    } else {
      capNotice.style.display = 'none';
    }
  }

  const startBtn = shadow.getElementById('btn-start-exec') as HTMLButtonElement | null;
  if (startBtn && !state.isRunning) {
    startBtn.disabled = batchJobs === 0;
    startBtn.textContent =
      totalJobs > MAX_BATCH_JOBS
        ? `上限 ${MAX_BATCH_JOBS}件で一括登録を開始 (全${totalJobs}件中)`
        : `安全モードで一括登録を開始 (${batchJobs}件)`;
  }
}

export function updateUserListInPlace(preserveScroll = false): void {
  const listEl = shadow.getElementById('user-scroll-list');
  if (!listEl) return;
  const prevScrollTop = listEl.scrollTop;
  const filteredUsers = getFilteredUsers();
  listEl.innerHTML = buildUserListHtml(filteredUsers);
  if (preserveScroll) listEl.scrollTop = prevScrollTop;

  const countEl = shadow.getElementById('user-shown-count');
  if (countEl) countEl.textContent = `表示中: ${filteredUsers.length}人`;

  updateSummaryAndCountsInPlace();
  bindUserRowClicks();
}

export function updateListCardsInPlace(preserveScroll = false): void {
  const listEl = shadow.getElementById('list-scroll-body');
  if (!listEl) return;
  const prevScrollTop = listEl.scrollTop;
  const filteredLists = getFilteredLists();
  listEl.innerHTML = buildListCardsHtml(filteredLists);
  if (preserveScroll) listEl.scrollTop = prevScrollTop;

  updateSummaryAndCountsInPlace();
  bindListCardClicks();
}

function bindUserRowClicks(): void {
  shadow.querySelectorAll<HTMLElement>('[data-user-key]').forEach((row) => {
    row.onclick = (e) => {
      if ((e.target as HTMLElement | null)?.closest('.profile-link')) return;
      const key = row.dataset.userKey;
      if (!key) return;
      if (state.selectedUsers.has(key)) state.selectedUsers.delete(key);
      else state.selectedUsers.add(key);
      updateUserListInPlace(true);
    };
  });
}

function bindListCardClicks(): void {
  shadow.querySelectorAll<HTMLElement>('[data-list-id]').forEach((card) => {
    card.onclick = () => {
      const id = String(card.dataset.listId || '');
      if (!id) return;
      if (state.selectedLists.has(id)) state.selectedLists.delete(id);
      else state.selectedLists.add(id);
      updateListCardsInPlace(true);
    };
  });
}

function getQuickFilteredLists(): XList[] {
  const q = state.quickListQuery.trim().toLowerCase();
  if (!q) return state.lists;
  return state.lists.filter((l) => l.name.toLowerCase().includes(q) || String(l.id).includes(q));
}

function buildQuickListHtml(targetHandle: string): string {
  const key = targetHandle.toLowerCase();
  const lists = getQuickFilteredLists();
  const err = state.listError
    ? `<div class="notice notice-error">${escapeHtml(state.listError)}</div>`
    : '';

  if (state.isLoadingLists) {
    return err + `<div class="empty-state">リスト一覧を読み込んでいます...</div>`;
  }
  if (lists.length === 0) {
    return (
      err +
      `<div class="empty-state">表示できるリストがありません。「↻ 同期」を押すか、一括スタジオからリストを手動追加してください。</div>`
    );
  }

  return (
    err +
    lists
      .map((l) => {
        const id = String(l.id);
        const members = state.listMembers.get(id);
        const isMember = Boolean(members && members.has(key));
        const isBusy = state.quickBusyListIds.has(id);
        return `
          <div class="list-card ${isMember ? 'selected' : ''}" data-quick-list-id="${escapeHtml(id)}" style="opacity:${isBusy ? '0.6' : '1'};">
            <div class="checkbox-box ${isMember ? 'checked' : ''}" style="margin-top:0;">${isBusy ? '…' : isMember ? '✓' : ''}</div>
            <div class="user-meta">
              <div class="user-name">${l.isPrivate ? '🔒 ' : ''}${escapeHtml(l.name)}</div>
              <div class="user-handle">
                ${isBusy ? '処理中...' : isMember ? '登録済み（タップで削除）' : '未登録（タップで追加）'}
              </div>
            </div>
          </div>
        `;
      })
      .join('')
  );
}

function updateQuickListsInPlace(preserveScroll = false): void {
  const targetHandle = state.quickTargetHandle;
  const bodyEl = shadow.getElementById('quick-list-body');
  if (!bodyEl || !targetHandle) return;
  const prevTop = bodyEl.scrollTop;
  bodyEl.innerHTML = buildQuickListHtml(targetHandle);
  if (preserveScroll) bodyEl.scrollTop = prevTop;

  const toastEl = shadow.getElementById('quick-toast');
  if (toastEl) {
    if (state.quickToast) {
      toastEl.style.display = 'block';
      toastEl.className = `quick-toast log-${state.quickToast.type}`;
      toastEl.textContent = state.quickToast.text;
    } else {
      toastEl.style.display = 'none';
    }
  }

  bindQuickListRowClicks();
}

async function handleQuickToggleList(listId: string): Promise<void> {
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
    type: 'info'
  };
  updateQuickListsInPlace(true);

  const result = currentlyIn
    ? await removeMemberFromList(listId, handle)
    : await addMemberToList(listId, handle);

  state.quickBusyListIds.delete(listId);

  if (result.ok) {
    if (currentlyIn) {
      unmarkUserAsListed(listId, key);
      state.quickToast = { text: `− @${handle} を「${listName}」から削除しました`, type: 'warn' };
    } else {
      markUserAsListed(listId, key);
      state.quickToast = { text: `✓ @${handle} を「${listName}」に追加しました`, type: 'success' };
    }
  } else {
    state.quickToast = {
      text: `✕ 失敗 (${listName}): ${result.message || '不明なエラー'}`,
      type: 'error'
    };
  }

  updateQuickListsInPlace(true);
}

function bindQuickListRowClicks(): void {
  shadow.querySelectorAll<HTMLElement>('[data-quick-list-id]').forEach((card) => {
    card.onclick = () => {
      const id = String(card.dataset.quickListId || '');
      if (id) handleQuickToggleList(id);
    };
  });
}

export function render(): void {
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
    const stopBtn = root.querySelector<HTMLButtonElement>('#btn-stop-scan-banner');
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
              <button class="btn btn-sm" id="btn-quick-sync" ${state.memberSyncStatus === 'loading' ? 'disabled' : ''}>
                ${state.memberSyncStatus === 'loading' ? '同期中...' : '↻ 同期'}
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
            ${
              state.memberSyncText
                ? `<div style="font-size:11px; color:${state.memberSyncStatus === 'error' ? 'var(--danger)' : 'var(--muted)'};">${escapeHtml(state.memberSyncText)}</div>`
                : ''
            }
          </div>

          <div class="scroll-body" id="quick-list-body">
            ${buildQuickListHtml(handle)}
          </div>

          <div id="quick-toast" class="quick-toast ${state.quickToast ? `log-${state.quickToast.type}` : ''}" style="display:${state.quickToast ? 'block' : 'none'};">
            ${state.quickToast ? escapeHtml(state.quickToast.text) : ''}
          </div>
        </div>
      </div>
    `;

    const backdrop = shadow.getElementById('quick-backdrop');
    if (backdrop) {
      backdrop.onclick = (e) => {
        if (e.target === backdrop) {
          state.quickOpen = false;
          render();
        }
      };
    }

    const closeBtn = shadow.getElementById('btn-quick-close');
    if (closeBtn) {
      closeBtn.onclick = () => {
        state.quickOpen = false;
        render();
      };
    }

    const syncBtn = shadow.getElementById('btn-quick-sync');
    if (syncBtn) {
      syncBtn.onclick = () => {
        syncAllListMembers(true, render, () => updateQuickListsInPlace(true));
      };
    }

    const quickSearch = shadow.getElementById('input-quick-list-search') as HTMLInputElement | null;
    if (quickSearch) {
      quickSearch.oninput = (e) => {
        state.quickListQuery = (e.target as HTMLInputElement).value;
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
      const quickBtn = root.querySelector<HTMLButtonElement>('#fab-quick-profile');
      if (quickBtn) {
        quickBtn.onclick = () => {
          state.quickTargetHandle = profileHandle;
          state.quickOpen = true;
          state.quickToast = null;
          render();
          if (state.lists.length === 0 && !state.isLoadingLists) {
            syncAllListMembers(false, render, () => updateQuickListsInPlace(true));
          } else if (state.memberSyncStatus === 'idle') {
            syncAllListMembers(false, render, () => updateQuickListsInPlace(true));
          }
        };
      }
    } else {
      root.innerHTML = `
        <button class="fab" id="fab-open" aria-label="リスト一括登録を開く">
          <span>📋</span>
          <span>リスト登録${state.selectedUsers.size > 0 ? ` (${state.selectedUsers.size})` : ''}</span>
        </button>
      `;
    }

    const fab = root.querySelector<HTMLButtonElement>('#fab-open');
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
  const pct =
    state.progress.total > 0 ? Math.round((state.progress.done / state.progress.total) * 100) : 0;

  const execFooterButtons = state.isRunning
    ? `
      <button class="btn btn-back" id="btn-pause-resume">${state.isPaused ? '▶ 再開' : '⏸ 一時停止'}</button>
      <button class="btn btn-danger btn-main" id="btn-abort">■ 中断する</button>
    `
    : `
      <button class="btn btn-back mobile-only-footer" data-go-step="2">← 戻る</button>
      <button class="btn btn-primary btn-main" id="btn-start-exec" ${batchJobs === 0 ? 'disabled' : ''}>
        ${
          totalJobs > MAX_BATCH_JOBS
            ? `上限 ${MAX_BATCH_JOBS}件で一括登録を開始 (全${totalJobs}件中)`
            : `安全モードで一括登録を開始 (${batchJobs}件)`
        }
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
          <button class="tab-btn ${state.step === 1 ? 'active' : ''}" id="tab-user-btn" data-go-step="1">① ユーザー (${state.selectedUsers.size})</button>
          <button class="tab-btn ${state.step === 2 ? 'active' : ''}" id="tab-list-btn" data-go-step="2">② リスト (${state.selectedLists.size})</button>
          <button class="tab-btn ${state.step === 3 ? 'active' : ''}" data-go-step="3">③ 実行</button>
        </div>

        <div class="workspace">
          <!-- LEFT PANE (Mobile Step 1): Users -->
          <section class="pane pane-users ${state.step === 1 ? 'mobile-active' : ''}">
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
                  <option value="" ${state.excludeListId === '' ? 'selected' : ''}>登録済み除外: なし</option>
                  <option value="__ALL__" ${state.excludeListId === '__ALL__' ? 'selected' : ''}>いずれかのリストに登録済みを除外（未登録のみ）</option>
                  ${state.lists
                    .map(
                      (l) => `
                    <option value="${escapeHtml(l.id)}" ${state.excludeListId === String(l.id) ? 'selected' : ''}>
                      「${escapeHtml(l.name)}」登録済みを除外
                    </option>
                  `
                    )
                    .join('')}
                </select>
                <button class="btn btn-sm" id="btn-sync-members" ${state.memberSyncStatus === 'loading' ? 'disabled' : ''}>
                  ${state.memberSyncStatus === 'loading' ? '同期中...' : '↻ 登録済同期'}
                </button>
              </div>
              ${
                state.memberSyncText
                  ? `<div style="font-size:11px; color:${state.memberSyncStatus === 'error' ? 'var(--danger)' : 'var(--muted)'};">${escapeHtml(state.memberSyncText)}</div>`
                  : ''
              }

              <div class="row-between">
                <div class="chips">
                  ${(
                    [
                      ['all', 'すべて'],
                      ['unlisted', '未登録のみ'],
                      ['mutual', '相互'],
                      ['verified', '認証済'],
                      ['selected', `選択中 (${state.selectedUsers.size})`]
                    ] as Array<[UserFilterType, string]>
                  )
                    .map(
                      ([k, label]) => `
                    <button class="chip ${state.userFilter === k ? 'active' : ''}" data-ufilter="${k}" ${k === 'selected' ? 'id="chip-selected-btn"' : ''}>${label}</button>
                  `
                    )
                    .join('')}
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
          <div class="right-column ${state.step !== 1 ? 'mobile-active' : ''}">
            <!-- Step 2: Lists -->
            <section class="pane pane-lists ${state.step === 2 ? 'mobile-active' : ''}">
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
                  <button class="btn btn-sm" id="btn-reload-lists" ${state.isLoadingLists ? 'disabled' : ''}>
                    ${state.isLoadingLists ? '読込中...' : '↻ リスト再取得'}
                  </button>
                  <button class="btn btn-sm" id="btn-toggle-manual">
                    ${state.showManualAdd ? '閉じる' : '＋ URL/IDで手動追加'}
                  </button>
                </div>
                ${
                  state.showManualAdd
                    ? `
                  <div style="display:flex; flex-direction:column; gap:6px; padding-top:4px;">
                    <input id="input-manual-id" class="input" type="text" autocapitalize="none" autocorrect="off" value="${escapeHtml(state.manualListInput)}"
                      placeholder="リストURL (x.com/i/lists/123...) または数字ID" />
                    <div class="row">
                      <input id="input-manual-name" class="input" type="text" value="${escapeHtml(state.manualListName)}"
                        placeholder="表示名（任意）" />
                      <button class="btn btn-primary" id="btn-add-manual-list">追加</button>
                    </div>
                  </div>
                `
                    : ''
                }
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
            <section class="pane pane-exec ${state.step === 3 ? 'mobile-active' : ''}">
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
                    <span class="stat-val" id="stat-batch-jobs">${batchJobs} 件${totalJobs > MAX_BATCH_JOBS ? ` / 全 ${totalJobs} 件` : ''}</span>
                  </div>
                  <div class="stat-row">
                    <span class="stat-label">推定所要時間</span>
                    <span class="stat-val" id="stat-est-time">約 ${estSeconds < 60 ? `${estSeconds} 秒` : `${Math.ceil(estSeconds / 60)} 分`}</span>
                  </div>
                  <div id="stat-cap-notice" style="display:${totalJobs > MAX_BATCH_JOBS ? 'block' : 'none'}; font-size:12px; color:var(--warn); line-height:1.4;">
                    ※ アカウント保護のため1回の上限は ${MAX_BATCH_JOBS} 件です。完了したユーザーは自動で選択解除されるため、残り ${Math.max(0, totalJobs - MAX_BATCH_JOBS)} 件は時間をおいてそのまま再実行できます。
                  </div>
                </div>

                <div class="panel-card">
                  <div class="row-between">
                    <span style="font-size:13px; font-weight:700;">安全待機間隔（レート制限対策）</span>
                    <span id="delay-readout" style="font-size:14px; font-weight:800; color:var(--primary);">${state.delaySec}.0 秒 / 件</span>
                  </div>
                  <input id="input-delay" type="range" min="1" max="15" step="1" value="${state.delaySec}" ${state.isRunning ? 'disabled' : ''} />
                  <label class="row" style="font-size:13px; color:var(--muted); cursor:pointer;">
                    <input id="input-jitter" type="checkbox" ${state.jitter ? 'checked' : ''} ${state.isRunning ? 'disabled' : ''} style="width:18px; height:18px;" />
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
                  ${
                    state.progress.total > 0
                      ? `<div class="row" style="font-size:12px;">
                          <span class="log-success">成功: ${state.progress.success}</span>
                          <span class="log-error">失敗: ${state.progress.failed}</span>
                        </div>`
                      : ''
                  }
                  <div class="log-box" id="log-box">
                    ${
                      state.logs.length === 0
                        ? '<div class="log-info">待機中: 下の「一括登録を開始」を押すと処理が始まります。</div>'
                        : state.logs
                            .map((l) => `<div class="log-${l.type}">[${l.time}] ${escapeHtml(l.message)}</div>`)
                            .join('')
                    }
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

function bindEvents(): void {
  const closeBtn = shadow.getElementById('btn-close-modal');
  if (closeBtn) {
    closeBtn.onclick = () => {
      if (state.isScanning) stopAutoScan(render);
      state.isOpen = false;
      render();
    };
  }

  shadow.querySelectorAll<HTMLElement>('[data-go-step]').forEach((el) => {
    el.onclick = () => {
      const nextStep = Number(el.dataset.goStep) as 1 | 2 | 3;
      if (nextStep === 2 && state.lists.length === 0 && !state.isLoadingLists) {
        fetchOwnedLists(render);
      }
      state.step = nextStep;
      render();
    };
  });

  // Step 1 events
  const scanNowBtn = shadow.getElementById('btn-scan-now');
  if (scanNowBtn) {
    scanNowBtn.onclick = () => {
      scanVisibleUserCells();
      render();
    };
  }

  const autoScanBtn = shadow.getElementById('btn-auto-scan');
  if (autoScanBtn) {
    autoScanBtn.onclick = () => {
      if (state.isScanning) stopAutoScan(render);
      else startAutoScan(render);
    };
  }

  const userSearch = shadow.getElementById('input-user-search') as HTMLInputElement | null;
  if (userSearch) {
    userSearch.oninput = (e) => {
      state.userQuery = (e.target as HTMLInputElement).value;
      updateUserListInPlace(false);
    };
  }

  const excludeSelect = shadow.getElementById('select-exclude-list') as HTMLSelectElement | null;
  if (excludeSelect) {
    excludeSelect.onchange = (e) => {
      state.excludeListId = (e.target as HTMLSelectElement).value;
      if (state.excludeListId === '__ALL__') {
        syncAllListMembers(false, render, () => updateUserListInPlace(false));
      } else if (state.excludeListId) {
        syncSingleListMembers(state.excludeListId, false, render, () => updateUserListInPlace(false));
      } else {
        updateUserListInPlace(false);
      }
    };
  }

  const syncMembersBtn = shadow.getElementById('btn-sync-members');
  if (syncMembersBtn) {
    syncMembersBtn.onclick = () => {
      if (state.excludeListId && state.excludeListId !== '__ALL__') {
        syncSingleListMembers(state.excludeListId, true, render, () => updateUserListInPlace(false));
      } else {
        syncAllListMembers(true, render, () => updateUserListInPlace(false));
      }
    };
  }

  shadow.querySelectorAll<HTMLElement>('[data-ufilter]').forEach((btn) => {
    btn.onclick = () => {
      state.userFilter = (btn.dataset.ufilter as UserFilterType) || 'all';
      shadow.querySelectorAll<HTMLElement>('[data-ufilter]').forEach((b) => {
        b.classList.toggle('active', b.dataset.ufilter === state.userFilter);
      });
      if (state.userFilter === 'unlisted') {
        syncAllListMembers(false, render, () => updateUserListInPlace(false));
      } else {
        updateUserListInPlace(false);
      }
    };
  });

  const selectShownBtn = shadow.getElementById('btn-select-shown');
  if (selectShownBtn) {
    selectShownBtn.onclick = () => {
      getFilteredUsers().forEach((u) => state.selectedUsers.add(u.key));
      updateUserListInPlace(true);
    };
  }

  const clearUsersBtn = shadow.getElementById('btn-clear-users');
  if (clearUsersBtn) {
    clearUsersBtn.onclick = () => {
      state.selectedUsers.clear();
      updateUserListInPlace(true);
    };
  }

  bindUserRowClicks();

  // Step 2 events
  const listSearch = shadow.getElementById('input-list-search') as HTMLInputElement | null;
  if (listSearch) {
    listSearch.oninput = (e) => {
      state.listQuery = (e.target as HTMLInputElement).value;
      updateListCardsInPlace(false);
    };
  }

  const reloadListsBtn = shadow.getElementById('btn-reload-lists');
  if (reloadListsBtn) {
    reloadListsBtn.onclick = () => fetchOwnedLists(render);
  }

  const toggleManualBtn = shadow.getElementById('btn-toggle-manual');
  if (toggleManualBtn) {
    toggleManualBtn.onclick = () => {
      state.showManualAdd = !state.showManualAdd;
      render();
    };
  }

  const manualIdInput = shadow.getElementById('input-manual-id') as HTMLInputElement | null;
  if (manualIdInput) {
    manualIdInput.oninput = (e) => {
      state.manualListInput = (e.target as HTMLInputElement).value;
    };
  }

  const manualNameInput = shadow.getElementById('input-manual-name') as HTMLInputElement | null;
  if (manualNameInput) {
    manualNameInput.oninput = (e) => {
      state.manualListName = (e.target as HTMLInputElement).value;
    };
  }

  const addManualBtn = shadow.getElementById('btn-add-manual-list');
  if (addManualBtn) {
    addManualBtn.onclick = () => {
      const raw = state.manualListInput.trim();
      const match = raw.match(/(\d{5,25})/);
      if (!match) {
        state.listError = '有効なリストURLまたは数字のリストIDを入力してください。';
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
      state.manualListInput = '';
      state.manualListName = '';
      state.listError = '';
      state.showManualAdd = false;
      render();
    };
  }

  bindListCardClicks();

  // Step 3 events
  const delayInput = shadow.getElementById('input-delay') as HTMLInputElement | null;
  if (delayInput) {
    delayInput.oninput = (e) => {
      state.delaySec = Number((e.target as HTMLInputElement).value);
      saveSettings();
      const readout = shadow.getElementById('delay-readout');
      if (readout) readout.textContent = `${state.delaySec}.0 秒 / 件`;
      updateSummaryAndCountsInPlace();
    };
  }

  const jitterInput = shadow.getElementById('input-jitter') as HTMLInputElement | null;
  if (jitterInput) {
    jitterInput.onchange = (e) => {
      state.jitter = (e.target as HTMLInputElement).checked;
      saveSettings();
    };
  }

  const startExecBtn = shadow.getElementById('btn-start-exec');
  if (startExecBtn) {
    startExecBtn.onclick = () => startBulkExecution(render);
  }

  const pauseBtn = shadow.getElementById('btn-pause-resume');
  if (pauseBtn) {
    pauseBtn.onclick = () => {
      state.isPaused = !state.isPaused;
      addLog(state.isPaused ? '一時停止しました。' : '処理を再開しました。', 'info');
      render();
    };
  }

  const abortBtn = shadow.getElementById('btn-abort');
  if (abortBtn) {
    abortBtn.onclick = () => {
      state.abortRequested = true;
      state.isPaused = false;
      render();
    };
  }

  const logBox = shadow.getElementById('log-box');
  if (logBox) {
    logBox.scrollTop = logBox.scrollHeight;
  }
}
