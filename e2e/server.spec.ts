import { test, expect } from '@playwright/test'
import { WebSocket } from 'ws'

import { Server, new_guest } from './server'

const server = new Server(8181);

test.beforeAll(() => server.start());
test.afterAll(() => server.stop());

async function new_game() {
  const cookie = await new_guest(server.url);
  const res = await fetch(`${server.url}/api/new_game`, {
    method: 'POST',
    headers: {cookie},
  });
  return {id: await res.text(), cookie};
}

function connect(id: string, headers: Record<string, string>) {
  return new WebSocket(`ws://localhost:${server.port}/zpy/${id}/`, {headers});
}

const closed = (ws: WebSocket) => new Promise<number>(
  resolve => ws.on('close', code => resolve(code))
);

async function expect_alive() {
  expect(server.proc.exitCode).toBeNull();
  expect((await fetch(`${server.url}/healthz`)).status).toBe(200);
}

test('serves pages with the public url filled in', async () => {
  const { id } = await new_game();
  for (const path of ['/', '/stats', '/history', `/zpy/${id}`]) {
    const res = await fetch(server.url + path);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`content="${server.url}"`);
    expect(html).not.toContain('__PUBLIC_URL__');
  }
  expect((await fetch(`${server.url}/zpy/not-a-game`)).status).toBe(404);
});

test('rejects a websocket without cookies', async () => {
  const { id } = await new_game();
  expect(await closed(connect(id, {}))).toBe(4243);
  await expect_alive();
});

test('needs an account for everything about games', async () => {
  for (const path of ['stats', 'history', 'history/x']) {
    expect((await fetch(`${server.url}/api/${path}`)).status).toBe(401);
  }
  const res = await fetch(`${server.url}/api/new_game`, {method: 'POST'});
  expect(res.status).toBe(401);
});

test('kicks a client that skips the introduction', async () => {
  const { id, cookie } = await new_game();
  const ws = connect(id, {cookie});
  ws.on('open', () => ws.send('{"verb":"req:reset"}'));
  expect(await closed(ws)).toBe(4242);
  await expect_alive();
});

test('kicks a client that sends garbage', async () => {
  const { id, cookie } = await new_game();
  const ws = connect(id, {cookie});
  ws.on('open', () => ws.send('not json'));
  expect(await closed(ws)).toBe(4242);
  await expect_alive();
});

test('survives a malformed websocket frame', async () => {
  const { id, cookie } = await new_game();
  const ws = connect(id, {cookie});
  ws.on('error', () => {});
  ws.on('open', () => (ws as any)._socket.write(Buffer.alloc(4, 0xff)));
  await closed(ws);
  await expect_alive();
});

test('rejects game ids that are names of builtins', async () => {
  const { cookie } = await new_game();
  for (const id of ['constructor', '__proto__', 'toString']) {
    expect(await closed(connect(id, {cookie}))).not.toBe(1006);
  }
  await expect_alive();
});

test('only allows changing nicknames in ways that get checked', async () => {
  const { cookie } = await new_game();
  const post = (path: string, body: object) => fetch(server.url + path, {
    method: 'POST',
    headers: {cookie, origin: server.url, 'content-type': 'application/json'},
    body: JSON.stringify(body),
  });
  const long = 'x'.repeat(500);
  expect((await post('/api/auth/update-user', {name: long})).status).toBe(404);
  expect(await (await post('/api/set_nick', {nick: long})).json()).toBe(false);
  expect(await (await post('/api/set_nick', {nick: 'ok'})).json()).toBe(true);
});

test('limits how fast people can react', async () => {
  const { id, cookie } = await new_game();
  const ws = connect(id, {cookie});
  const reactions: string[] = [];

  const send = (msg: object) => ws.send(JSON.stringify(msg));
  const react = (reaction: string) => send({verb: 'req:react', reaction});

  ws.on('open', () => send({verb: 'req:hello', nick: ''}));
  await new Promise<void>(resolve => ws.on('message', data => {
    const msg = JSON.parse('' + data);
    if (msg.verb === 'hello') send({verb: 'req:reset'});
    if (msg.verb === 'reset') resolve();
    if (msg.command?.effect.verb === 'user:react') {
      reactions.push(msg.command.effect.reaction);
    }
  }));

  for (let i = 0; i < 20; ++i) react('laugh');
  await expect.poll(() => reactions).toEqual(['laugh']);
  await new Promise(resolve => setTimeout(resolve, 400));
  react('sad');
  await expect.poll(() => reactions).toEqual(['laugh', 'sad']);

  // only ones we know about
  react('<b>hi</b>');
  await closed(ws);
  expect(reactions.length).toBe(2);
  await expect_alive();
});
