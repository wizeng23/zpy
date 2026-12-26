/*
 * lifetime stats
 */
import * as React from 'react'

import * as H from 'protocol/history'
import { rank_to_string } from 'lib/zpy/cards'

import { Page } from 'components/account/Page'

import { plural } from 'utils/string'

// rounds together or against before we'll call someone your best anything
const min_rounds = 3;


const pct = (n: number, total: number): string =>
  total === 0 ? '–' : `${Math.round(100 * n / total)}%`;

function Tile(props: {label: string, value: React.ReactNode, note?: string}) {
  return <div className="stat">
    <div className="stat-label">{props.label}</div>
    <div className="stat-value">{props.value}</div>
    <div className="stat-note">{props.note}</div>
  </div>;
}

function best<T>(items: T[], score: (item: T) => number): null | T {
  return items.reduce<null | T>(
    (b, item) => b === null || score(item) > score(b) ? item : b, null
  );
}

function render(s: H.Stats) {
  if (s.rounds === 0) {
    return <p>finish a round, and your stats will show up here.</p>;
  }
  const of = (n: number, total: number, what: string) =>
    `${n} of ${total} ${what}${plural(total)}`;

  const teammate = best(
    s.others.filter(o => o.together >= min_rounds),
    o => o.together_won / o.together
  );
  const nemesis = best(
    s.others.filter(o => o.against >= min_rounds),
    o => 1 - o.against_won / o.against
  );

  return <>
    <div className="stats">
      <Tile
        label="games won"
        value={pct(s.games_won, s.games)}
        note={of(s.games_won, s.games, 'game')}
      />
      <Tile
        label="rounds won"
        value={pct(s.rounds_won, s.rounds)}
        note={of(s.rounds_won, s.rounds, 'round')}
      />
      <Tile
        label="tricks won"
        value={pct(s.tricks_won, s.tricks)}
        note={of(s.tricks_won, s.tricks, 'trick')}
      />
      <Tile
        label="ranks climbed"
        value={s.climb}
        note={`best round: ${s.best_climb}`}
      />
      <Tile label="highest rank" value={rank_to_string(s.highest_rank)} />
      <Tile
        label="points per round"
        value={Math.round(s.points / s.rounds)}
        note={`${s.points} in total`}
      />
      <Tile
        label="best teammate"
        value={teammate?.nick ?? '–'}
        note={teammate
          ? `won ${of(teammate.together_won, teammate.together, 'round')}`
          : `needs ${min_rounds} rounds together`}
      />
      <Tile
        label="nemesis"
        value={nemesis?.nick ?? '–'}
        note={nemesis
          ? `beat you in ${of(
              nemesis.against - nemesis.against_won, nemesis.against, 'round'
            )}`
          : `needs ${min_rounds} rounds against`}
      />
    </div>

    <h2>by role</h2>
    <table>
      <thead>
        <tr><th>role</th><th>rounds</th><th>won</th></tr>
      </thead>
      <tbody>
        {([
          ['host', s.hosted, s.hosted_won],
          ['friend of the host', s.friended, s.friended_won],
          ['attacking', s.attacked, s.attacked_won],
        ] as [string, number, number][]).map(([role, total, won]) =>
          <tr key={role}>
            <td>{role}</td><td>{total}</td><td>{pct(won, total)}</td>
          </tr>
        )}
      </tbody>
    </table>

    {s.others.length > 0 && <>
      <h2>people you've played with</h2>
      <table>
        <thead>
          <tr>
            <th>player</th>
            <th>rounds together</th><th>won together</th>
            <th>rounds against</th><th>won against them</th>
          </tr>
        </thead>
        <tbody>
          {s.others.map((o, i) => <tr key={i}>
            <td>{o.nick}</td>
            <td>{o.together}</td><td>{pct(o.together_won, o.together)}</td>
            <td>{o.against}</td><td>{pct(o.against_won, o.against)}</td>
          </tr>)}
        </tbody>
      </table>
    </>}

    <p className="fine-print">
      whoever climbs the most ranks wins the game, and ties share the win. a
      game counts once nobody has played it for an hour.
    </p>
  </>;
}

export function Stats() {
  return <Page<H.Stats> title="your stats" path="/api/stats" render={render} />;
}
