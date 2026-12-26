/*
 * history and stats, as the server sends them
 */

import { Rank, Suit } from 'lib/zpy/cards'

export type Card = [Suit, Rank];
export type Team = 'host' | 'attacking';

export type Stats = {
  games: number;
  games_won: number;

  rounds: number;
  rounds_won: number;
  hosted: number;
  hosted_won: number;
  friended: number;
  friended_won: number;
  attacked: number;
  attacked_won: number;

  tricks: number;
  tricks_won: number;
  points: number;

  // ranks gained in total, and in the best round
  climb: number;
  best_climb: number;
  highest_rank: null | Rank;

  // people we've played with, most rounds first
  others: {
    nick: string;
    together: number;
    together_won: number;
    against: number;
    against_won: number;
  }[];
};

export type GameSummary = {
  id: string;
  started_at: string;
  last_played_at: string;
  // whether people have stopped playing; there's no winner before that
  over: boolean;
  // whether we still have the game itself, so that people can continue it
  playable: boolean;
  rounds: number;
  // most ranks gained first
  players: {
    uid: number;
    nick: string;
    climb: number;
    won: boolean;
    me: boolean;
  }[];
};

export type Round = {
  number: number;
  host: number;
  trump: Card;
  friends: {card: Card, nth: number}[];
  kitty: Card[];
  winner: Team;
  delta: number;
  atk_points: number;
  kitty_points: number;
  ended_at: string;
  // in turn order
  players: {
    uid: number;
    nick: string;
    team: Team;
    tricks: number;
    points: number;
    climb: number;
    rank_before: Rank;
    rank_after: Rank;
  }[];
  tricks: {
    winner: number;
    points: number;
    plays: [number, Card[]][];
  }[];
};

export type GameDetail = GameSummary & {history: Round[]};
