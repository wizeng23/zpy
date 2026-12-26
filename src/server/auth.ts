/*
 * accounts: google sign-in, and guests
 *
 * everyone who plays has a user, so the rest of the server doesn't need to
 * care which kind they are
 */

import { betterAuth } from 'better-auth'
import { getMigrations } from 'better-auth/db/migration'
import { fromNodeHeaders } from 'better-auth/node'
import { anonymous } from 'better-auth/plugins'
import { IncomingHttpHeaders } from 'http'

import * as config from 'server/config'
import * as db from 'server/db'
import * as options from 'options'
import log from 'utils/logger'


export type UserId = string;

export type Account = {
  id: UserId;
  nick: string;
  guest: boolean;
};

/*
 * called when a guest signs in, after their data has moved to their account
 */
type LinkCallback = (guest: UserId, account: UserId) => void;
let on_link: LinkCallback = () => {};
export const set_on_link = (cb: LinkCallback) => { on_link = cb; };

export const auth = betterAuth({
  baseURL: config.public_url,
  secret: config.auth_secret,
  database: db.pool,

  // people change their names with /api/set_nick, which checks them
  disabledPaths: ['/update-user'],

  session: {
    expiresIn: options.session_expiry / 1000,
    updateAge: 60 * 60 * 24,
  },
  account: {
    encryptOAuthTokens: true,
  },
  socialProviders: config.google === null ? {} : {
    google: {
      ...config.google,
      prompt: 'select_account',
      mapProfileToUser: profile => ({
        name: (profile.given_name || profile.name || options.default_nick)
          .slice(0, options.nick_limit),
      }),
    },
  },
  plugins: [
    anonymous({
      generateName: () => options.default_nick,
      onLinkAccount: ({anonymousUser, newUser}) =>
        link_guest(anonymousUser.user, newUser.user),
    }),
  ],
  rateLimit: {
    // friends in the same room share an ip address
    customRules: {'/sign-in/*': {window: 60, max: 60}},
  },
  advanced: {
    database: {generateId: 'uuid'},
  },
});

/*
 * create or update the library's own tables
 */
export async function migrate() {
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
}

/*
 * who is making this request?
 */
export async function get_account(
  headers: IncomingHttpHeaders
): Promise<null | Account> {
  const res = await auth.api.getSession({headers: fromNodeHeaders(headers)});
  if (res === null) return null;
  return {
    id: res.user.id,
    nick: res.user.name.slice(0, options.nick_limit),
    guest: res.user.isAnonymous ?? false,
  };
}

export async function set_nick(id: UserId, nick: string) {
  await db.pool.query(
    'UPDATE "user" SET name = $2, "updatedAt" = NOW() WHERE id = $1',
    [id, nick]
  );
}

/*
 * move everything a guest has done over to the account they signed in to
 *
 * the guest is deleted afterwards
 */
async function link_guest(
  guest: {id: UserId, name: string},
  account: {id: UserId, createdAt: Date},
) {
  const ids = [guest.id, account.id];

  await db.transaction(async query => {
    // if they were already playing in one of the guest's games, leave the
    // guest's seat alone rather than have them play twice
    await query(`
      UPDATE participation p SET principal = $2
      WHERE principal = $1 AND NOT EXISTS (
        SELECT FROM participation WHERE game = p.game AND principal = $2
      )`, ids
    );
    await query('UPDATE games SET owner = $2 WHERE owner = $1', ids);
    await query(`
      UPDATE history_players p SET user_id = $2
      WHERE user_id = $1 AND NOT EXISTS (
        SELECT FROM history_players q
        JOIN history_rounds r ON r.id = q.round
        WHERE q.user_id = $2 AND r.game = (
          SELECT game FROM history_rounds WHERE id = p.round
        )
      )`, ids
    );

    // keep the name they picked for themselves if this is a new account
    const is_new = Date.now() - account.createdAt.getTime() < 60_000;
    if (is_new && guest.name !== options.default_nick) {
      await query(
        'UPDATE "user" SET name = $2 WHERE id = $1',
        [account.id, guest.name]
      );
    }
  });
  on_link(guest.id, account.id);

  log.info('guest signed in', {guest: guest.id, account: account.id});
}
