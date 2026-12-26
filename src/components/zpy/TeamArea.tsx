/*
 * who's on which fixed team, before the game starts
 *
 * the owner can click two players to swap them
 */
import * as React from 'react'

import * as P from 'protocol/protocol'


export function TeamArea(props: {
  players: P.UserID[];
  users: P.User[];
  onSwap: null | ((a: P.UserID, b: P.UserID) => void);
}) {
  const {players, users, onSwap} = props;
  const [selected, setSelected] = React.useState<null | P.UserID>(null);

  if (players.length % 2 !== 0) {
    return <div className="team-area">
      fixed teams need an even number of players
    </div>;
  }
  const onClick = (p: P.UserID) => {
    // the selected player may have left since
    if (selected === null || !players.includes(selected)) {
      setSelected(p);
      return;
    }
    if (selected !== p) onSwap(selected, p);
    setSelected(null);
  };

  return <div className="team-area">
    <div className="teams">
      {[0, 1].map(team => <div key={team} className="team-list">
        <div>team {team + 1}</div>
        {players.filter((_, i) => i % 2 === team).map(p => <button
          key={p}
          className={p === selected ? 'selected' : ''}
          disabled={onSwap === null}
          onClick={() => onClick(p)}
        >
          {users.find(u => u.id === p)?.nick}
        </button>)}
      </div>)}
    </div>
    {onSwap !== null && 'click two players to swap them'}
  </div>;
}
