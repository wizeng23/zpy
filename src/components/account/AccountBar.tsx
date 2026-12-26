/*
 * who you are, and links to your pages
 */
import * as React from 'react'
import { Link } from 'react-router'

import * as api from 'utils/api'

import 'styles/account.scss'


export function AccountBar(props: {me: api.Me}) {
  const {account, google} = props.me;
  const signed_in = account !== null && !account.guest;

  return <nav className="account-bar">
    <Link to="/">home</Link>
    {account !== null && <>
      <Link to="/stats">stats</Link>
      <Link to="/history">history</Link>
    </>}
    <span className="account-spacer" />
    {signed_in && <>
      <span className="account-nick">{account.nick}</span>
      <button className="link" onClick={api.sign_out}>sign out</button>
    </>}
    {!signed_in && google &&
      <button className="sign-in" onClick={api.sign_in}>
        sign in with Google
      </button>
    }
  </nav>;
}

/*
 * reminder for guests that their history is tied to this browser
 */
export function GuestNote(props: {me: api.Me}) {
  const {account, google} = props.me;
  if (!google || account === null || !account.guest) return null;

  return <p className="guest-note">
    you're playing as a guest. sign in to keep your games and see them on your
    other devices.
  </p>;
}
