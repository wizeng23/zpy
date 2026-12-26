/*
 * common layout for pages about your account
 */
import * as React from 'react'

import { AccountBar, GuestNote } from 'components/account/AccountBar'

import * as api from 'utils/api'


export function Page<T>(props: {
  title: string,
  path: string, // what to load
  render: (data: T, me: api.Me) => React.ReactNode,
}) {
  const me = api.useLoad(() => api.get<api.Me>('/api/me'));
  const signed_in = !!me?.account;

  const data = api.useLoad<T>(
    async () => signed_in ? api.get<T>(props.path) : undefined,
    `${props.path} ${signed_in}`
  );
  if (me === undefined) return null;
  if (me === null) return <p className="account-page">something went wrong</p>;

  return <div className="account-page">
    <AccountBar me={me} />
    <h1>{props.title}</h1>
    <GuestNote me={me} />
    {!signed_in ? <p>play a game first, and it'll show up here.</p> :
     data === undefined ? null :
     data === null ? <p>couldn't load this. does it exist?</p> :
     props.render(data, me)}
  </div>;
}
