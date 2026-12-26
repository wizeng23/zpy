/*
 * assertion wrapper
 */

export default function assert(
  cond: boolean,
  msg?: string,
  ...args: any[]
) {
  if (msg) console.assert(cond, msg, ...args);
  if (!cond) throw new Error(msg ?? 'assertion failed');
}
