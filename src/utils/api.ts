/*
 * requests to our server
 */
import * as React from 'react'

export type Me = {
  account: null | {
    id: string;
    nick: string;
    guest: boolean;
  };
  // whether google sign-in is available
  google: boolean;
};

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init);
  if (!response.ok) {
    throw new Error(`${path}: ${response.status} ${response.statusText}`);
  }
  return response;
}

export async function get<T>(path: string): Promise<T> {
  return (await request(path)).json();
}

export function post(path: string, body: object = {}): Promise<Response> {
  return request(path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
}

/*
 * get our account, becoming a guest if we don't have one
 */
export async function ensure_account(): Promise<Me> {
  const me = await get<Me>('/api/me');
  if (me.account !== null) return me;

  await post('/api/auth/sign-in/anonymous');
  return get<Me>('/api/me');
}

/*
 * go to google, then come back to this page
 *
 * if we're a guest, this moves our games to the account
 */
export async function sign_in() {
  const here = window.location.pathname;
  const response = await post('/api/auth/sign-in/social', {
    provider: 'google',
    callbackURL: here,
    errorCallbackURL: here,
  });
  window.location.href = (await response.json()).url;
}

export async function sign_out() {
  await post('/api/auth/sign-out');
  window.location.href = '/';
}

/*
 * load data for a component; undefined while loading, null on failure
 */
export function useLoad<T>(load: () => Promise<T>, key: string = ''): T {
  const [value, setValue] = React.useState<T>(undefined);

  React.useEffect(() => {
    let current = true;
    setValue(undefined);
    load().then(
      v => { if (current) setValue(v); },
      err => {
        console.error(err);
        if (current) setValue(null);
      }
    );
    return () => { current = false; };
  }, [key]);

  return value;
}
