import { test, expect, Page } from '@playwright/test'

import { Server } from './server'

const server = new Server(8184);

test.beforeAll(() => server.start());
test.afterAll(() => server.stop());

const teams = (p: Page) => p.locator('.team-list').evaluateAll(
  els => els.map(el => [...el.querySelectorAll('button')].map(b => b.textContent))
);

test('rearrange fixed teams', async ({browser}) => {
  const pages: Page[] = [];
  for (const nick of ['ann', 'bob', 'cat', 'dan']) {
    const page = await (await browser.newContext()).newPage();
    if (pages.length === 0) {
      await page.goto(server.url);
      await page.getByText('new game', {exact: true}).click();
    } else {
      await page.goto(pages[0].url());
    }
    await page.locator('.player-info.me .nick').dblclick();
    await page.locator('.nick-edit').fill(nick);
    await page.keyboard.press('Enter');
    pages.push(page);

    if (nick === 'cat') {
      await pages[0].getByText('fixed', {exact: true}).click();
      await expect(page.getByText('need an even number')).toBeVisible();
    }
  }
  const [owner, ...others] = pages;

  for (const p of pages) {
    await expect.poll(() => teams(p)).toEqual([['ann', 'cat'], ['bob', 'dan']]);
  }
  await expect(others[0].locator('.team-list button').first()).toBeDisabled();

  await owner.locator('.team-list').getByText('bob').click();
  await owner.locator('.team-list').getByText('cat').click();
  for (const p of pages) {
    await expect.poll(() => teams(p)).toEqual([['ann', 'bob'], ['cat', 'dan']]);
  }

  // the owner's tab says that they can start the game
  const icon = (p: Page) => p.locator('link[rel="icon"]');
  await expect(owner).toHaveTitle('Tractor');
  await expect(icon(owner)).toHaveAttribute('href', /tractor-turn\.png$/);
  await expect(icon(others[0])).toHaveAttribute('href', /tractor\.png$/);
  for (const p of [owner, others[0]]) {
    const href = await icon(p).getAttribute('href');
    expect((await p.request.get(server.url + href)).ok()).toBe(true);
  }

  const keep = (p: Page) => p.locator('.tuple-opt', {hasText: 'keep'});
  await keep(owner).click();
  await expect(keep(owner)).toHaveClass(/selected/);
  if (process.env.SHOTS) {
    await owner.screenshot({path: `${process.env.SHOTS}/teams-owner.png`});
    await others[0].screenshot({path: `${process.env.SHOTS}/teams-other.png`});
  }

  // leaving before the game starts makes someone else the owner, and they
  // should see the current settings
  await owner.close();
  await expect(keep(others[1])).toHaveClass(/selected/);
});
