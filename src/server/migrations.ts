/*
 * versioned changes to our database tables
 *
 * these run in order, once each, when the server starts.  never edit one that
 * has been deployed; add a new one to the end.
 */

import * as db from 'server/db'
import log from 'utils/logger'

const migrations: string[] = [
  // 1: live games.  earlier versions made these without tracking a version.
  `
  CREATE TABLE IF NOT EXISTS games (
    id uuid NOT NULL,
    config json NOT NULL,
    owner uuid NOT NULL,
    state json NOT NULL,
    ts timestamptz NOT NULL,
    PRIMARY KEY (id)
  );
  CREATE TABLE IF NOT EXISTS participation (
    game uuid NOT NULL,
    principal uuid NOT NULL,
    uid int NOT NULL,
    nick varchar(64) NOT NULL,
    PRIMARY KEY (game, principal),
    FOREIGN KEY (game) REFERENCES games (id) ON DELETE CASCADE
  );
  CREATE INDEX ON participation (principal);
  `,

  // 2: replace our own sessions with accounts
  `
  DROP TABLE IF EXISTS sessions;
  DROP TABLE IF EXISTS effect_log;
  `,

  // 3: game history.  this is separate from live games, which get deleted.
  //
  // players are identified by their id within the game (\`uid\`), as in the game
  // state.  cards are [suit, rank].
  `
  CREATE TABLE history_games (
    id uuid PRIMARY KEY,
    rules json NOT NULL,
    started_at timestamptz NOT NULL DEFAULT NOW(),
    last_played_at timestamptz NOT NULL DEFAULT NOW()
  );

  CREATE TABLE history_rounds (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    game uuid NOT NULL REFERENCES history_games (id) ON DELETE CASCADE,
    number int NOT NULL,
    host int NOT NULL,
    ndecks int NOT NULL,
    trump json NOT NULL,
    friends json NOT NULL,
    -- everyone's hands, and the kitty that the host put back
    deal json NOT NULL,
    started_at timestamptz NOT NULL DEFAULT NOW(),

    -- null until the round is over
    ended_at timestamptz,
    winner text CHECK (winner IN ('host', 'attacking')),
    delta int,
    atk_points int,
    kitty_points int,

    UNIQUE (game, number)
  );

  CREATE TABLE history_players (
    round bigint NOT NULL REFERENCES history_rounds (id) ON DELETE CASCADE,
    uid int NOT NULL,
    user_id uuid REFERENCES "user" (id) ON DELETE SET NULL,
    nick text NOT NULL,
    seat int NOT NULL,

    -- null until the round is over
    team text CHECK (team IN ('host', 'attacking')),
    rank_before int,
    rank_after int,
    climb int,
    tricks int,
    points int,

    PRIMARY KEY (round, uid)
  );
  CREATE INDEX ON history_players (user_id);

  CREATE TABLE history_tricks (
    round bigint NOT NULL REFERENCES history_rounds (id) ON DELETE CASCADE,
    -- cards in each hand after the trick; this identifies it within the round
    cards_left int NOT NULL,
    leader int NOT NULL,
    winner int NOT NULL,
    points int NOT NULL,
    -- [uid, cards][], in the order they were played
    plays json NOT NULL,

    PRIMARY KEY (round, cards_left)
  );
  `,
];

export async function migrate() {
  await db.transaction(async query => {
    await query(
      'CREATE TABLE IF NOT EXISTS migrations (' +
      '  version int PRIMARY KEY,' +
      '  ts timestamptz NOT NULL DEFAULT NOW()' +
      ')'
    );
    const { rows } = await query('SELECT MAX(version) AS version FROM migrations');
    const current: number = rows[0].version ?? 0;

    for (let v = current + 1; v <= migrations.length; ++v) {
      await query(migrations[v - 1]);
      await query('INSERT INTO migrations (version) VALUES ($1)', [v]);
      log.info('db migrated', {version: v});
    }
  });
}
