import { test, expect, BrowserContext, Page } from '@playwright/test'

import { Server } from './server'

const server = new Server(8183);

test.beforeAll(() => server.start());
test.afterAll(() => server.stop());

type Profile = {sub: string, given_name: string, name: string, email: string};

let next = 0;
const profile = (given_name: string): Profile => {
  const sub = `${Date.now()}-${process.pid}-${next++}`;
  return {
    sub, given_name, name: `${given_name} Lastname`, email: `${sub}@example.com`,
  };
};

/*
 * have google immediately sign `context` in as `who`, or cancel if null
 */
async function use_google(context: BrowserContext, who: null | Profile) {
  await context.route('https://accounts.google.com/**', route => {
    const params = new URL(route.request().url()).searchParams;
    const back = new URL(params.get('redirect_uri'));
    back.searchParams.set('state', params.get('state'));
    if (who === null) {
      back.searchParams.set('error', 'access_denied');
    } else {
      back.searchParams.set(
        'code', Buffer.from(JSON.stringify(who)).toString('base64url')
      );
    }
    return route.fulfill({
      contentType: 'text/html',
      body: `<script>location.href = ${JSON.stringify(back.href)}</script>`,
    });
  });
}

const nick = (p: Page) => p.locator('.account-nick');
const sign_in = (p: Page) => p.getByRole('button', {name: /^sign in/});
const seats = (p: Page) => p.locator('.player-info');
const my_seat = (p: Page) => p.locator('.player-info.me');

async function new_game(p: Page) {
  await p.goto(server.url);
  await p.getByText('new game', {exact: true}).click();
  await p.waitForURL(/\/zpy\//);
  await expect(my_seat(p)).toBeVisible();
}

test('sign in and out from the home page', async ({page, context}) => {
  await use_google(context, profile('Alice'));
  await page.goto(server.url);
  await sign_in(page).click();
  await expect(nick(page)).toHaveText('Alice');

  await page.getByText('sign out').click();
  await expect(sign_in(page)).toBeVisible();
  await expect(nick(page)).toHaveCount(0);
});

test('visiting the home page does not create a guest', async ({page}) => {
  await page.goto(server.url);
  await expect(sign_in(page)).toBeVisible();
  expect(await page.context().cookies()).toEqual([]);
});

test('a guest keeps their seat and name when they sign in', async (
  {page, context, browser}
) => {
  await new_game(page);
  await my_seat(page).locator('.nick').dblclick();
  await page.locator('.nick-edit').fill('lucky');
  await page.keyboard.press('Enter');

  const friend = await (await browser.newContext()).newPage();
  await friend.goto(page.url());
  await expect(seats(friend)).toHaveCount(2);
  await expect(friend.getByText('lucky')).toBeVisible();

  const url = page.url();
  await use_google(context, profile('Alice'));
  await sign_in(page).click();
  await expect(sign_in(page)).toHaveCount(0);
  expect(page.url()).toBe(url);

  await expect(seats(page)).toHaveCount(2);
  await expect(my_seat(page)).toContainText('lucky');
  await expect(seats(friend)).toHaveCount(2);

  await page.goto(server.url);
  await expect(nick(page)).toHaveText('lucky');
});

test('the same account in two browsers', async ({page, context, browser}) => {
  const alice = profile('Alice');
  await use_google(context, alice);
  await page.goto(server.url);
  await sign_in(page).click();
  await expect(nick(page)).toHaveText('Alice');
  await new_game(page);

  const other_context = await browser.newContext();
  await use_google(other_context, alice);
  const other = await other_context.newPage();
  await other.goto(server.url);
  await sign_in(other).click();
  await expect(nick(other)).toHaveText('Alice');

  await other.goto(page.url());
  await expect(my_seat(other)).toBeVisible();
  await expect(seats(other)).toHaveCount(1);
});

test('cancelling leaves you as a guest in your seat', async ({page, context}) => {
  await new_game(page);
  await use_google(context, null);
  await sign_in(page).click();
  await page.waitForURL(/error=/);
  await expect(my_seat(page)).toBeVisible();
  await expect(sign_in(page)).toBeVisible();
});
