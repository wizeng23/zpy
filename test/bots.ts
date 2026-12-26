/*
 * bots playing whole rounds against a real server, using the real client
 *
 * needs a build and a database; use `npm run test:bots`
 */
import { CardBase, Rank, Suit } from 'lib/zpy/cards'
import { Play } from 'lib/zpy/trick'
import { ZPY } from 'lib/zpy/zpy'
import * as ZPYEngine from 'lib/zpy/engine'
import { GameClient } from 'protocol/client'
import * as H from 'protocol/history'
import type { Client } from 'components/zpy/common'

import { Server, new_guest } from '../e2e/server'
import { local_url } from '../scripts/db.mjs'

import {describe, it, before, after} from 'node:test'
import {expect} from 'chai'
import pg from 'pg'
import { WebSocket } from 'ws'

const server = new Server(8182);
const db = new pg.Pool({connectionString: local_url});

// the client expects to be in a browser
(globalThis as any).document = {
  location: {protocol: 'http:', host: `localhost:${server.port}`},
};
console.assert = () => {};


class Bot {
  client: Client;
  rejected: number = 0;
  // moves for the owner to make before starting the game
  setup: ((bot: Bot) => ZPYEngine.Intent)[] = [];

  constructor(readonly cookie: string, readonly game: string) {
    (globalThis as any).WebSocket = class extends WebSocket {
      constructor(url: string) { super(url, {headers: {cookie}}); }
    };
    this.client = new GameClient(ZPYEngine, 'zpy', game, 'ignored');
    this.client.onReset = null;
  }

  get me() { return this.client.me.id; }
  get zpy() { return this.client.state; }
  get ready() {
    return this.client.status === 'sync' &&
           this.zpy !== null &&
           Object.keys(this.client.pending).length === 0;
  }

  attempt(intent: ZPYEngine.Intent) {
    this.client.attempt(
      intent,
      () => { this.rejected = 0; },
      () => { ++this.rejected; },
    );
  }

  act() {
    if (!this.ready) return;
    const {me, zpy} = this;

    switch (zpy.phase) {
      case ZPY.Phase.INIT:
        if (!zpy.players.includes(me)) {
          return this.attempt({kind: 'add_player', args: [me]});
        }
        if (me === zpy.owner && zpy.players.length === 4) {
          if (this.setup.length > 0) return this.attempt(this.setup.shift()(this));
          this.attempt({kind: 'start_game', args: [me]});
        }
        break;
      case ZPY.Phase.DRAW:
        if (zpy.is_current(me)) this.attempt({kind: 'draw_card', args: [me]});
        break;
      case ZPY.Phase.PREPARE:
        if (!zpy.consensus.has(me)) this.attempt({kind: 'ready', args: [me]});
        break;
      case ZPY.Phase.KITTY:
        if (me === zpy.host) {
          this.attempt({kind: 'replace_kitty', args: [me, zpy.kitty]});
        }
        break;
      case ZPY.Phase.FRIEND:
        if (me === zpy.host) {
          const suit = zpy.tr.suit === Suit.CLUBS ? Suit.SPADES : Suit.CLUBS;
          const rank = zpy.tr.rank === Rank.A ? Rank.K : Rank.A;
          this.attempt({
            kind: 'call_friends',
            args: [me, [[new CardBase(suit, rank), 1]]],
          });
        }
        break;
      case ZPY.Phase.LEAD:
        if (me === zpy.leader) {
          this.attempt({kind: 'lead_play', args: [me, this.play(0).fl()]});
        }
        break;
      case ZPY.Phase.FOLLOW:
        if (zpy.trick_over()) {
          if (me === zpy.winning) {
            this.attempt({kind: 'collect_trick', args: [me]});
          }
        } else if (zpy.is_current(me)) {
          // try every card until one is legal
          this.attempt({
            kind: 'follow_lead', args: [me, this.play(this.rejected)]
          });
        }
        break;
      case ZPY.Phase.FINISH:
        if (me === zpy.host) this.attempt({kind: 'end_round', args: [me]});
        break;
      case ZPY.Phase.WAIT:
        if (me !== zpy.host) {
          if (!zpy.consensus.has(me)) {
            this.attempt({kind: 'next_ready', args: [me]});
          }
        } else if (zpy.has_consensus()) {
          this.attempt({kind: 'next_round', args: [me]});
        }
        break;
    }
  }

  play(i: number): Play {
    return Play.extract([this.zpy.hand(this.me)[i]], this.zpy.tr);
  }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/*
 * have `bots` play until `done`
 */
async function play(bots: Bot[], done: () => boolean) {
  const deadline = Date.now() + 30_000;
  while (!done()) {
    if (Date.now() > deadline) {
      throw new Error(`stuck: ${bots.map(b => ZPY.Phase[b.zpy?.phase])}`);
    }
    for (const b of bots) b.act();
    await sleep(1);
  }
}

async function get<T>(path: string, cookie: string): Promise<T> {
  const res = await fetch(`${server.url}/api/${path}`, {headers: {cookie}});
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return await res.json() as T;
}

describe('games with bots', () => {
  let game: string;
  let cookies: string[];
  let bots: Bot[];

  before(async () => {
    await server.start();
    cookies = await Promise.all(
      Array.from({length: 4}, () => new_guest(server.url))
    );
    const res = await fetch(`${server.url}/api/new_game`, {
      method: 'POST', headers: {cookie: cookies[0]},
    });
    game = await res.text();
    bots = cookies.map(c => new Bot(c, game));
  });
  after(async () => {
    for (const b of bots) b.client.close();
    await server.stop();
    await db.end();
  });

  it('records rounds', async () => {
    await play(bots, () => bots.every(b =>
      b.ready && b.zpy.round === 2 && b.zpy.phase > ZPY.Phase.WAIT - 1
    ));
    await sleep(300); // for the last write

    const detail = await get<H.GameDetail>(`history/${game}`, cookies[0]);
    expect(detail.over).to.equal(false);
    expect(detail.players).to.have.length(4);
    expect(detail.players.filter(p => p.me)).to.have.length(1);
    expect(detail.history.map(r => r.number)).to.deep.equal([1, 2]);

    for (const r of detail.history) {
      const sum = (f: (p: typeof r.players[number]) => number) =>
        r.players.reduce((n, p) => n + f(p), 0);

      // 2 decks have 200 points
      const kitty = r.kitty.reduce(
        (n, [suit, rank]) => n + new CardBase(suit, rank).point_value(), 0
      );
      expect(r.tricks).to.have.length(25);
      expect(sum(p => p.tricks)).to.equal(25);
      expect(sum(p => p.points) + kitty).to.equal(200);
      expect(r.tricks.reduce((n, t) => n + t.points, 0) + kitty).to.equal(200);
      expect(r.tricks.flatMap(t => t.plays.flatMap(([_, cards]) => cards)))
        .to.have.length(100);

      expect(r.atk_points).to.equal(r.kitty_points + r.players
        .filter(p => p.team === 'attacking')
        .reduce((n, p) => n + p.points, 0));
      expect(r.winner).to.equal(r.atk_points >= 80 ? 'attacking' : 'host');
      expect(r.players.find(p => p.uid === r.host).team).to.equal('host');
      for (const p of r.players) {
        if (p.team !== r.winner) expect(p.climb).to.equal(0);
      }
    }
  });

  it('computes stats', async () => {
    // pretend that everyone stopped playing a while ago
    await db.query(
      `UPDATE history_games SET last_played_at = NOW() - INTERVAL '2 hours' ` +
      'WHERE id = $1', [game]
    );
    const {history, players} =
      await get<H.GameDetail>(`history/${game}`, cookies[0]);
    const all = await Promise.all(cookies.map(c => get<H.Stats>('stats', c)));

    for (const [i, s] of all.entries()) {
      const uid = bots[i].me;
      const mine = history.map(r => ({
        ...r.players.find(p => p.uid === uid), winner: r.winner,
      }));
      const climb = mine.reduce((n, p) => n + p.climb, 0);

      expect(s.rounds).to.equal(2);
      expect(s.rounds_won).to.equal(
        mine.filter(p => p.team === p.winner).length
      );
      expect(s.hosted + s.friended + s.attacked).to.equal(2);
      expect(s.tricks).to.equal(50);
      expect(s.tricks_won).to.equal(mine.reduce((n, p) => n + p.tricks, 0));
      expect(s.climb).to.equal(climb);
      expect(s.games).to.equal(1);

      const top = Math.max(...players.map(p => p.climb));
      expect(s.games_won).to.equal(climb > 0 && climb === top ? 1 : 0);

      expect(s.others).to.have.length(3);
      for (const o of s.others) expect(o.together + o.against).to.equal(2);
    }
    expect(all.reduce((n, s) => n + s.tricks_won, 0)).to.equal(50);
  });

  it('hides games from people who were not in them', async () => {
    const cookie = await new_guest(server.url);
    const res = await fetch(
      `${server.url}/api/history/${game}`, {headers: {cookie}}
    );
    expect(res.status).to.equal(404);
    expect(await get<H.GameSummary[]>('history', cookie)).to.deep.equal([]);
  });

  it('survives a crash mid-round', async () => {
    await play(bots, () => bots.every(b =>
      b.ready &&
      b.zpy.round === 3 &&
      b.zpy.phase === ZPY.Phase.LEAD &&
      b.zpy.hand(b.me).length <= 20
    ));
    const hands = bots.map(b => b.zpy.hand(b.me).join());
    await sleep(2500); // give it a chance to save

    // a round in progress must stay secret
    const before = await get<H.GameDetail>(`history/${game}`, cookies[0]);
    expect(before.history).to.have.length(2);
    expect(before.playable).to.equal(true);

    for (const b of bots) b.client.close();
    await server.stop('SIGKILL');
    await server.start();

    bots = cookies.map(c => new Bot(c, game));
    await play([], () => bots.every(b => b.ready));
    expect(bots.map(b => b.zpy.hand(b.me).join())).to.deep.equal(hands);

    // newcomers mustn't be mistaken for anyone already in the game
    const spectator = new Bot(await new_guest(server.url), game);
    await play([], () => spectator.ready);
    expect(bots.map(b => b.me)).to.not.include(spectator.me);
    expect(spectator.zpy.hand(spectator.me)).to.have.length(0);
    spectator.client.close();

    await play(bots, () => bots.every(b =>
      b.ready && b.zpy.phase === ZPY.Phase.WAIT
    ));
    await sleep(300);
    const after = await get<H.GameDetail>(`history/${game}`, cookies[0]);
    expect(after.history).to.have.length(3);
    expect(after.history[2].tricks).to.have.length(25);
  });

  it('gives everyone their seat back between rounds', async () => {
    const seats = bots[0].zpy.players;
    const ids = bots.map(b => b.me);
    const ranks = JSON.stringify(bots[0].zpy.ranks);

    // closing one of two tabs doesn't count as leaving
    const tab = new Bot(cookies[0], game);
    await play([], () => tab.ready);
    tab.client.close();

    for (const b of bots) b.client.close();
    await sleep(300);

    // they're waiting for the last player
    bots = cookies.slice(0, 3).map(c => new Bot(c, game));
    await play([], () => bots.every(b => b.ready));
    for (let i = 0; i < 100; ++i) {
      for (const b of bots) b.act();
      await sleep(5);
    }
    expect(bots.map(b => b.zpy.phase)).to.deep.equal(
      Array(3).fill(ZPY.Phase.WAIT)
    );

    bots.push(new Bot(cookies[3], game));
    await play([], () => bots.every(b => b.ready));
    expect(bots.map(b => b.me)).to.deep.equal(ids);
    expect(bots[3].zpy.players).to.deep.equal(seats);
    expect(JSON.stringify(bots[3].zpy.ranks)).to.equal(ranks);

    await play(bots, () => bots.every(b =>
      b.ready && b.zpy.round === 4 && b.zpy.phase === ZPY.Phase.WAIT
    ));
  });

  it('plays with fixed teams', async () => {
    const res = await fetch(`${server.url}/api/new_game`, {
      method: 'POST', headers: {cookie: cookies[0]},
    });
    const fixed = await res.text();
    const table = cookies.map(c => new Bot(c, fixed));
    let seats: number[];

    for (const b of table) {
      b.setup = [
        ({me}) => ({
          kind: 'set_rule_mods',
          args: [me, {
            team: ZPY.TeamSelectRule.FIXED,
            tuple: ZPY.TupleBreakRule.KEEP,
          }],
        }),
        ({me, zpy: {players: [p, q, r, s]}}) => {
          seats = [p, r, q, s];
          return {kind: 'swap_players', args: [me, q, r]};
        },
      ];
    }
    await play(table, () => table.every(b =>
      b.ready && b.zpy.round === 3 && b.zpy.phase === ZPY.Phase.WAIT
    ));
    for (const b of table) {
      expect(b.zpy.rules.tuple).to.equal(ZPY.TupleBreakRule.KEEP);
      b.client.close();
    }
    await sleep(300);

    const {history} = await get<H.GameDetail>(`history/${fixed}`, cookies[0]);
    expect(history).to.have.length(3);

    for (const r of history) {
      expect(r.friends).to.deep.equal([]);
      expect(r.players.map(p => p.uid)).to.deep.equal(seats);

      // partners sit across from each other, and share a rank
      const [a, b, c, d] = r.players;
      expect(a.team).to.equal(c.team);
      expect(b.team).to.equal(d.team);
      expect(a.team).to.not.equal(b.team);
      expect(a.rank_after).to.equal(c.rank_after);
      expect(b.rank_after).to.equal(d.rank_after);
    }
    for (const [i, r] of history.slice(1).entries()) {
      // the winning team hosts next
      const prev = history[i];
      const host = prev.players.find(p => p.uid === r.host);
      expect(host.team).to.equal(prev.winner);
      expect(r.host).to.not.equal(prev.host);
    }
  });

  it('keeps games that nobody has used for a while', async () => {
    const forgetful = new Server(8185, {UNLOAD_AFTER: '300'});
    await forgetful.start();
    const location = (globalThis as any).document.location;
    const {host} = location;
    location.host = `localhost:${forgetful.port}`;
    try {
      const guests = await Promise.all(
        Array.from({length: 4}, () => new_guest(forgetful.url))
      );
      const res = await fetch(`${forgetful.url}/api/new_game`, {
        method: 'POST', headers: {cookie: guests[0]},
      });
      const id = await res.text();

      const table = guests.map(c => new Bot(c, id));
      await play(table, () => table.every(b =>
        b.ready && b.zpy.phase === ZPY.Phase.LEAD
      ));
      const hand = table[0].zpy.hand(table[0].me).join();

      // it doesn't interrupt people who are still there
      await sleep(1000);
      for (const b of table) expect(b.client.status).to.equal('sync');
      for (const b of table) b.client.close();
      await sleep(1000);

      // it'll only notice this if it reads the game from the database again
      await db.query(
        `UPDATE participation SET nick = 'reloaded' WHERE game = $1`, [id]
      );
      const back = new Bot(guests[0], id);
      await play([], () => back.ready);
      expect(back.client.users.map(u => u.nick)).to.include('reloaded');
      expect(back.zpy.phase).to.equal(ZPY.Phase.LEAD);
      expect(back.zpy.hand(back.me).join()).to.equal(hand);

      back.client.close();
      await sleep(100); // or else it tries to reconnect
    } finally {
      location.host = host;
      await forgetful.stop();
    }
  });
});
