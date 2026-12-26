/*
 * past games, and everything that happened in one of them
 */
import * as React from 'react'
import { Link, useParams } from 'react-router'

import * as H from 'protocol/history'
import { CardBase, Suit, TrumpMeta, rank_to_string } from 'lib/zpy/cards'

import { CardFan } from 'components/zpy/CardFan'
import { Page } from 'components/account/Page'

import { nth_suffixed, plural } from 'utils/string'

const card_width = 56;


const date = (ts: string): string => new Date(ts).toLocaleString(
  undefined, {dateStyle: 'medium', timeStyle: 'short'}
);
const signed = (n: number): string => n > 0 ? `+${n}` : `${n}`;
const card = ([suit, rank]: H.Card) => new CardBase(suit, rank);

function Fan(props: {cards: H.Card[]}) {
  return <CardFan
    width={card_width}
    xclip={0.3}
    pile={props.cards.map(card)}
  />;
}

function result(game: H.GameSummary): string {
  if (!game.over) return 'still going';
  const winners = game.players.filter(p => p.won).map(p => p.nick);
  return winners.length === 0 ? 'nobody won' : `${winners.join(', ')} won`;
}

///////////////////////////////////////////////////////////////////////////////

export function History() {
  return <Page<H.GameSummary[]>
    title="your games"
    path="/api/history"
    render={games => games.length === 0
      ? <p>finish a round, and the game will show up here.</p>
      : <table>
          <thead>
            <tr>
              <th>last played</th><th>players</th><th>rounds</th>
              <th>your ranks</th><th>result</th><th></th>
            </tr>
          </thead>
          <tbody>
            {games.map(g => <tr key={g.id}>
              <td><Link to={`/history/${g.id}`}>{date(g.last_played_at)}</Link></td>
              <td>{g.players.map(p => p.nick).join(', ')}</td>
              <td>{g.rounds}</td>
              <td>{signed(g.players.find(p => p.me)?.climb ?? 0)}</td>
              <td>{result(g)}</td>
              <td>{g.playable && <Link to={`/zpy/${g.id}`}>continue</Link>}</td>
            </tr>)}
          </tbody>
        </table>
    }
  />;
}

///////////////////////////////////////////////////////////////////////////////

function Tricks(props: {round: H.Round}) {
  const {round} = props;
  const nicks = Object.fromEntries(round.players.map(p => [p.uid, p.nick]));

  return <>
    {round.tricks.map((trick, i) => <div key={i} className="trick">
      <div className="trick-title">
        trick {i + 1}
        {trick.points > 0 && <> · {trick.points} points</>}
      </div>
      {trick.plays.map(([uid, cards]) => <div
        key={uid}
        className={`trick-play ${uid === trick.winner ? 'won' : ''}`}
      >
        <div>{nicks[uid]}{uid === trick.winner && ' 🏆'}</div>
        <Fan cards={cards} />
      </div>)}
    </div>)}
    <div className="trick">
      <div className="trick-title">kitty</div>
      <Fan cards={round.kitty} />
    </div>
  </>;
}

function Round(props: {round: H.Round}) {
  const {round} = props;
  const [open, setOpen] = React.useState(false);

  const friends = round.friends.map(
    ({card: c, nth}) => `${nth_suffixed(nth)} ${card(c)}`
  );
  const trump = new TrumpMeta(...round.trump);

  return <section className="round-history">
    <h2>round {round.number}</h2>
    <p>
      {round.winner === 'host' ? 'host team' : 'attacking team'} won
      {round.delta > 0 && <> by {round.delta} rank{plural(round.delta)}</>}.
      {' '}attackers scored {round.atk_points}
      {round.kitty_points > 0 && <>, {round.kitty_points} of it from the kitty</>}.
      {' '}trump was{' '}
      <span className={Suit[trump.suit].toLowerCase()}>{trump.toString()}</span>
      {friends.length > 0 && <>, and the host called {friends.join(' and ')}</>}.
    </p>
    <table>
      <thead>
        <tr>
          <th>player</th><th>team</th><th>tricks</th><th>points</th><th>rank</th>
        </tr>
      </thead>
      <tbody>
        {round.players.map(p => <tr
          key={p.uid}
          className={p.team === round.winner ? 'won' : ''}
        >
          <td>{p.nick}{p.uid === round.host && ' 👑'}</td>
          <td>{p.team}</td>
          <td>{p.tricks}</td>
          <td>{p.points}</td>
          <td>
            {rank_to_string(p.rank_before)}
            {p.climb !== 0 && <> → {rank_to_string(p.rank_after)}</>}
          </td>
        </tr>)}
      </tbody>
    </table>
    <button className="link" onClick={() => setOpen(!open)}>
      {open ? 'hide' : 'show'} every trick
    </button>
    {open && <Tricks round={round} />}
  </section>;
}

export function GameHistory() {
  const { game_id } = useParams();

  return <Page<H.GameDetail>
    title="game"
    path={`/api/history/${game_id}`}
    render={game => <>
      <p>
        {date(game.started_at)} · {game.rounds} round{plural(game.rounds)}
        {' '}· {result(game)}
      </p>
      {game.playable &&
        <p><Link to={`/zpy/${game.id}`}>continue this game</Link></p>}
      <table>
        <thead><tr><th>player</th><th>ranks climbed</th></tr></thead>
        <tbody>
          {game.players.map(p => <tr key={p.uid} className={p.won ? 'won' : ''}>
            <td>{p.nick}{p.won && ' 🏆'}</td><td>{signed(p.climb)}</td>
          </tr>)}
        </tbody>
      </table>
      {game.history.map(r => <Round key={r.number} round={r} />)}
    </>}
  />;
}
