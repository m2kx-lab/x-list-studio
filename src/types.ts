export interface ScannedUser {
  key: string;
  handle: string;
  name: string;
  bio: string;
  avatar: string;
  verified: boolean;
  mutual: boolean;
}

export interface XList {
  id: string;
  name: string;
  count: number;
  isPrivate: boolean;
  manual: boolean;
}

export interface GraphQLOpInfo {
  queryId: string;
  operationName: string;
  featureSwitches: string[];
  featureDefaults?: Record<string, boolean> | null;
  fieldToggles: string[];
  savedAt?: number;
}

export type LogType = 'info' | 'success' | 'warn' | 'error';

export interface LogEntry {
  time: string;
  message: string;
  type: LogType;
}

export type UserFilterType = 'all' | 'unlisted' | 'mutual' | 'verified' | 'selected';
export type SyncStatus = 'idle' | 'loading' | 'done' | 'error';

export interface AddMemberResult {
  ok: boolean;
  rateLimited?: boolean;
  errorCode?: number | null;
  status: number;
  message?: string;
}

export interface AppState {
  isOpen: boolean;
  step: 1 | 2 | 3;

  // Step 1: Users
  users: Map<string, ScannedUser>;
  selectedUsers: Set<string>;
  userQuery: string;
  userFilter: UserFilterType;
  excludeListId: string; // '' | '__ALL__' | '<listId>'
  isScanning: boolean;
  scanTimer: number | null;
  scanIdleCount: number;

  // Step 2: Lists & Member Sync
  lists: XList[];
  selectedLists: Set<string>;
  listQuery: string;
  isLoadingLists: boolean;
  listError: string;
  showManualAdd: boolean;
  manualListInput: string;
  manualListName: string;
  listMembers: Map<string, Set<string>>;
  allListedUsers: Set<string>;
  memberSyncStatus: SyncStatus;
  memberSyncText: string;

  // Step 3: Execute
  delaySec: number;
  jitter: boolean;
  isRunning: boolean;
  isPaused: boolean;
  abortRequested: boolean;
  progress: {
    done: number;
    total: number;
    success: number;
    failed: number;
  };
  logs: LogEntry[];

  // Quick Profile Popup
  quickOpen: boolean;
  quickTargetHandle: string | null;
  quickListQuery: string;
  quickBusyListIds: Set<string>;
  quickToast: { text: string; type: LogType } | null;
}
