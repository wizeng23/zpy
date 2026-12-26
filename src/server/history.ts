/*
 * permanent record of every round, and the stats we compute from it
 */

import { CardBase, Rank, TrumpMeta } from 'lib/zpy/cards'
import { ZPY } from 'lib/zpy/zpy'
import { Intent, State } from 'lib/zpy/engine'

import * as H from 'protocol/history'
import * as P from 'protocol/protocol'
import * as db from 'server/db'
import { UserId } from 'server/auth'


type Uid = P.UserID;

/*
 * a card as [suit, rank]
 */
const card = (cb: CardBase): H.Card => [cb.suit, cb.rank];
const cards = (cbs: Iterable<CardBase>): H.Card[] => [...cbs].map(card);

const points = (cbs: Iterable<CardBase>): number =>
  [...cbs].reduce((n, cb) => n + cb.point_value(), 0);

/*
 * how many ranks a player has climbed since the very beginning
 *
 * each time they pass jokers, they start over from one rank higher
 */
export function progress({rank, start}: {rank: Rank, start: Rank}): number {
  const JOKER = Rank.A + 1;
  let total = 0;
  for (let s = 2; s < start; ++s) total += JOKER - s + 1;
  return total + (rank === Rank.B ? JOKER : rank) - start;
}

///////////////////////////////////////////////////////////////////////////////
/*
 * recording
 */

type RoundStart = {
  kind: 'round';
  number: number;
  rules: ZPY.RuleModifiers;
  host: Uid;
  ndecks: number;
  trump: H.Card;
  friends: {card: H.Card, nth: number}[];
  deal: {hands: Record<Uid, H.Card[]>, kitty: H.Card[]};
  players: {uid: Uid, rank: Rank}[];
};
type Trick = {
  kind: 'trick';
  number: number;
  cards_left: number;
  leader: Uid;
  winner: Uid;
  points: number;
  plays: [Uid, H.Card[]][];
};
type RoundEnd = {
  kind: 'end';
  number: number;
  winner: 'host' | 'attacking';
  delta: number;
  atk_points: number;
  kitty_points: number;
  players: {
    uid: Uid,
    team: 'host' | 'attacking',
    rank: Rank,
    climb: number,
    points: number,
  }[];
};
export type Event = RoundStart | Trick | RoundEnd;

/*
 * work out what `intent` will add to the record
 *
 * the engine updates its state in place, so call this before applying the
 * intent.  if the intent then succeeds, call the result with the new state.
 */
export function observe(
  state: State,
  intent: Intent
): null | ((after: State) => null | Event) {
  switch (intent.kind) {
    case 'replace_kitty':
    case 'call_friends':
      return after => after.phase === ZPY.Phase.LEAD
        ? round_start(after)
        : null;

    case 'collect_trick': {
      if (state.phase !== ZPY.Phase.FOLLOW || !state.trick_over()) return null;

      const first = state.order[state.leader];
      const order = [
        ...state.players.slice(first),
        ...state.players.slice(0, first),
      ];
      const plays = order.map((p): [Uid, CardBase[]] =>
        [p, [...state.plays[p].gen_cards(state.tr)]]
      );
      const trick: Trick = {
        kind: 'trick',
        number: state.round,
        cards_left: state.hands[state.leader].pile.size,
        leader: state.leader,
        winner: state.winning,
        points: points(plays.flatMap(([_, cbs]) => cbs)),
        plays: plays.map(([p, cbs]) => [p, cards(cbs)]),
      };
      return () => trick;
    }

    case 'end_round': {
      if (state.phase !== ZPY.Phase.FINISH) return null;

      const outcome = state.compute_round_outcome(state.kitty);
      const before = Object.fromEntries(
        state.players.map(p => [p, progress(state.ranks[p])])
      );
      return after => ({
        kind: 'end',
        number: after.round,
        winner: outcome.winner,
        delta: outcome.delta,
        atk_points: outcome.atk_points,
        kitty_points: outcome.kitty_points ?? 0,
        players: after.players.map(p => ({
          uid: p,
          team: after.host_team.has(p) ? 'host' : 'attacking',
          rank: after.ranks[p].rank,
          climb: progress(after.ranks[p]) - before[p],
          points: points(after.points[p]),
        })),
      });
    }
  }
  return null;
}

function round_start(state: State): RoundStart {
  const {tr}: {tr: TrumpMeta} = state;
  return {
    kind: 'round',
    number: state.round,
    rules: state.rules,
    host: state.host,
    ndecks: state.ndecks,
    trump: [tr.suit, tr.rank],
    friends: state.friends.map(({card: c, nth}) => ({card: card(c), nth})),
    deal: {
      hands: Object.fromEntries(
        state.players.map(p => [p, cards(state.hand(p))])
      ),
      kitty: cards(state.kitty),
    },
    players: state.players.map(p => ({uid: p, rank: state.ranks[p].rank})),
  };
}

/*
 * add an event to the record
 *
 * recording the same event again replaces it, which happens when a game is
 * restored from a save that's slightly behind the record
 */
export async function record(
  game: string,
  users: Record<UserId, P.User>,
  ev: Event,
) {
  await db.transaction(async query => {
    const which = '(SELECT id FROM history_rounds WHERE game = $1 AND number = $2)';

    switch (ev.kind) {
      case 'round': {
        await query(
          'INSERT INTO history_games (id, rules) VALUES ($1, $2) ' +
          'ON CONFLICT (id) DO UPDATE SET rules = $2, last_played_at = NOW()',
          [game, JSON.stringify(ev.rules)]
        );
        await query(
          'DELETE FROM history_rounds WHERE game = $1 AND number = $2',
          [game, ev.number]
        );
        const { rows: [{id}] } = await query(
          'INSERT INTO history_rounds ' +
          '(game, number, host, ndecks, trump, friends, deal) ' +
          'VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
          [
            game, ev.number, ev.host, ev.ndecks,
            JSON.stringify(ev.trump),
            JSON.stringify(ev.friends),
            JSON.stringify(ev.deal),
          ]
        );
        const by_uid = Object.fromEntries(Object.entries(users).map(
          ([user_id, {id, nick}]) => [id, {user_id, nick}]
        ));
        for (const [seat, {uid, rank}] of ev.players.entries()) {
          const {user_id, nick} = by_uid[uid];
          await query(
            'INSERT INTO history_players ' +
            '(round, uid, user_id, nick, seat, rank_before) ' +
            // the user may have been deleted while they were away
            'VALUES ($1, $2, (SELECT id FROM "user" WHERE id = $3), $4, $5, $6)',
            [id, uid, user_id, nick, seat, rank]
          );
        }
        break;
      }

      case 'trick':
        await query(
          'INSERT INTO history_tricks ' +
          '(round, cards_left, leader, winner, points, plays) ' +
          `SELECT id, $3, $4, $5, $6, $7 FROM history_rounds ` +
          'WHERE game = $1 AND number = $2 ' +
          'ON CONFLICT (round, cards_left) DO UPDATE SET ' +
          'leader = $4, winner = $5, points = $6, plays = $7',
          [
            game, ev.number, ev.cards_left,
            ev.leader, ev.winner, ev.points, JSON.stringify(ev.plays),
          ]
        );
        break;

      case 'end':
        await query(
          'UPDATE history_rounds SET ended_at = NOW(), ' +
          'winner = $3, delta = $4, atk_points = $5, kitty_points = $6 ' +
          'WHERE game = $1 AND number = $2',
          [
            game, ev.number,
            ev.winner, ev.delta, ev.atk_points, ev.kitty_points,
          ]
        );
        for (const p of ev.players) {
          await query(
            'UPDATE history_players SET ' +
            'team = $4, rank_after = $5, climb = $6, points = $7, ' +
            'tricks = (' +
            `  SELECT COUNT(*) FROM history_tricks WHERE round = ${which}` +
            '  AND winner = $3' +
            `) WHERE round = ${which} AND uid = $3`,
            [game, ev.number, p.uid, p.team, p.rank, p.climb, p.points]
          );
        }
        break;
    }
    await query(
      'UPDATE history_games SET last_played_at = NOW() WHERE id = $1',
      [game]
    );
  });
}

///////////////////////////////////////////////////////////////////////////////
/*
 * queries
 *
 * these only ever look at finished rounds.  anything about a round in progress
 * would give away people's hands.
 */

/*
 * total ranks climbed by each player in each game, and whether that won it
 *
 * the winner is whoever climbed the most; ties share the win.  a game has no
 * winner until people have stopped playing it for a while.
 */
const GAME_RESULTS = `
  climbs AS (
    SELECT r.game, p.uid, SUM(p.climb)::int AS climb,
      (ARRAY_AGG(p.user_id ORDER BY r.number DESC))[1] AS user_id,
      (ARRAY_AGG(p.nick ORDER BY r.number DESC))[1] AS nick
    FROM history_players p JOIN history_rounds r ON r.id = p.round
    WHERE r.ended_at IS NOT NULL
    AND r.game IN (
      SELECT game FROM history_rounds JOIN history_players ON round = id
      WHERE user_id = $1
    )
    GROUP BY r.game, p.uid
  ),
  results AS (
    SELECT c.*, g.over,
      g.over AND climb > 0
        AND climb = MAX(climb) OVER (PARTITION BY c.game) AS won
    FROM climbs c JOIN (
      SELECT id, last_played_at < NOW() - INTERVAL '1 hour' AS over
      FROM history_games
    ) g ON g.id = c.game
  )
`;

export async function get_stats(user: UserId): Promise<H.Stats> {
  const [rounds, games, others] = await Promise.all([
    db.pool.query(`
      WITH mine AS (
        SELECT p.*, r.winner, r.delta, r.host,
          p.team = r.winner AS won,
          (SELECT COUNT(*) FROM history_tricks t WHERE t.round = r.id) AS total
        FROM history_players p JOIN history_rounds r ON r.id = p.round
        WHERE p.user_id = $1 AND r.ended_at IS NOT NULL
      )
      SELECT
        COUNT(*)::int AS rounds,
        COUNT(*) FILTER (WHERE won)::int AS rounds_won,
        COUNT(*) FILTER (WHERE uid = host)::int AS hosted,
        COUNT(*) FILTER (WHERE uid = host AND won)::int AS hosted_won,
        COUNT(*) FILTER (WHERE team = 'host' AND uid <> host)::int AS friended,
        COUNT(*) FILTER (
          WHERE team = 'host' AND uid <> host AND won
        )::int AS friended_won,
        COUNT(*) FILTER (WHERE team = 'attacking')::int AS attacked,
        COUNT(*) FILTER (WHERE team = 'attacking' AND won)::int AS attacked_won,
        COALESCE(SUM(tricks), 0)::int AS tricks_won,
        COALESCE(SUM(total), 0)::int AS tricks,
        COALESCE(SUM(points), 0)::int AS points,
        COALESCE(SUM(climb), 0)::int AS climb,
        COALESCE(MAX(climb), 0)::int AS best_climb,
        MAX(rank_after) AS highest_rank
      FROM mine`, [user]
    ),
    db.pool.query(`
      WITH ${GAME_RESULTS}
      SELECT
        COUNT(*) FILTER (WHERE over)::int AS games,
        COUNT(*) FILTER (WHERE won)::int AS games_won
      FROM results WHERE user_id = $1`, [user]
    ),
    db.pool.query(`
      SELECT
        u.name AS nick,
        COUNT(*) FILTER (WHERE me.team = p.team)::int AS together,
        COUNT(*) FILTER (
          WHERE me.team = p.team AND me.team = r.winner
        )::int AS together_won,
        COUNT(*) FILTER (WHERE me.team <> p.team)::int AS against,
        COUNT(*) FILTER (
          WHERE me.team <> p.team AND me.team = r.winner
        )::int AS against_won
      FROM history_players me
      JOIN history_rounds r ON r.id = me.round
      JOIN history_players p ON p.round = r.id AND p.uid <> me.uid
      JOIN "user" u ON u.id = p.user_id
      WHERE me.user_id = $1 AND r.ended_at IS NOT NULL
      GROUP BY u.id, u.name
      ORDER BY COUNT(*) DESC, u.name
      LIMIT 50`, [user]
    ),
  ]);
  return {...rounds.rows[0], ...games.rows[0], others: others.rows};
}

export async function get_games(
  user: UserId,
  limit: null | number = 100
): Promise<H.GameSummary[]> {
  const { rows } = await db.pool.query(`
    WITH ${GAME_RESULTS}
    SELECT
      g.id, g.started_at, g.last_played_at,
      BOOL_OR(res.over) AS over,
      EXISTS (SELECT FROM games WHERE id = g.id) AS playable,
      (
        SELECT COUNT(*)::int FROM history_rounds r
        WHERE r.game = g.id AND r.ended_at IS NOT NULL
      ) AS rounds,
      JSON_AGG(JSON_BUILD_OBJECT(
        'uid', res.uid, 'nick', res.nick, 'climb', res.climb,
        'won', res.won, 'me', COALESCE(res.user_id = $1, FALSE)
      ) ORDER BY res.climb DESC, res.uid) AS players
    FROM results res JOIN history_games g ON g.id = res.game
    GROUP BY g.id
    ORDER BY g.last_played_at DESC
    LIMIT $2`, [user, limit]
  );
  return rows;
}

/*
 * everything about one game, or null if `user` didn't play in it
 */
export async function get_game(
  user: UserId,
  game: string
): Promise<null | H.GameDetail> {
  const summary = (await get_games(user, null)).find(g => g.id === game);
  if (!summary) return null;

  const { rows } = await db.pool.query(`
    SELECT
      r.number, r.host, r.trump, r.friends, r.deal->'kitty' AS kitty,
      r.winner, r.delta, r.atk_points, r.kitty_points, r.ended_at,
      (
        SELECT JSON_AGG(JSON_BUILD_OBJECT(
          'uid', uid, 'nick', nick, 'team', team, 'tricks', tricks,
          'points', points, 'climb', climb,
          'rank_before', rank_before, 'rank_after', rank_after
        ) ORDER BY seat)
        FROM history_players WHERE round = r.id
      ) AS players,
      (
        SELECT COALESCE(JSON_AGG(JSON_BUILD_OBJECT(
          'winner', winner, 'points', points, 'plays', plays
        ) ORDER BY cards_left DESC), '[]')
        FROM history_tricks WHERE round = r.id
      ) AS tricks
    FROM history_rounds r
    WHERE r.game = $1 AND r.ended_at IS NOT NULL
    ORDER BY r.number`, [game]
  );
  return {...summary, history: rows};
}
