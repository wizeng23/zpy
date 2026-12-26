import { test, expect, Page } from '@playwright/test'

import { Server } from './server'

const server = new Server(8180);

test.beforeAll(() => server.start());
test.afterAll(() => server.stop());

const hand = (p: Page) => p.locator('.hand [data-rfd-draggable-id]');
const staged = (p: Page) => p.locator('.action [data-rfd-draggable-id]');
const instructions = (p: Page) => p.locator('.instructions');

/*
 * the player whose instructions currently match `text`
 */
async function player_told(pages: Page[], text: string | RegExp) {
  let found: Page;
  await expect(async () => {
    const told: string[] = [];
    for (const p of pages) {
      told.push(await instructions(p).textContent());
      if (told.at(-1).match(text)) {
        found = p;
        return;
      }
    }
    throw new Error(`nobody was told "${text}": ${JSON.stringify(told)}`);
  }).toPass({timeout: 15_000});
  return found;
}

/*
 * wait for `p` to open a new connection and receive the game's state
 *
 * the page keeps showing the old state in the meantime
 */
async function reconnected(p: Page) {
  const ws = await p.waitForEvent('websocket', {timeout: 30_000});
  await ws.waitForEvent('framereceived', {
    predicate: ({payload}) => payload.includes('"verb":"reset"'),
  });
}

/*
 * follow a single-card lead by trying cards until one is legal
 */
async function follow(p: Page) {
  const count = await hand(p).count();

  for (let i = 0; i < count; ++i) {
    await hand(p).nth(i).click();
    await expect(staged(p)).toHaveCount(1);
    await p.keyboard.press('Enter');
    try {
      await expect(staged(p)).toHaveCount(0, {timeout: 300});
      return;
    } catch {
      await p.keyboard.press('Shift+R');
      await expect(staged(p)).toHaveCount(0);
    }
  }
  throw new Error('no legal card to follow with');
}

test('four players play a trick, across a server restart', async ({browser}) => {
  const errors: string[] = [];
  const pages: Page[] = [];

  for (let i = 0; i < 4; ++i) {
    const page = await (await browser.newContext()).newPage();
    page.on('console', m => {
      if (process.env.DEBUG && m.type() === 'error') console.log(i, m.text());
    });
    page.on('pageerror', e => errors.push(`player ${i}: ${e}`));
    pages.push(page);
  }
  const [owner, ...others] = pages;

  await test.step('create and join', async () => {
    await owner.goto(server.url);
    await owner.getByText('new game', {exact: true}).click();
    await owner.waitForURL(/\/zpy\/[0-9a-f-]{36}$/);
    for (const p of others) await p.goto(owner.url());
    for (const p of pages) {
      await expect(p.locator('.player-info')).toHaveCount(4);
    }
  });

  await test.step('rename', async () => {
    await owner.locator('.player-info.me .nick').dblclick();
    await owner.locator('.nick-edit').fill('小明');
    await owner.keyboard.press('Enter');
    await expect(others[0].getByText('小明')).toBeVisible();
  });

  await test.step('draw the whole deck with auto-draw', async () => {
    await owner.keyboard.press('Enter');
    for (const p of pages) await p.getByText('auto-draw').click();
    for (const p of pages) {
      await expect(instructions(p)).toContainText(
        'no more trump bids', {timeout: 60_000}
      );
    }
  });

  await test.step('get ready', async () => {
    for (const p of pages) await p.keyboard.press('Enter');
    for (const p of pages) {
      // everyone is shown the kitty if nobody bid
      await expect(p.locator('.reveal')).toBeVisible();
      await p.keyboard.press('Escape');
      await expect(p.locator('.reveal')).toHaveCount(0);
    }
  });

  const host = await player_told(pages, 'take the kitty');

  await test.step('replace the kitty, using drag and drop', async () => {
    const size = await staged(host).count();
    const total = size + await hand(host).count();

    // take one card and drag it back
    await staged(host).first().click();
    await expect(staged(host)).toHaveCount(size - 1);

    const from = await hand(host).first().boundingBox();
    const to = await staged(host).first().boundingBox();
    await host.mouse.move(from.x + 5, from.y + 20);
    await host.mouse.down();
    await host.mouse.move(from.x + 15, from.y + 10, {steps: 3});
    await host.mouse.move(to.x + 5, to.y + 20, {steps: 15});
    await host.mouse.up();
    await expect(staged(host)).toHaveCount(size);

    await host.keyboard.press('Enter');
    await expect(hand(host)).toHaveCount(total - size);
  });

  await test.step('call a friend', async () => {
    await host.locator('.friend-selector-unit > div').first().click();
    await host.keyboard.press('Enter');
    await expect(instructions(host)).toContainText('submit your lead');
  });

  await test.step('restart the server', async () => {
    const sizes = await Promise.all(pages.map(p => hand(p).count()));
    const waits = Promise.all(pages.map(reconnected));
    await server.stop();
    await server.start();
    await waits;

    // players can also leave and come back
    await others[0].reload();

    for (const [i, p] of pages.entries()) {
      await expect(hand(p)).toHaveCount(sizes[i]);
    }
    await expect(instructions(host)).toContainText('submit your lead');
  });

  await test.step('play a trick', async () => {
    const size = await hand(host).count();
    await hand(host).first().click();
    await host.keyboard.press('Enter');

    for (let i = 0; i < 3; ++i) {
      await follow(await player_told(pages, 'to submit your play'));
    }
    const winner = await player_told(pages, 'you won the trick');
    await winner.keyboard.press('Enter');
    await expect(instructions(winner)).toContainText('submit your lead');
    for (const p of pages) await expect(hand(p)).toHaveCount(size - 1);
  });

  expect(errors).toEqual([]);
});
