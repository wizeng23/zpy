ZPY
===

ZPY is an online implementation of the Chinese playing card game "zhao peng
you", a.k.a. "找朋友", "finding friends", "拖拉机", or "tractor".  it is the
fluid partnership variant of the game outlined [here][wk].

the author's ZPY server can be found at [https://zpy.mxawng.com][zpy].

local development
-----------------

you'll need node 26 (see `.nvmrc`) and docker, which runs the database.

    npm install
    npm run dev

then open http://localhost:5173.  the page and the server both reload when you
change something, and running games survive the reload.  to play against
yourself, open the game in several browser profiles or private windows; tabs in
the same window all count as the same player.

to use your own postgres instead of docker, set `ZPY_DATABASE_URL`.

everyone plays as a guest unless you set up google sign-in; see below.

testing
-------

    npm test            # game rules
    npm run test:bots   # bots playing whole rounds; checks history and stats
    npm run test:e2e    # browsers playing and signing in on a real server
    npm run check       # everything, including types

the browser tests need `npx playwright install chromium` once.  set `DEBUG=1` to
see the server's logs.

hosting
-------

ZPY is one docker image plus a postgres database.  it's configured with
environment variables:

- `DATABASE_URL`: the postgres to use
- `PUBLIC_URL`: where players reach the site, e.g., `https://zpy.example.com`;
  used for link previews and sign-in
- `AUTH_SECRET`: a long random string for signing login cookies, e.g., from
  `openssl rand -base64 33`; changing it signs everyone out
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: optional; see below
- `PORT`: defaults to 8080

run exactly one instance, since games live in its memory.  it saves them to the
database a couple of seconds after each change, and when it gets a SIGTERM.
in production, it must be served over https.

`railway.json` sets all this up on [railway][rw]:

    railway login
    railway init --name tractor
    railway add --database postgres
    railway add --service tractor
    railway variable set --service tractor 'DATABASE_URL=${{Postgres.DATABASE_URL}}'
    railway up --service tractor
    railway domain --service tractor

then set `PUBLIC_URL` to `https://${{RAILWAY_PUBLIC_DOMAIN}}`, and
`AUTH_SECRET`.

google sign-in
--------------

create an oauth client of type "web application" in the [google cloud
console][gc], with these authorized redirect uris:

    http://localhost:5173/api/auth/callback/google
    https://<your domain>/api/auth/callback/google

then set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, either on the server or,
for local development, in a file called `.env`.  the sign-in buttons show up
once both are set.


[wk]: https://en.wikipedia.org/wiki/Sheng_ji
[zpy]: https://zpy.mxawng.com
[rw]: https://railway.com
[gc]: https://console.cloud.google.com/auth/clients
