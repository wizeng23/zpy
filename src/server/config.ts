/*
 * server settings from the environment
 */

const { env } = process;

/*
 * port to listen on
 */
export const port: number = Number(env.PORT ?? 8080);

/*
 * where players reach this server; used for link previews and sign-in
 */
export const public_url: string =
  (env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/$/, '');

/*
 * key for signing login cookies; changing it signs everyone out
 */
export const auth_secret: string = (() => {
  if (env.AUTH_SECRET) return env.AUTH_SECRET;
  if (env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET must be set in production');
  }
  return 'only for local development, not a secret';
})();

/*
 * google sign-in credentials; without them, everyone plays as a guest
 */
export const google: null | {clientId: string, clientSecret: string} =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      }
    : null;

/*
 * how long a game can go unused before we drop it from memory, in ms
 *
 * it stays in the database, so people can always come back to it
 */
export const unload_after: number =
  Number(env.UNLOAD_AFTER ?? 1000 * 60 * 60); // 1 hour
