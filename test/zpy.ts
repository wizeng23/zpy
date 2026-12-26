import * as ZPYEngine from 'lib/zpy/engine'
import { isOK } from 'utils/result'
import {
  Suit, Rank, TrumpMeta, CardBase, Card, CardPile
} from 'lib/zpy/cards';
import {
  CardTuple, Tractor, Flight, Play, Hand
} from 'lib/zpy/trick';
import { ZPY } from 'lib/zpy/zpy';

import {describe, it} from 'node:test'
import {expect} from 'chai';

describe('ZPY', () => {
  let expect_ok = <T>(result: ZPY.Result<T>) => {
    expect(result).not.to.be.an.instanceof(ZPY.Error);
  };
  let expect_err = <T>(result: ZPY.Result<T>, ty: Function, msg?: string) => {
    expect(result).to.be.an.instanceof(ty);
    if (result instanceof ZPY.Error && !!msg) {
      expect(result.msg).to.equal(msg);
    }
  };

  type PlayerID = string;

  it('plays a whole game', () => {
    let zpy = new ZPY<PlayerID>();
    zpy.set_debug();

    let a = 'aberdeen';
    let b = 'budapest';
    let c = 'chicago';
    let d = 'damascus';
    let e = 'edinburgh';

    /////////////////////////////////////////////////////////////////

    expect_ok(zpy.add_player(a));
    expect_ok(zpy.add_player(b));
    expect_ok(zpy.add_player(c));
    expect_ok(zpy.add_player(d));
    expect_ok(zpy.add_player(e));

    expect_err(zpy.add_player(a), ZPY.DuplicateActionError);
    expect_err(zpy.set_decks(b, 6), ZPY.WrongPlayerError);
    expect_err(zpy.start_game(c), ZPY.WrongPlayerError);

    expect_err(
      zpy.set_decks(a, 1),
      ZPY.InvalidArgError,
      'cannot have fewer than 2 decks'
    );
    expect_err(
      zpy.set_decks(a, 5),
      ZPY.InvalidArgError,
      'cannot have more than 4 decks'
    );
    expect_ok(zpy.set_decks(a, 2));
    expect_ok(zpy.start_game(a));

    zpy.stack_deck(6, 9); // nice
    zpy.stack_deck(9, 10);
    zpy.stack_deck(12, 15);
    zpy.stack_deck(35, 38);
    zpy.stack_deck(39, 48);
    zpy.stack_deck(54, 57);
    zpy.stack_deck(5, 19);

    /////////////////////////////////////////////////////////////////

    for (let i = 0; i < 10; ++i) {
      for (let p of [a, b, c, d, e]) {
        expect_ok(zpy.draw_card(p));
      }
      expect_err(zpy.draw_card(d), ZPY.OutOfTurnError);
    }

    expect_err(
      zpy.bid_trump(a, new CardBase(Suit.CLUBS, 2), 0),
      ZPY.InvalidArgError
    );
    expect_err(
      zpy.bid_trump(a, new CardBase(Suit.CLUBS, 2), 1),
      ZPY.InvalidArgError, 'bid not part of hand'
    );
    expect_err(
      zpy.bid_trump(a, new CardBase(Suit.DIAMONDS, 4), 1),
      ZPY.InvalidPlayError, 'invalid trump bid for rank 2'
    );
    expect_ok(
      zpy.bid_trump(c, new CardBase(Suit.CLUBS, 2), 1)
    );

    expect_err(
      zpy.bid_trump(c, new CardBase(Suit.DIAMONDS, 2), 1),
      ZPY.InvalidPlayError, 'cannot overturn own bid'
    );
    expect_err(
      zpy.bid_trump(b, new CardBase(Suit.HEARTS, 2), 1),
      ZPY.InvalidPlayError, 'bid too low'
    );

    for (let i = 0; i < 10; ++i) {
      for (let p of [a, b, c, d, e]) {
        expect_ok(zpy.draw_card(p));
      }
    }

    expect_ok(
      zpy.bid_trump(b, new CardBase(Suit.HEARTS, 2), 2)
    );

    for (let p of [b, e, c, d, a]) {
      expect_ok(zpy.ready(p));
    }

    /////////////////////////////////////////////////////////////////

    expect_err(
      zpy.replace_kitty(a, [
        new CardBase(Suit.DIAMONDS, Rank.Q),
        new CardBase(Suit.SPADES, 4),
      ]),
      ZPY.WrongPlayerError
    );

    expect_err(
      zpy.replace_kitty(b, [
        new CardBase(Suit.CLUBS, 5),
      ]),
      ZPY.InvalidPlayError, 'must discard exactly 8 cards for kitty'
    );

    expect_err(
      zpy.replace_kitty(b, [
        new CardBase(Suit.DIAMONDS, 5),
        new CardBase(Suit.DIAMONDS, 6),
        new CardBase(Suit.DIAMONDS, Rank.J),
        new CardBase(Suit.CLUBS, 3),
        new CardBase(Suit.CLUBS, 7),
        new CardBase(Suit.CLUBS, 8),
        new CardBase(Suit.CLUBS, Rank.Q),
        new CardBase(Suit.SPADES, 4),
      ]),
      ZPY.InvalidArgError, 'kitty not part of hand'
    );

    expect_ok(zpy.replace_kitty(b, [
      new CardBase(Suit.CLUBS, 5),
      new CardBase(Suit.CLUBS, 6),
      new CardBase(Suit.CLUBS, Rank.J),
      new CardBase(Suit.DIAMONDS, 3),
      new CardBase(Suit.DIAMONDS, 7),
      new CardBase(Suit.DIAMONDS, 8),
      new CardBase(Suit.DIAMONDS, Rank.Q),
      new CardBase(Suit.SPADES, 4),
    ]));

    expect_err(
      zpy.call_friends(a, [
        [new CardBase(Suit.DIAMONDS, Rank.A), 1]
      ]),
      ZPY.WrongPlayerError
    );
    expect_err(
      zpy.call_friends(b, [
        [new CardBase(Suit.DIAMONDS, Rank.A), 1],
        [new CardBase(Suit.CLUBS, Rank.A), 1]
      ]),
      ZPY.InvalidPlayError, 'must call exactly 1 friend'
    );
    expect_err(
      zpy.call_friends(b, [
        [new CardBase(Suit.DIAMONDS, Rank.A), 3]
      ]),
      ZPY.InvalidArgError, 'friend index 3 out of bounds'
    );
    expect_err(
      zpy.call_friends(b, [
        [new CardBase(Suit.TRUMP, Rank.B), 1]
      ]),
      ZPY.InvalidPlayError, 'no natural trump friend calls allowed'
    );

    expect_ok(zpy.call_friends(b, [
      [new CardBase(Suit.DIAMONDS, Rank.A), 1]
    ]));

    /////////////////////////////////////////////////////////////////

    let lead_impl = (p: PlayerID, ...cards: [Suit, Rank][]) => {
      return zpy.lead_play(p, Play.extract(
        cards.map(([suit, rank]) => new Card(suit, rank, zpy.tr)),
        zpy.tr
      ).fl());
    };
    let lead = (p: PlayerID, ...cards: [Suit, Rank][]) => {
      expect_ok(lead_impl(p, ...cards));
    };

    let follow_impl = (p: PlayerID, ...cards: [Suit, Rank][]) => {
      return zpy.follow_lead(p, Play.extract(
        cards.map(([suit, rank]) => new Card(suit, rank, zpy.tr)),
        zpy.tr
      ));
    };
    let follow = (p: PlayerID, ...cards: [Suit, Rank][]) => {
      expect(follow_impl(p, ...cards));
    };

    lead(b, [Suit.DIAMONDS, Rank.K]);

    expect_err(
      follow_impl(d, [Suit.DIAMONDS, 6]),
      ZPY.OutOfTurnError
    );
    expect_err(
      follow_impl(a, [Suit.DIAMONDS, 3]),
      ZPY.OutOfTurnError
    );
    expect_err(
      follow_impl(c, [Suit.DIAMONDS, 5]),
      ZPY.InvalidArgError, 'play not part of hand'
    );
    expect_err(
      follow_impl(c, [Suit.DIAMONDS, 6], [Suit.DIAMONDS, 7]),
      ZPY.InvalidPlayError, 'must follow with exactly 1 card'
    );

    follow(c, [Suit.DIAMONDS, 4]);
    follow(d, [Suit.DIAMONDS, 6]);
    expect_err(zpy.collect_trick(b), ZPY.OutOfTurnError);
    follow(e, [Suit.DIAMONDS, 9]);
    follow(a, [Suit.DIAMONDS, 3]);
    expect_err(zpy.collect_trick(e), ZPY.WrongPlayerError);
    expect_ok(zpy.collect_trick(b));

    lead(b, [Suit.SPADES, 9]);
    follow(c, [Suit.SPADES, Rank.A]);
    follow(d, [Suit.SPADES, 3]);
    follow(e, [Suit.SPADES, 6]);
    follow(a, [Suit.SPADES, 6]);
    expect_ok(zpy.collect_trick(c));

    lead(c, [Suit.CLUBS, 4]);
    follow(d, [Suit.CLUBS, Rank.A]);
    follow(e, [Suit.CLUBS, 3]);
    follow(a, [Suit.CLUBS, 6]);
    follow(b, [Suit.CLUBS, 10]);
    expect_ok(zpy.collect_trick(d));

    lead(d, [Suit.DIAMONDS, Rank.J]);
    follow(e, [Suit.DIAMONDS, Rank.A]);
    expect_err(
      zpy.undo_play(e),
      ZPY.InvalidPlayError, 'cannot undo a play that joined the host team'
    );
    follow(a, [Suit.DIAMONDS, 4]);
    follow(b, [Suit.SPADES, 10]);
    follow(c, [Suit.DIAMONDS, 6]);
    expect_ok(zpy.collect_trick(e));

    /////////////////////////////////////////////////////////////////

    lead(e, [Suit.CLUBS, 8], [Suit.CLUBS, 8], [Suit.CLUBS, Rank.K]);

    expect_err(
      zpy.contest_fly(e, [new CardBase(Suit.CLUBS, Rank.A)]),
      ZPY.WrongPlayerError
    );
    expect_err(
      zpy.contest_fly(a, [
        new CardBase(Suit.CLUBS, Rank.J),
        new CardBase(Suit.CLUBS, Rank.J),
      ]),
      ZPY.InvalidArgError, 'reveal not part of hand'
    );
    expect_err(
      zpy.contest_fly(a, [
        new CardBase(Suit.CLUBS, Rank.Q),
        new CardBase(Suit.DIAMONDS, Rank.A),
      ]),
      ZPY.InvalidPlayError, 'reveal is multiple suits'
    );
    expect_err(
      zpy.contest_fly(a, [
        new CardBase(Suit.DIAMONDS, Rank.A),
      ]),
      ZPY.InvalidPlayError, 'reveal is the wrong suit'
    );
    expect_err(
      zpy.contest_fly(a, [
        new CardBase(Suit.CLUBS, Rank.Q),
        new CardBase(Suit.CLUBS, 7),
      ]),
      ZPY.InvalidPlayError, 'reveal must be a singleton, tuple, or tractor'
    );
    expect_err(
      zpy.contest_fly(a, [
        new CardBase(Suit.CLUBS, Rank.Q),
      ]),
      ZPY.InvalidPlayError, 'reveal fails to counter fly'
    );
    expect_err(
      zpy.contest_fly(a, [
        new CardBase(Suit.CLUBS, 7),
        new CardBase(Suit.CLUBS, 7),
      ]),
      ZPY.InvalidPlayError, 'reveal fails to counter fly'
    );
    expect_err(
      zpy.contest_fly(d, [
        new CardBase(Suit.CLUBS, Rank.K),
      ]),
      ZPY.InvalidPlayError, 'reveal fails to counter fly'
    );

    expect_ok(zpy.contest_fly(a, [
      new CardBase(Suit.CLUBS, Rank.Q),
      new CardBase(Suit.CLUBS, Rank.Q),
    ]));

    follow(a, [Suit.CLUBS, Rank.Q], [Suit.CLUBS, Rank.Q]);
    follow(b, [Suit.HEARTS, 2], [Suit.HEARTS, 2]);
    follow(c, [Suit.CLUBS, 9], [Suit.CLUBS, 10]);
    follow(d, [Suit.CLUBS, 3], [Suit.CLUBS, 4]);
    expect_ok(zpy.collect_trick(b));

    /////////////////////////////////////////////////////////////////

    lead(b, [Suit.SPADES, 5]);
    follow(c, [Suit.SPADES, 9]);
    follow(d, [Suit.SPADES, Rank.Q]);
    follow(e, [Suit.SPADES, Rank.A]);
    follow(a, [Suit.SPADES, Rank.J]);
    expect_ok(zpy.collect_trick(e));

    lead(e, [Suit.CLUBS, Rank.A], [Suit.CLUBS, Rank.K]);

    for (let p of [a, d, b, c]) {
      expect_ok(zpy.pass_contest(p));
    }
    follow(a, [Suit.CLUBS, 7], [Suit.CLUBS, 7]);
    follow(b, [Suit.SPADES, Rank.J], [Suit.HEARTS, 10]);
    follow(c, [Suit.DIAMONDS, 7], [Suit.DIAMONDS, Rank.J]);
    follow(d, [Suit.CLUBS, 9], [Suit.CLUBS, Rank.J]);
    expect_ok(zpy.collect_trick(e));

    lead(e, [Suit.DIAMONDS, 10]);
    follow(a, [Suit.DIAMONDS, Rank.A]);
    follow(b, [Suit.HEARTS, Rank.A]);
    follow(c, [Suit.DIAMONDS, Rank.Q]);
    follow(d, [Suit.DIAMONDS, 5]);
    expect_ok(zpy.collect_trick(b));

    lead(b, [Suit.HEARTS, 6]);
    follow(c, [Suit.CLUBS, 2]);
    follow(d, [Suit.HEARTS, 5]);
    follow(e, [Suit.HEARTS, 3]);
    follow(a, [Suit.HEARTS, 3]);
    expect_ok(zpy.collect_trick(c));

    lead(c, [Suit.HEARTS, 5]);
    expect_err(
      zpy.undo_play(c),
      ZPY.WrongPlayerError, 'cannot undo a lead'
    );
    follow(d, [Suit.HEARTS, 4]);
    expect_err(
      zpy.undo_play(e),
      ZPY.OutOfTurnError
    );
    expect_ok(zpy.undo_play(d));
    follow(d, [Suit.SPADES, 2]);
    follow(e, [Suit.HEARTS, 4]);
    expect_err(
      zpy.undo_play(d),
      ZPY.WrongPlayerError, 'only the most recent play can be undone'
    );
    follow(a, [Suit.HEARTS, 7]);
    follow(b, [Suit.HEARTS, 7]);
    expect_ok(zpy.collect_trick(d));

    lead(d, [Suit.SPADES, 7]);
    follow(e, [Suit.SPADES, Rank.Q]);
    follow(a, [Suit.SPADES, 5]);
    follow(b, [Suit.HEARTS, Rank.K]);
    follow(c, [Suit.SPADES, 3]);
    expect_ok(zpy.collect_trick(b));

    lead(b, [Suit.HEARTS, 9]);
    follow(c, [Suit.DIAMONDS, 2]);
    follow(d, [Suit.HEARTS, 4]);
    follow(e, [Suit.HEARTS, 8]);
    follow(a, [Suit.HEARTS, 8]);
    expect_ok(zpy.collect_trick(c));

    lead(c, [Suit.SPADES, 4]);
    follow(d, [Suit.SPADES, 8]);
    follow(e, [Suit.SPADES, 7]);
    follow(a, [Suit.SPADES, 10]);
    follow(b, [Suit.HEARTS, Rank.J]);
    expect_ok(zpy.collect_trick(b));

    lead(b, [Suit.TRUMP, Rank.S], [Suit.TRUMP, Rank.B], [Suit.TRUMP, Rank.B]);

    for (let p of [a, c, d, e]) {
      expect_ok(zpy.pass_contest(p));
    }
    follow(c, [Suit.HEARTS, 6], [Suit.HEARTS, 10], [Suit.TRUMP, Rank.S]);
    follow(d, [Suit.HEARTS, 9], [Suit.HEARTS, Rank.A], [Suit.DIAMONDS, 10]);
    follow(e, [Suit.HEARTS, Rank.K], [Suit.CLUBS, 2], [Suit.SPADES, 2]);
    follow(a, [Suit.HEARTS, Rank.J], [Suit.HEARTS, Rank.Q], [Suit.DIAMONDS, 9]);
    expect_ok(zpy.collect_trick(b));

    lead(b, [Suit.HEARTS, Rank.Q], [Suit.DIAMONDS, 2]);

    for (let p of [a, c, d, e]) {
      expect_ok(zpy.pass_contest(p));
    }
    follow(c, [Suit.SPADES, 8], [Suit.SPADES, Rank.K]);
    follow(d, [Suit.CLUBS, Rank.K], [Suit.SPADES, Rank.K]);
    follow(e, [Suit.DIAMONDS, 5], [Suit.DIAMONDS, 8]);
    follow(a, [Suit.CLUBS, 5], [Suit.DIAMONDS, Rank.K]);
    expect_ok(zpy.collect_trick(b));

    expect_err(zpy.end_round(e), ZPY.WrongPlayerError);
    expect_ok(zpy.end_round(b));
  });

  it('assigns teams even if a friend never shows up', () => {
    const zpy = new ZPY<PlayerID>();
    zpy.set_debug();

    const players = ['a', 'b', 'c', 'd'];
    for (const p of players) expect_ok(zpy.add_player(p));
    expect_ok(zpy.start_game('a'));

    // skip to the end of the last trick, with the host still alone
    const tr = new TrumpMeta(Suit.HEARTS, 2);
    zpy.tr = tr;
    zpy.host = 'a';
    zpy.host_team = new Set(['a']);
    zpy.kitty = [new CardBase(Suit.SPADES, Rank.A)];
    zpy.leader = zpy.winning = 'b';
    zpy.phase = ZPY.Phase.FOLLOW;
    for (const p of players) {
      zpy.hands[p] = new Hand(new CardPile([], tr));
      zpy.points[p] = [];
      zpy.plays[p] = Play.extract([new CardBase(Suit.SPADES, 3)], tr);
    }
    zpy.points['c'] = Array(13).fill(new CardBase(Suit.CLUBS, Rank.K));

    expect_ok(zpy.collect_trick('b'));
    expect([...zpy.atk_team]).to.have.members(['b', 'c', 'd']);

    const outcome = zpy.compute_round_outcome(zpy.kitty);
    expect(outcome.atk_points).to.equal(130);
    expect(outcome.winner).to.equal('attacking');
  });

  it('only lets each player join once, even with id 0', () => {
    const zpy = new ZPY<number>();
    expect_ok(zpy.add_player(0));
    expect(zpy.add_player(0)).instanceof(ZPY.DuplicateActionError);
    expect(zpy.players).to.deep.equal([0]);
  });

  it('lets the owner rearrange fixed teams before the game starts', () => {
    const zpy = new ZPY<PlayerID>({
      ...ZPY.default_rules, team: ZPY.TeamSelectRule.FIXED
    });
    for (const p of ['a', 'b', 'c', 'd']) expect_ok(zpy.add_player(p));

    expect_err(zpy.swap_players('b', 'b', 'c'), ZPY.WrongPlayerError);
    expect_err(zpy.swap_players('a', 'b', 'x'), ZPY.InvalidArgError);
    expect_ok(zpy.swap_players('a', 'b', 'c'));
    expect(zpy.players).to.deep.equal(['a', 'c', 'b', 'd']);

    expect_ok(zpy.start_game('a'));
    expect(zpy.players).to.deep.equal(['a', 'c', 'b', 'd']);
    expect(zpy.current()).to.equal('a');
    expect_err(zpy.swap_players('a', 'b', 'c'), ZPY.BadPhaseError);
  });

  it('holds seats between rounds, and replaces a host who gets removed', () => {
    const zpy = new ZPY<PlayerID>();
    for (const p of ['a', 'b', 'c', 'd']) expect_ok(zpy.add_player(p));
    expect_ok(zpy.start_game('a'));
    zpy.players = ['a', 'b', 'c', 'd'];
    zpy.order = {a: 0, b: 1, c: 2, d: 3};
    zpy.phase = ZPY.Phase.WAIT;
    zpy.host = 'b';
    zpy.host_team = new Set(['b', 'd']);
    zpy.atk_team = new Set(['a', 'c']);
    zpy.consensus = new Set(['b']);

    for (const p of ['a', 'c', 'd']) expect_ok(zpy.next_ready(p));
    expect_ok(zpy.unready('c'));
    expect_ok(zpy.unready('b')); // the host doesn't get ready
    expect(zpy.players).to.deep.equal(['a', 'b', 'c', 'd']);
    expect([...zpy.consensus]).to.have.members(['a', 'b', 'd']);
    expect_err(zpy.next_round('b'), ZPY.InvalidPlayError);

    expect_ok(zpy.rm_player('b'));
    expect(zpy.host).to.equal('d');
    expect([...zpy.consensus]).to.have.members(['a', 'd']);

    for (const p of ['a', 'c', 'd']) expect_ok(zpy.rm_player(p));
    expect(zpy.host).to.equal(null);
    expect_ok(zpy.add_player('c'));
    expect(zpy.host).to.equal('c');
    expect(zpy.owner).to.equal('c');
  });

  it('only lets people act as themselves', () => {
    const users = [0, 1, 2, 3].map(id => ({id, nick: '' + id}));
    const zpy = ZPYEngine.init(ZPY.default_rules);
    const attempt = (who: number, intent: ZPYEngine.Intent) =>
      isOK(ZPYEngine.larp(zpy, intent, users[who], users));

    for (const {id} of users) {
      expect(attempt(id, {kind: 'add_player', args: [id]})).to.equal(true);
    }
    expect(attempt(1, {kind: 'swap_players', args: [0, 1, 2]})).to.equal(false);
    expect(attempt(1, {kind: 'rm_player', args: [2]})).to.equal(false);
    expect(attempt(0, {kind: 'swap_players', args: [0, 1, 2]})).to.equal(true);

    zpy.phase = ZPY.Phase.WAIT;
    zpy.host = 0;
    zpy.consensus = new Set([0, 1]);
    expect(attempt(2, {kind: 'unready', args: [1]})).to.equal(false);
    // 1 is ready, but 3 isn't back yet
    expect(attempt(2, {kind: 'rm_player', args: [1]})).to.equal(false);
    expect(attempt(2, {kind: 'rm_player', args: [3]})).to.equal(true);
    expect(attempt(3, {kind: 'rm_player', args: [2]})).to.equal(false);
  });

  it('can let people keep their triples', () => {
    const tr = new TrumpMeta(Suit.HEARTS, 2);
    const S = (...ranks: number[]) =>
      ranks.map(r => new CardBase(Suit.SPADES, r));
    const D = (...ranks: number[]) =>
      ranks.map(r => new CardBase(Suit.DIAMONDS, r));

    // whether `play` is a legal way to follow `lead`
    const legal = (
      tuple: ZPY.TupleBreakRule,
      lead: CardBase[],
      hand: CardBase[],
      play: CardBase[],
    ): boolean => {
      const zpy = new ZPY<PlayerID>({...ZPY.default_rules, tuple});
      zpy.set_debug();
      for (const p of ['a', 'b', 'c', 'd']) expect_ok(zpy.add_player(p));
      expect_ok(zpy.start_game('a'));
      zpy.tr = tr;
      zpy.phase = ZPY.Phase.FOLLOW;
      zpy.leader = zpy.winning = 'a';
      zpy.lead = Play.extract(lead, tr).fl();
      zpy.plays = {a: zpy.lead} as any;
      zpy.cur_idx = zpy.order['b'];
      zpy.hands['b'] = new Hand(new CardPile(hand, tr));

      const before = zpy.hands['b'].pile.toString();
      const result = zpy.follow_lead('b', Play.extract(play, tr));
      const ok = !(result instanceof ZPY.Error);

      // taking it back restores the hand, as does an illegal play
      if (ok) expect_ok(zpy.undo_play('b'));
      expect(zpy.hands['b'].pile.toString()).to.equal(before);
      return ok;
    };
    const {BREAK, KEEP} = ZPY.TupleBreakRule;
    const pair = S(3, 3);

    // keeping a triple
    const hand = [...S(7, 7, 7, 8, 9), ...D(4, 4)];
    expect(legal(BREAK, pair, hand, S(8, 9))).to.equal(false);
    expect(legal(KEEP, pair, hand, S(8, 9))).to.equal(true);
    // it's still fine to break it up for the pair, but not for a single
    expect(legal(BREAK, pair, hand, S(7, 7))).to.equal(true);
    expect(legal(KEEP, pair, hand, S(7, 7))).to.equal(true);
    expect(legal(KEEP, pair, hand, S(7, 8))).to.equal(false);
    // we still have to follow suit
    expect(legal(KEEP, pair, hand, D(4, 4))).to.equal(false);
    expect(legal(KEEP, pair, S(7, 7, 7, 8), S(7, 7))).to.equal(true);
    expect(legal(KEEP, pair, S(7, 7, 7, 8), S(7, 8))).to.equal(false);

    // actual pairs still have to be played
    const mixed = S(5, 5, 7, 7, 7, 8, 9);
    expect(legal(KEEP, pair, mixed, S(8, 9))).to.equal(false);
    expect(legal(KEEP, pair, mixed, S(5, 5))).to.equal(true);
    const tractor = S(3, 3, 4, 4);
    expect(legal(KEEP, tractor, mixed, S(5, 5, 8, 9))).to.equal(true);
    expect(legal(BREAK, tractor, mixed, S(5, 5, 8, 9))).to.equal(false);

    // same for four of a kind when a triple is led, but not triples
    const quad = S(7, 7, 7, 7, 8, 9, 10);
    expect(legal(BREAK, S(3, 3, 3), quad, S(8, 9, 10))).to.equal(false);
    expect(legal(KEEP, S(3, 3, 3), quad, S(8, 9, 10))).to.equal(true);
    expect(legal(KEEP, S(3, 3, 3), hand, S(7, 8, 9))).to.equal(false);
  });
});
