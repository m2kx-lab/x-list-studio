export const STORAGE_KEY_SETTINGS = 'x_list_studio_settings_v2';
export const STORAGE_KEY_MANUAL_LISTS = 'x_list_studio_manual_lists_v1';
export const STORAGE_KEY_GQL_CACHE = 'x_list_studio_gql_cache_v1';
export const STORAGE_KEY_AUTH_CACHE = 'x_list_studio_auth_cache_v1';
export const MAX_BATCH_JOBS = 30;

export function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getCookie(name: string): string {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : '';
}

export function buildApiHeaders(bearerToken: string, contentType?: string): Record<string, string> {
  const ct0 = getCookie('ct0');
  const headers: Record<string, string> = {
    authorization: bearerToken.startsWith('Bearer ') ? bearerToken : `Bearer ${bearerToken}`,
    'x-csrf-token': ct0,
    'x-twitter-active-user': 'yes',
    'x-twitter-auth-type': 'OAuth2Session',
    'x-twitter-client-language': navigator.language || 'ja'
  };
  if (contentType) {
    headers['content-type'] = contentType;
  }
  return headers;
}

const RESERVED_PROFILE_PATHS = new Set([
  'home',
  'explore',
  'notifications',
  'messages',
  'i',
  'search',
  'settings',
  'compose',
  'intent',
  'tos',
  'privacy',
  'login',
  'logout',
  'signup',
  'jobs',
  'grok',
  'communities',
  'bookmarks',
  'lists',
  'premium',
  'verified',
  'download'
]);

export function isOnFollowingPage(): boolean {
  return /\/following(\?.*)?$/.test(location.pathname);
}

export function getProfileHandleFromUrl(): string | null {
  const m = location.pathname.match(
    /^\/([A-Za-z0-9_]{1,20})(?:\/(with_replies|highlights|articles|media|likes))?\/?$/
  );
  if (!m) return null;
  const handle = m[1];
  if (RESERVED_PROFILE_PATHS.has(handle.toLowerCase())) return null;
  return handle;
}

export function nowTimeStr(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
