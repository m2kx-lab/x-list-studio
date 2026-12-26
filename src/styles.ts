export const STYLES = `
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
