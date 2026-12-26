# Accounts

**Why:** players should keep one identity over time and across devices. Game
history and stats come next and need something permanent to attach to.

**Goals**
- Sign in with Google, or play as a guest without signing in.
- A guest who signs in keeps their seat and their games.
- A player's nickname belongs to their account and follows them everywhere.

**Non-goals:** email or password login, saving history, stats pages, friend lists,
public leaderboards.

**Assumption:** this is mostly for a group of friends, not open to strangers.

## What players see
- **Home page:** "sign in with Google" next to "new game". Once signed in, their
  nickname and "sign out" instead.
- **Opening a game link:** straight into the game, as today. Nobody has to sign in.
- **In a game:** guests get a small "sign in" button in the sidebar. Signing in
  brings them back to the same seat, even mid-round.
- **Nickname:** starts as the guest's nickname if they set one, otherwise their
  Google first name. Double-clicking it still edits it.
- **Privacy:** other players see only the nickname, never an email or photo.

## How it works
- Better Auth, on the existing Postgres, replaces our own session code and tables.
- Guests are Better Auth "anonymous" users, so everyone has a user id. One is
  created when someone starts or opens a game, not when they visit the home page.
- Games identify players by user id instead of by browser cookie.
- On sign-in, the guest's seats in running and saved games move to the account.
- The game connection checks the same login as the rest of the site.
- Guests and accounts are both kept forever.
- Database changes become versioned migrations, run when the server starts.
- Without Google keys (e.g. a fresh checkout), the button is hidden and guest play
  still works.

## Edge cases
- Already seated in the same game from another device: you take your account's
  existing seat, and the guest seat stays behind.
- Cancelling at Google: back where you were, still a guest.
- Signing out: you become a new guest. Your account and its games are kept.

## Approaches considered
- **Better Auth with Google and guests (picked):** data stays in our database, and
  guests and account linking are built in.
- **Email and password:** needs resets and an email service.
- **Hosted login, e.g. Clerk:** least code, but accounts live with another company.

## Testing
Browser tests use a fake Google: sign in, guest to account mid-round, same account
in two browsers, cancelled sign-in, sign out, and guest-only play.

## Needed from the owner
A Google sign-in client (ID and secret) from the Google Cloud console, plus the
site's final address for the live version. `localhost` works for development.
