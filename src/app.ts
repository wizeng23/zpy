import * as ZPYEngine from 'lib/zpy/engine'

import { GameServer, GameId } from 'server/server'
import * as db from 'server/db'
import * as accounts from 'server/auth'
import * as history from 'server/history'
import * as migrations from 'server/migrations'
import { session_regex } from 'server/types'

import { ZPY } from 'lib/zpy/zpy'

import { toNodeHandler } from 'better-auth/node'
import express, { Request, Response } from 'express'
import * as HTTP from 'http'
import { readFile } from 'fs/promises'

import * as config from 'server/config'
import * as options from 'options'
import assert from 'utils/assert'
import log from 'utils/logger'


const app = express();

// we expect to sit behind exactly one reverse proxy
app.set('trust proxy', 1);

app.get('/healthz', async (req, res) => {
  await db.pool.query('SELECT 1');
  res.send('ok');
});

app.get(
  [
    '/',
    '/stats',
    '/history',
    new RegExp(`^/(zpy|history)/${session_regex.source}/?$`, 'i'),
  ],
  async (req, res) => {
    const html = await readFile('dist/ui/index.html', 'utf8');
    res.type('html').send(
      html.replaceAll('__PUBLIC_URL__', config.public_url)
    );
  }
);

// these filenames contain a content hash
app.use('/build', express.static('dist/ui/build', {
  immutable: true,
  maxAge: '1y',
}));
app.use('/static', express.static('dist/ui/static', {maxAge: '1d'}));

// this has to come before express.json(), since it reads request bodies itself
app.all('/api/auth/*splat', toNodeHandler(accounts.auth));

app.use(express.json());

const server = HTTP.createServer(app);
const gs = new GameServer(ZPYEngine, server, "zpy", history);

accounts.set_on_link((guest, account) => gs.relink(guest, account));

/*
 * wrap a handler that's only for people with an account, guests included
 */
const authed = (
  handler: (
    account: accounts.Account,
    req: Request,
    res: Response
  ) => void | Promise<void>
) => async (req: Request, res: Response) => {
  const account = await accounts.get_account(req.headers);
  if (account === null) {
    res.sendStatus(401);
    return;
  }
  await handler(account, req, res);
};

///////////////////////////////////////////////////////////////////////////////

/*
 * who the client is, and how they can sign in
 */
app.get('/api/me', async (req, res) => {
  res.send({
    account: await accounts.get_account(req.headers),
    google: config.google !== null,
  });
});

/*
 * change the client's nickname, including in the games they're in
 */
app.post('/api/set_nick', authed(async (account, req, res) => {
  const nick = req.body?.nick;
  if (typeof nick !== 'string' ||
      nick.trim() === '' ||
      nick.length > options.nick_limit) {
    res.send(false);
    return;
  }
  await accounts.set_nick(account.id, nick.trim());
  gs.rename(account.id, nick.trim());
  res.send(true);
}));

/*
 * start a new game
 */
app.post('/api/new_game', authed((account, req, res) => {
  const game_id = gs.begin_game(ZPY.default_rules, account.id);

  log.info('game creation', {
    game: game_id,
    owner: account.id,
  });
  res.send(game_id);
}));

app.get('/api/stats', authed(async (account, req, res) => {
  res.send(await history.get_stats(account.id));
}));

app.get('/api/history', authed(async (account, req, res) => {
  res.send(await history.get_games(account.id));
}));

app.get('/api/history/:game_id', authed(async (account, req, res) => {
  const game = await history.get_game(account.id, req.params.game_id as string);
  if (game === null) {
    res.sendStatus(404);
    return;
  }
  res.send(game);
}));

///////////////////////////////////////////////////////////////////////////////

await db.wait_until_ready();
await db.exclusively(async () => {
  await accounts.migrate();
  await migrations.migrate(); // these refer to the account tables
});

server.listen(config.port, () => {
  log.info(`listening on port ${config.port}`);
});

///////////////////////////////////////////////////////////////////////////////

/*
 * graceful shutdown: snapshot all games
 */
async function shutdown() {
  log.info('server going down');

  await Promise.all(Object.values(gs.games).map(
    game => game.snapshot()
  ));
  log.info('server snapshot complete');
}

let shutting_down = false;

async function signal_handler(signal: NodeJS.Signals) {
  if (shutting_down) return;
  shutting_down = true;

  log.info('signal handled', {signal});
  await shutdown();

  process.exit(0);
}

process.on('SIGINT', signal_handler);
process.on('SIGTERM', signal_handler);
