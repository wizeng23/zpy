import { test, expect, Page } from '@playwright/test'

import { Server } from './server'

const server = new Server(8186);

test.beforeAll(() => server.start());
test.afterAll(() => server.stop());

test('send reactions', async ({browser}) => {
  const ann = await (await browser.newContext()).newPage();
  await ann.goto(server.url);
  await ann.getByText('new game', {exact: true}).click();
  await expect(ann.locator('.player-info')).toHaveCount(1);

  const bob = await (await browser.newContext()).newPage();
  await bob.goto(ann.url());
  for (const p of [ann, bob]) {
    await expect(p.locator('.player-info')).toHaveCount(2);
  }

  const mine = (p: Page) => p.locator('.player-info.me .reaction-bubble');
  const theirs = (p: Page) =>
    p.locator('.player-info:not(.me) .reaction-bubble');

  // with the keyboard
  await ann.keyboard.press('2');
  await expect(mine(ann)).toHaveText('😂');
  await expect(theirs(bob)).toHaveText('😂');
  await expect(mine(bob)).toHaveCount(0);

  // with the picker, at the same time as someone else
  await bob.locator('.reaction-toggle').click();
  if (process.env.SHOTS) {
    await bob.screenshot({path: `${process.env.SHOTS}/reactions.png`});
  }
  await bob.getByRole('button', {name: 'huh'}).click();
  await expect(bob.locator('.reaction-picker')).toHaveCount(0);
  await expect(mine(bob)).toHaveText('❓');
  await expect(theirs(ann)).toHaveText('❓');

  // they go away
  for (const p of [ann, bob]) {
    await expect(p.locator('.reaction-bubble')).toHaveCount(0);
  }

  // typing a number isn't a reaction
  await ann.locator('.player-info.me .nick').dblclick();
  await ann.locator('.nick-edit').press('3');
  await ann.keyboard.press('Enter');
  await ann.keyboard.press('4');
  await expect(theirs(bob)).toHaveText('😡');
  await expect(theirs(bob)).toHaveCount(1);
});
