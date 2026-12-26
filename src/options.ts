/*
 * global options
 */

/*
 * debug level; 0 to disable
 */
export const debug: number = 1;

/*
 * maximum nickname length
 */
export const nick_limit: number = 23;

/*
 * nickname for people who haven't picked one
 */
export const default_nick: string = 'unnamed friend';

/*
 * how long to wait after a change before saving a game, in ms
 */
export const save_delay: number = 1000 * 2; // 2 seconds

/*
 * session inactivity allowace, in ms
 */
export const session_expiry: number = 1000 * 60 * 60 * 24 * 365; // 1 year

/*
 * server websocket ping interval, in ms
 */
export const ping_interval: number = 1000 * 30; // 30 seconds

/*
 * client initial reconnect delay, in ms
 */
export const reconnect_delay: number = 500; // 0.5 seconds

/*
 * maximum number of players a game can support
 */
export const max_players: number = 14;

/*
 * maximum number of games a user can be in
 */
export const max_games: number = 8;

/*
 * minimum time between reactions from the same player, in ms
 */
export const reaction_interval: number = 300; // 0.3 seconds

/*
 * how long reactions are shown for, in ms
 */
export const reaction_duration: number = 1000 * 3; // 3 seconds
