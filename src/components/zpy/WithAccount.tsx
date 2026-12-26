/*
 * wrapper around components that need to know who we are, which makes us a guest
 * if we haven't signed in
 */
import * as React from "react"

import * as api from 'utils/api'


export function WithAccount(props: {
  children: (me: api.Me) => React.ReactNode
}) {
  const me = api.useLoad(api.ensure_account);

  if (me === undefined) return null;
  if (me === null) return <div className="done">couldn't reach the server</div>;
  return props.children(me);
}
