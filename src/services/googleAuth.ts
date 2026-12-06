export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/calendar.events',
].join(' ');

const CLIENT_ID_STORAGE_KEY = 'para_google_client_id';
const TOKEN_STORAGE_KEY = 'para_google_access_token';
const TOKEN_EXPIRY_KEY = 'para_google_token_expiry';

export class AuthExpiredError extends Error {
  constructor(message = 'Google 登入授權已過期，請重新連線') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

const DEFAULT_GOOGLE_CLIENT_ID =
  '698887704970-b729g85hp93etn1vdd3mcknefs4l4gt7.apps.googleusercontent.com';

const DEFAULT_GOOGLE_API_KEY = 'AIzaSyANWA3dcyIbcsiakxWlgBT8tnqi-hyMChM';

export function getGoogleApiKey(): string {
  return import.meta.env.VITE_GOOGLE_API_KEY || DEFAULT_GOOGLE_API_KEY;
}

export function getSavedClientId(): string {
  return (
    localStorage.getItem(CLIENT_ID_STORAGE_KEY) ||
    import.meta.env.VITE_GOOGLE_CLIENT_ID ||
    DEFAULT_GOOGLE_CLIENT_ID
  );
}

export function saveClientId(clientId: string): void {
  localStorage.setItem(CLIENT_ID_STORAGE_KEY, clientId.trim());
}

export function getStoredToken(): string | null {
  const token = sessionStorage.getItem(TOKEN_STORAGE_KEY);
  const expiry = Number(sessionStorage.getItem(TOKEN_EXPIRY_KEY) || '0');
  if (!token || Date.now() >= expiry) {
    return null;
  }
  return token;
}

export function storeToken(accessToken: string, expiresInSeconds: number): void {
  const expiryTime = Date.now() + Math.max(expiresInSeconds - 60, 60) * 1000;
  sessionStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
  sessionStorage.setItem(TOKEN_EXPIRY_KEY, String(expiryTime));
}

export function clearStoredToken(): void {
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(TOKEN_EXPIRY_KEY);
}

interface TokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: {
              access_token?: string;
              expires_in?: number;
              error?: string;
            }) => void;
          }) => TokenClient;
        };
      };
    };
  }
}

export function requestGoogleAccessToken(
  clientId: string,
  prompt: '' | 'consent' = ''
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!window.google?.accounts?.oauth2) {
      reject(new Error('Google Identity Services 尚未載入完成，請稍後再試。'));
      return;
    }

    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_SCOPES,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error || 'Google 授權失敗'));
          return;
        }
        storeToken(resp.access_token, resp.expires_in ?? 3600);
        resolve(resp.access_token);
      },
    });

    client.requestAccessToken({ prompt });
  });
}

export async function googleFetch(
  url: string,
  token: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    clearStoredToken();
    throw new AuthExpiredError();
  }
  return response;
}
