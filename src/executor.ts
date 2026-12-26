import { addMemberToList } from './api';
import { addLog, markUserAsListed, state } from './state';
import type { ScannedUser, XList } from './types';
import { MAX_BATCH_JOBS, sleep } from './utils';

export async function startBulkExecution(onRender: () => void): Promise<void> {
  if (state.isRunning) return;

  const targetHandles = Array.from(state.selectedUsers);
  const targetListIds = Array.from(state.selectedLists);
  if (targetHandles.length === 0 || targetListIds.length === 0) return;

  const listMap = new Map<string, XList>(state.lists.map((l) => [String(l.id), l]));
  const allJobs: Array<{ list: XList; user: ScannedUser }> = [];
  let skippedAlreadyListed = 0;

  for (const listId of targetListIds) {
    const idStr = String(listId);
    const listObj: XList = listMap.get(idStr) || {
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
    addLog('選択中のユーザーはすべて対象リストへ登録済みのためスキップしました。', 'info');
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
    'info'
  );
  if (skippedAlreadyListed > 0) {
    addLog(`登録済み ${skippedAlreadyListed} 件は自動スキップしました。`, 'info');
  }
  if (remainingAfterCap > 0) {
    addLog(
      `※ 残り ${remainingAfterCap} 件は選択状態のまま保持します（時間をおいて再実行できます）。`,
      'warn'
    );
  }
  onRender();

  for (let i = 0; i < jobs.length; i++) {
    while (state.isPaused && !state.abortRequested) {
      await sleep(300);
    }
    if (state.abortRequested) {
      addLog('ユーザー操作により処理を中断しました。', 'warn');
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
      addLog(`✓ @${user.handle} → 「${list.name}」`, 'success');
    } else if (result.rateLimited) {
      consecutive104 = 0;
      state.progress.failed++;
      state.isPaused = true;
      addLog(
        `⚠ レート制限検知 (@${user.handle})。安全のため自動一時停止しました。15分〜1時間ほど待ってから再開してください。`,
        'error'
      );
    } else {
      state.progress.failed++;
      addLog(`✕ @${user.handle} → 「${list.name}」失敗: ${result.message || '不明なエラー'}`, 'error');
      if (result.errorCode === 104) {
        consecutive104++;
        if (consecutive104 >= 2) {
          consecutive104 = 0;
          state.isPaused = true;
          addLog(
            '⚠ code 104 が連続したため自動一時停止しました（アクセス過多による一時制限の可能性）。15分〜1時間ほど待ってから「▶ 再開」を押してください。',
            'warn'
          );
        }
      } else {
        consecutive104 = 0;
      }
    }

    onRender();

    if (i < jobs.length - 1 && !state.abortRequested) {
      const jitterMs = state.jitter ? Math.floor((Math.random() - 0.3) * 1000) : 0;
      const waitMs = Math.max(800, state.delaySec * 1000 + jitterMs);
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
      state.progress.failed === 0 ? 'success' : 'warn'
    );
    if (remainingAfterCap > 0) {
      addLog(
        `⏸ 1回の上限（${MAX_BATCH_JOBS}件）に達したため安全停止しました。残り ${remainingAfterCap} 件は少し時間をおいてから再実行してください。`,
        'warn'
      );
    }
  }

  state.isRunning = false;
  state.isPaused = false;
  onRender();
}
