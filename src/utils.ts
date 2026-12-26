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

export function isOnFollowingPage(): boolean {
  return /\/following(\?.*)?$/.test(location.pathname);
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
