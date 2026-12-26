# Game history and stats

Goal: remember every game people play, and show them fun stats across games.

## What we record

`src/server/history.ts` watches successful moves and writes three kinds of
events: a round starting (deal, trump, friends called, ranks), each trick, and
the round's result. These go in `history_*` tables, which are separate from the
live `games` table, which only holds the latest state of each game.

Live games are kept forever too. After an hour with nobody connected, the server
drops a game from memory, and loads it again when someone opens its link. The
history pages link to it, so any old game can be continued.

Once a game starts, players keep their seats when they leave, between rounds too.
The next round starts once everyone is back and ready, or the others remove
whoever is missing.

- Writes are queued per game and never hold up play. A failed write is logged.
- Writing the same event twice replaces it. If the server crashes, the game
  resumes from a save up to ~2 seconds old, and replayed tricks overwrite the
  originals.
- Rounds that never finish are stored but not shown or counted. Showing one
  would reveal hands that are still being played.
- Signing in moves a guest's history to the account. Guests who never sign in
  are kept forever, so their history stays linked to them.
- Every card dealt and played is kept, so new stats can cover old games.

## Definitions

- **Round win:** being on the winning team.
- **Game win:** climbing the most ranks over the game's finished rounds. Ties
  share the win, and nobody wins if nobody climbed. ZPY has no built-in end to a
  game, so a game counts once nobody has played it for an hour.
- **Trick win %:** out of all tricks in rounds you played.
- **Best teammate / nemesis:** highest rate of winning with, or losing against,
  someone, over at least 3 rounds.

## Who sees what

Your stats are private to you. A game's history is visible to people who played
in it. Nobody sees anyone else's email or photo.
