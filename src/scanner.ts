import { state } from './state';

const RESERVED_PATHS = new Set([
  'home',
  'explore',
  'notifications',
  'messages',
  'i',
  'search',
  'settings'
]);

const UI_LABEL_RE =
  /^(フォロー中|フォロー|フォローバック|フォローされています|フォローリクエスト済み|ブロック中|クリックして.*|Following|Follow|Follows you|Pending|Blocked|Subscribe|購読する)$/i;

export function scanVisibleUserCells(): number {
  const cells = document.querySelectorAll<HTMLElement>('[data-testid="UserCell"]');
  let addedCount = 0;

  cells.forEach((cell) => {
    let handle = '';
    const links = cell.querySelectorAll<HTMLAnchorElement>('a[href^="/"]');
    for (const a of Array.from(links)) {
      const href = a.getAttribute('href') || '';
      const m = href.match(/^\/([A-Za-z0-9_]{1,20})\/?$/);
      if (m && !RESERVED_PATHS.has(m[1].toLowerCase())) {
        handle = m[1];
        break;
      }
    }
    if (!handle) {
      const textMatch = (cell.innerText || '').match(/@([A-Za-z0-9_]{1,20})/);
      if (textMatch) handle = textMatch[1];
    }
    if (!handle) return;

    const key = handle.toLowerCase();

    let name = handle;
    const nameLink = cell.querySelector(`a[href="/${handle}"] span`);
    if (nameLink && nameLink.textContent && nameLink.textContent.trim()) {
      name = nameLink.textContent.trim();
    } else {
      const lines = (cell.innerText || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      if (lines[0] && !lines[0].startsWith('@')) name = lines[0];
    }

    let bio = '';
    const dirAutoEls = cell.querySelectorAll<HTMLElement>('div[dir="auto"]');
    const bioCandidates: string[] = [];
    for (const el of Array.from(dirAutoEls)) {
      const closestBtn = el.closest('button, [role="button"]');
      if (closestBtn && closestBtn !== cell) continue;
      if (el.closest('a')) continue;
      if (el.closest('[data-testid="userFollowIndicator"]')) continue;
      const t = (el.innerText || el.textContent || '').trim();
      if (!t) continue;
      if (t === '@' + handle || t.toLowerCase() === '@' + key || t === name) continue;
      if (UI_LABEL_RE.test(t)) continue;
      bioCandidates.push(t);
    }
    if (bioCandidates.length > 0) {
      bio = Array.from(new Set(bioCandidates)).join(' ').replace(/\s+/g, ' ').trim();
    }

    if (!bio) {
      const rawLines = (cell.innerText || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const filteredLines = rawLines.filter((line) => {
        if (line === name) return false;
        if (line === '@' + handle || line.toLowerCase() === '@' + key) return false;
        if (UI_LABEL_RE.test(line)) return false;
        return true;
      });
      if (filteredLines.length > 0) {
        bio = filteredLines.join(' ').replace(/\s+/g, ' ').trim();
      }
    }

    const img = cell.querySelector<HTMLImageElement>('img[src*="profile_images"]');
    const avatar = img ? img.src : '';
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

export function startAutoScan(onRender: () => void): void {
  if (state.isScanning) return;
  state.isScanning = true;
  state.scanIdleCount = 0;

  scanVisibleUserCells();
  onRender();

  const stepScan = () => {
    if (!state.isScanning) return;
    const beforeSize = state.users.size;
    window.scrollBy({ top: Math.floor(window.innerHeight * 0.78), behavior: 'smooth' });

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

export function stopAutoScan(onRender: () => void): void {
  state.isScanning = false;
  if (state.scanTimer !== null) {
    clearTimeout(state.scanTimer);
    state.scanTimer = null;
  }
  onRender();
}
