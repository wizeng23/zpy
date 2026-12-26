/*
 * Webserver implementation, wrapped around a generic game engine.
 */

import * as P from 'protocol/protocol'
import * as wscode from 'protocol/code'
import { Engine } from 'protocol/engine'

import * as server_config from 'server/config'
import * as db from 'server/db'
import { session_regex } from 'server/types'
import { Account, get_account } from 'server/auth'

import { o_map } from 'utils/array'
import { isOK, isErr } from 'utils/result'

import { WebSocket, WebSocketServer } from 'ws'
import * as http from 'http'
import * as net from 'net'
import { randomUUID } from 'crypto'

import * as options from 'options'
import assert from 'utils/assert'
import log from 'utils/logger'

export type GameId = string;
export type Principal = Account['id'];


/*
 * optional permanent record of what happens in games
 *
 * see server/history.ts
 */
export interface Recorder<State, Intent, Event> {
  observe: (
    state: State,
    intent: Intent
  ) => null | ((after: State) => null | Event);

  record: (
    game: GameId,
    users: Record<Principal, P.User>,
    ev: Event
  ) => Promise<void>;
}


class Client {
  principal: Principal;
  // nickname as of when they connected
  nick: string;
  user: P.User | null;
  sync: boolean;
  socket: WebSocket;
  pingTimer: ReturnType<typeof setTimeout> | null = null;
  // when they last sent a reaction
  reacted_at: number = 0;

  constructor(
    account: Account,
    socket: WebSocket,
  ) {
    this.principal = account.id;
    this.nick = account.nick;
    this.user = null;
    this.sync = false;
    this.socket = socket;
    this.resetPingTimer();
  }

  resetPingTimer(): void {
    if (this.pingTimer !== null) {
      clearTimeout(this.pingTimer);
    }
    this.pingTimer = setTimeout(() => this.ping(), options.ping_interval);
  }

  ping(): void {
    this.socket.ping();
    this.resetPingTimer();
  }

  send(msg: string): void {
    this.socket.send(msg);
    this.resetPingTimer();
  }

  close(): void {
    clearTimeout(this.pingTimer);
    this.socket.close(wscode.DONE);
  }

  log_entry() {
    return {
      session: this.principal,
      uid: this.user?.id ?? null,
      nick: this.user?.nick ?? '<unknown>',
    };
  }
};

/*
 * the server-side protocol monkey
 *
 * this manages the network communication w/ the clients and shovels updates
 * into the game engine as appropriate.
 */
class Game<
  Config,
  Intent,
  State,
  Action,
  ClientState,
  Effect,
  UpdateError,
  Eng extends Engine<
    Config,
    Intent,
    State,
    Action,
    ClientState,
    Effect,
    UpdateError
  >
> {
  id: GameId;
  engine: Eng;
  config: Config;
  owner: Principal;
  state: State;

  // currently connected clients; possibly more than 1 per principal
  clients: Client[] = [];

  // user corresponding to each principal we've seen; guaranteed to alias the
  // `user` field of each Client of said principal
  users: Record<Principal, P.User> = {};

  // next user id to allocate
  next_uid: number = 0;

  // see Recorder
  recorder?: Recorder<State, Intent, any>;

  // shared with GameServer
  participation: Record<Principal, Set<GameId>>;

  // setTimeout() result for expiring this game
  expiry_timer: null | ReturnType<typeof setTimeout> = null;

  // setTimeout() result for saving this game
  save_timer: null | ReturnType<typeof setTimeout> = null;

  // database writes for this game; each one waits for those before it
  writes: Promise<unknown> = Promise.resolve();

  // removes this game from the server's memory
  on_unload: () => void;

  /*
   * start a new game w/ no players
   *
   * the principal identifies the player who will be marked as the game owner
   * once they join
   */
  constructor(
    id: GameId,
    engine: Eng,
    config: Config,
    owner: Principal,
    participation: Record<Principal, Set<GameId>>,
    on_unload: () => void,
    state?: State,
    users?: Record<Principal, P.User>,
    recorder?: Recorder<State, Intent, any>,
  ) {
    this.id = id;
    this.engine = engine;
    this.config = config;
    this.owner = owner;
    this.participation = participation;
    this.on_unload = on_unload;
    this.state = state ?? this.engine.init(config);
    this.users = users ?? {};
    this.next_uid = Math.max(-1, ...Object.values(this.users).map(u => u.id)) + 1;
    this.recorder = recorder;

    this.reset_expiry();
  }

  /*
   * restart the countdown to unloading this game
   */
  private reset_expiry() {
    if (this.expiry_timer !== null) {
      clearTimeout(this.expiry_timer);
    }
    this.expiry_timer = setTimeout(() => this.unload(), server_config.unload_after);
  }

  /*
   * save this game soon
   *
   * changes come in bursts, so this waits for a moment to save them together
   */
  private save_soon() {
    if (this.save_timer !== null) return;
    this.save_timer = setTimeout(() => this.snapshot(), options.save_delay);
  }

  /////////////////////////////////////////////////////////////////////////////

  /*
   * process a hello message from a client
   *
   * this marks them as present but not yet synchronized; they won't receive
   * updates until they ask for a reset
   */
  hello(source: Client): void {
    const sid = source.principal;
    const nick = source.nick;
    const known = sid in this.users;

    if (!known) {
      // new principal; conjure a user object for them
      this.users[sid] = {
        id: this.next_uid++,
        nick: nick,
      };
    }
    // this is relevant if either (a) the user changed their nick in another
    // game before they reconnected, or (b) this game was freshly loaded from a
    // snapshot
    this.users[sid].nick = nick;

    source.user = this.users[sid];

    // help the game server track the games each principal belongs to
    //
    // we do this unconditionally because (a) the known users might have been
    // retrieved from a snapshot, and this might be the first time the client
    // has said hello in this instance of the server, and (b) we remove users
    // when their last client disconnects, so we potentially need to add them
    // back.
    this.participation[sid] = this.participation[sid] ?? new Set();
    this.participation[sid].add(this.id);

    log.info('client hello', {
      ...source.log_entry(),
      game: this.id,
      rejoin: known,
    });

    source.send(JSON.stringify(
      P.Hello.encode({
        verb: "hello",
        you: source.user,
      })
    ));

    this.broadcast(source, {
      verb: known ? "user:rejoin" : "user:join",
      who: source.user,
    });
    if (!known) this.save_soon();
  }

  /*
   * process an update request from a client
   *
   * the response will be marked w/ the transaction id provided here; either as
   * an update messsage after we handle the update or as a reject message
   *
   * this function also handles translated protocol action broadcasts
   */
  update(source: Client, tx: P.TxID, intent: Intent) {
    const recording = this.recorder?.observe(this.state, intent) ?? null;

    const result = this.engine.larp(
      this.state,
      intent,
      source.user,
      Object.values(this.users),
    );

    if (isErr(result)) {
      if (!source.sync) return;

      const UpdateReject = P.UpdateReject(this.engine.UpdateError);

      source.send(JSON.stringify(
        UpdateReject.encode({
          verb: "reject",
          tx: tx,
          reason: result.err,
        })
      ));
      return;
    }
    const [state, effects] = result.ok;

    this.state = state;
    this.reset_expiry();
    this.save_soon();

    const ev = recording?.(state) ?? null;
    if (ev !== null) {
      this.write('history', () => this.recorder.record(this.id, this.users, ev));
    }

    for (let client of this.clients) {
      if (!client.sync) continue;
      if (!(client.user.id in effects)) continue;

      const for_tx = client === source ? tx : null;

      const Update = P.Update(this.engine.Effect(this.state));

      client.send(JSON.stringify(
        Update.encode({
          verb: "update",
          tx: for_tx,
          command: {
            kind: "engine",
            effect: effects[client.user.id],
          },
        })
      ));
    }
  }

  /*
   * process a reset request from a client; we simply need to forward that
   * client's state
   */
  reset(client: Client) {
    const cs = this.engine.redact(this.state, client.user);

    const Reset = P.Reset(this.engine.ClientState);

    client.send(JSON.stringify(
      Reset.encode({
        verb: "reset",
        state: cs,
        who: Object.values(this.users),
      })
    ));
    client.sync = true;
  }

  /*
   * after we are finished w/ a client session, close their socket and remove
   * them from the list of clients, and notify all clients appropriately
   */
  dispose(victim: Client) {
    // we get here again when a socket that we closed finishes closing
    if (!this.clients.includes(victim)) return;

    const sid = victim.principal;

    // remove the victim client
    victim.sync = false;
    victim.close();
    this.clients.splice(this.clients.indexOf(victim), 1);

    log.info('client dispose', {
      ...victim.log_entry(),
      game: this.id,
    });

    // if `victim` was the last client for a principal, mark that they're no
    // longer participating in this game
    if (!this.clients.find(cl => cl.principal === sid)) {
      // this is unset if they left before saying hello
      this.participation[sid]?.delete(this.id);
    }

    // if no user was assigned yet, there's no reason to broadcast a part.
    // likewise if they still have the game open somewhere else
    if (victim.user === null) return;
    if (this.clients.find(cl => cl.user?.id === victim.user.id)) return;

    // broadcast the part.  de-syncing the victim above prevents us from
    // attempting to send messages over the closed socket.
    this.broadcast(victim, {
      verb: "user:part",
      id: victim.user.id,
    });
  }

  /*
   * process a bye request from a client: simply reply 'bye' and disconnect
   */
  bye(client: Client, reason: null | string = null) {
    client.send(JSON.stringify(
      P.Bye.encode({
        verb: "bye",
        reason,
      })
    ));
    this.dispose(client);
  }

  /*
   * kick a naughty client by sending them 'bye' and disconnecting
   */
  kick(client: Client, reason: string) {
    log.info('kick', {
      ...client.log_entry(),
      game: this.id,
      reason
    });
    this.bye(client, reason);
  }

  /*
   * register and broadcast a nickname change for the user of `principal`
   */
  rename(principal: Principal, nick: string) {
    const user = this.users[principal] ?? null;
    if (user === null) return;

    user.nick = nick;

    const source = this.clients.find(cl => cl.principal === principal);
    if (!source) return;

    this.broadcast(source, {
      verb: "user:nick",
      who: user,
    });
  }

  /*
   * show everyone a reaction, unless the sender is going too fast
   */
  react(source: Client, reaction: P.Reaction) {
    const now = Date.now();
    if (now - source.reacted_at < options.reaction_interval) return;
    source.reacted_at = now;

    this.broadcast(source, {
      verb: "user:react",
      id: source.user.id,
      reaction,
    });
  }

  /*
   * hand everything belonging to `from` over to `to`
   *
   * this is for guests signing in to an account.  if the account is already in
   * this game, the guest's seat stays behind.
   */
  relink(from: Principal, to: Principal) {
    if (this.owner === from) this.owner = to;
    if (!(from in this.users) || to in this.users) return;

    this.users[to] = this.users[from];
    delete this.users[from];

    for (let client of this.clients) {
      if (client.principal === from) client.principal = to;
    }
    if (this.participation[from]?.delete(this.id)) {
      (this.participation[to] ??= new Set()).add(this.id);
    }
    this.save_soon();
  }

  /*
   * broadcast a protocol action, including any associated engine effect
   */
  broadcast(source: Client, pa: P.ProtocolAction) {
    const Update = P.Update(this.engine.Effect(this.state));

    const update = JSON.stringify(
      Update.encode({
        verb: "update",
        tx: null,
        command: {
          kind: "protocol",
          effect: pa,
        },
      })
    );

    for (let client of this.clients) {
      if (!client.sync) continue;
      client.send(update);
    }

    // engine action follows protocol action
    const intent = this.engine.translate(this.state, pa, source.user);
    if (intent !== null) this.update(source, null, intent);
  }

  /*
   * handle a new connection for the given session and websocket
   *
   * the game takes ownership of the websocket at this point
   */
  connect(account: Account, sock: WebSocket) {
    const client = new Client(account, sock);
    this.clients.push(client);

    // ws closes the socket after an error, so all we have to do is not crash
    sock.on('error', err => {
      log.error('socket error', {...client.log_entry(), message: err.message});
    });

    // check the active games limit.  we do this after setting up the client
    // because this.kick() assumes the client has been materialized in our data
    // structures.
    if (this.participation[account.id]?.size >= options.max_games) {
      return this.kick(
        client,
        `limit ${options.max_games} concurrent games`,
      );
    }

    sock.on('message', data => {
      let d: unknown;
      try {
        d = JSON.parse(data.toString());
      } catch (err) {
        return this.kick(client, 'invalid msg');
      }
      const ClientMessage = P.ClientMessage(this.engine.Intent(this.state));

      P.on_decode(ClientMessage, d, msg => {
        if (client.user === null &&
            msg.verb !== "req:hello" &&
            msg.verb !== "req:bye") {
          return this.kick(client, 'say hello first');
        }
        switch (msg.verb) {
          case "req:bye": this.bye(client); break;
          case "req:hello": this.hello(client); break;
          case "req:reset": this.reset(client); break
          case "req:update": this.update(client, msg.tx, msg.intent); break;
          case "req:react": this.react(client, msg.reaction); break;
        }
      }, (e: any) => {
        log.error('failed to decode client message', {
          ...client.log_entry(),
          game: this.id,
          msg: d,
          draw: P.draw_error(e),
        });
        this.kick(client, 'invalid msg');
      });
    });

    sock.on('close', (code: number, reason: Buffer) => {
      log.info('socket close', {
        code, reason: reason.toString(), ...client.log_entry()});
      this.dispose(client);
    });
  }

  /*
   * queue up a database write; resolves to whether it worked
   *
   * failures get logged, and don't interrupt the game
   */
  private write(what: string, fn: () => Promise<void>): Promise<boolean> {
    const result = this.writes.then(fn).then(
      () => true,
      err => {
        log.error(`${what} write failed: `, err);
        return false;
      }
    );
    this.writes = result;
    return result;
  }

  /*
   * write state into persistent storage; resolves to whether it worked
   */
  snapshot(): Promise<boolean> {
    if (this.save_timer !== null) {
      clearTimeout(this.save_timer);
      this.save_timer = null;
    }
    return this.write('snapshot', () => this.save());
  }

  private async save() {
    const config = this.engine.Config.encode(this.config);
    const state = this.engine.State.encode(this.state);
    const user_rows = o_map(
      this.users,
      (principal, user) => [this.id, principal, user.id, user.nick]
    );

    await db.transaction(async query => {
      await query(
        'INSERT INTO games (id, config, owner, state, ts) ' +
        'VALUES ($1, $2, $3, $4, NOW()) ' +
        'ON CONFLICT (id) DO ' +
        'UPDATE SET config = $2, owner = $3, state = $4, ts = NOW()',
        [this.id, config, this.owner, state]
      );
      await query('DELETE FROM participation WHERE game = $1', [this.id]);

      if (user_rows.length > 0) {
        await query(db.format(
          'INSERT INTO participation (game, principal, uid, nick) VALUES %L',
          user_rows,
        ));
      }
    });
  }

  /*
   * save this game and drop it from memory, once nobody's using it
   *
   * it gets loaded again when someone comes back to it
   */
  private async unload() {
    let saved = false;

    if (this.clients.length === 0) {
      saved = await this.snapshot();
    }
    // someone may have come back while we were saving
    if (!saved || this.clients.length > 0 || this.save_timer !== null) {
      this.reset_expiry();
      return;
    }
    clearTimeout(this.expiry_timer);
    this.on_unload();
  }
}

/*
 * a websocket server that can handle multiple games for a given engine
 */
export class GameServer<
  Config,
  Intent,
  State,
  Action,
  ClientState,
  Effect,
  UpdateError,
  Eng extends Engine<
    Config,
    Intent,
    State,
    Action,
    ClientState,
    Effect,
    UpdateError
  >
> {
  engine: Eng;
  ws: WebSocketServer;
  recorder?: Recorder<State, Intent, any>;

  games: Record<
    GameId,
    Game<Config, Intent, State, Action, ClientState, Effect, UpdateError, Eng>
  > = {};

  // all the games a given principal is a part of
  participation: Record<Principal, Set<GameId>> = {};

  /*
   * attach to the provided http server to handle upgrade requests
   */
  constructor(
    engine: Eng,
    server: http.Server,
    url_pref: string,
    recorder?: Recorder<State, Intent, any>,
  ) {
    this.engine = engine;
    this.recorder = recorder;
    this.ws = new WebSocketServer({noServer: true});

    server.on('upgrade', async (
      req: http.IncomingMessage,
      sock: net.Socket,
      head: Buffer,
    ) => {
      // an error without a handler would take down the whole server.  ws takes
      // over once the upgrade is done.
      sock.on('error', err => {
        log.error('socket error during upgrade', {message: err.message});
      });
      try {
        await this.upgrade(req, sock, head, url_pref);
      } catch (err) {
        log.error('websocket upgrade failure: ', err);
        sock.destroy();
      }
    });

    this.ws.on('connection', (
      ws: WebSocket,
      req: http.IncomingMessage,
      game: Game<Config, Intent, State, Action,
                 ClientState, Effect, UpdateError, Eng>,
      account: Account
    ) => {
      return game.connect(account, ws);
    });
  }

  /*
   * connect a websocket request to the game it's for
   */
  private async upgrade(
    req: http.IncomingMessage,
    sock: net.Socket,
    head: Buffer,
    url_pref: string,
  ) {
    const bail = (reason: string, details?: object) => {
      log.error('websocket upgrade failure', {...details, reason});

      this.ws.handleUpgrade(req, sock, head, (ws: WebSocket) => {
        ws.on('error', () => {}); // we're hanging up on them anyway
        ws.close(wscode.REJECT, reason);
      });
    };

    // is the url cromulent.  besides looking nice, this keeps names like
    // "constructor" away from our tables of games
    const matches = req.url.match(
      new RegExp(`^/${url_pref}/(${session_regex.source})/$`)
    );
    if (matches === null) {
      return bail('invalid uri', {uri: req.url});
    }

    // is this someone we know about
    const account = await get_account(req.headers);
    if (account === null) {
      return bail("no principal provided (log in first)");
    }

    // is the game a real thing
    const game_id = matches[1];
    const game = await this.fetch_game(game_id);
    if (game === null) {
      return bail(`no such game: ${game_id}`, {game: game_id});
    }

    this.ws.handleUpgrade(req, sock, head, (ws: WebSocket) => {
      this.ws.emit('connection', ws, req, game, account);
    });
  }

  /*
   * make a new room for a game with the given owner
   *
   * returns the game id
   */
  begin_game(cfg: Config, owner: Principal): GameId {
    const id = randomUUID();

    this.games[id] = new Game(
      id,
      this.engine,
      cfg,
      owner,
      this.participation,
      () => this.unload_game(id),
      undefined,
      undefined,
      this.recorder,
    );
    return id;
  }

  /*
   * obtain a game, possibly deserializing it from a snapshot
   */
  async fetch_game(id: GameId): Promise<null | Game<
    Config, Intent, State, Action,
    ClientState, Effect, UpdateError, Eng
  >> {
    if (id in this.games) return this.games[id];

    const games_res = await (async () => {
      try {
        return await db.pool.query('SELECT * FROM games WHERE id = $1', [id]);
      } catch (err) {
        log.error('snapshot retrieval failed (games): ', err);
      }
      return null;
    })();
    if (games_res === null) return null;

    if (games_res.rows.length !== 1) return null;
    const row = games_res.rows[0];

    const config = P.on_decode(
      this.engine.Config, row.config,
      (config: Config) => config,
      (e: any): null => {
        log.error('snapshot decode failed', {
          game: id,
          draw: P.draw_error(e),
          column: 'config',
        });
        return null;
      }
    );
    if (config === null) return null;

    const state = P.on_decode(
      this.engine.State, row.state,
      (state: State) => state,
      (e: any): null => {
        log.error('snapshot decode failed', {
          game: id,
          draw: P.draw_error(e),
          column: 'state',
        });
        return null;
      }
    );
    if (state === null) return null;

    const prtc_res = await (async() => {
      try {
        return await db.pool.query(
          'SELECT * FROM participation WHERE game = $1',
          [id]
        );
      } catch (err) {
        log.error('snapshot retrieval failed (participation): ', err);
      }
    })();
    if (prtc_res === null) return null;

    const users: Record<Principal, P.User> = Object.fromEntries(
      prtc_res.rows.map(
        ({principal, uid, nick}) => [principal, {id: uid, nick}]
      )
    );
    log.info('snapshot decode succeeded', {game: id});

    // note that we have to check for the presence of `id` again, because async
    return this.games[id] = this.games[id] ?? new Game(
      id,
      this.engine,
      config,
      row.owner,
      this.participation,
      () => this.unload_game(id),
      state,
      users,
      this.recorder,
    );
  }

  /*
   * forget about a game that's been saved
   */
  private unload_game(id: GameId) {
    log.info('game unloaded', {game: id});

    for (const principal in this.games[id].users) {
      this.participation[principal]?.delete(id);
    }
    delete this.games[id];
  }

  /*
   * move a guest's games over to the account they signed in to
   */
  relink(from: Principal, to: Principal) {
    for (const game of Object.values(this.games)) game.relink(from, to);
  }

  /*
   * propagate a nick change to all live games
   */
  rename(principal: Principal, nick: string) {
    const gids: Iterable<GameId> = this.participation[principal] ?? [];

    for (const gid of gids) {
      this.games[gid]?.rename(principal, nick);
    }
  }
};
