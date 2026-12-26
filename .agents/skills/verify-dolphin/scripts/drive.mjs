#!/usr/bin/env node
// Uses the web app the way a user does, with the real model, and fails when it does not do what it should.
//   drive.mjs <work|several|stop|change|away>
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { PORT = '3111', WEB_PORT = '8099' } = process.env;
const run = join(process.env.TMPDIR ?? '/tmp', `verify-dolphin-${PORT}`);
const evidence = process.env.EVIDENCE ?? join(process.env.TMPDIR ?? tmpdir(), 'verify-dolphin-evidence');
const { chromium } = createRequire(join(run, 'package.json'))('playwright-core');
mkdirSync(evidence, { recursive: true });

const name = process.argv[2];
const startedAt = Date.now();
const note = (text) => console.log(`${((Date.now() - startedAt) / 1000).toFixed(1).padStart(6)}s  ${text}`);
const must = (isSo, what) => {
  note(`${isSo ? 'ok  ' : 'FAIL'} ${what}`);
  if (!isSo) process.exitCode = 1;
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const session = await (await fetch(`http://127.0.0.1:${Number(PORT) + 1}`)).text();
await context.addInitScript((value) => localStorage.setItem('sb-127-auth-token', value), session);
const page = await context.newPage();
page.on('pageerror', (error) => must(false, `the page broke: ${error.message}`));
await page.goto(`http://127.0.0.1:${WEB_PORT}/chat`);

const box = page.getByLabel('Message Dolphin');
const stops = page.getByRole('button', { name: /^Stop:/ });
const replies = page.getByRole('article', { name: 'Dolphin' });
let shots = 0;
const shot = (what) => page.screenshot({ path: join(evidence, `${name}-${(shots += 1)}-${what}.png`) });
const send = async (text) => {
  note(`says "${text}"`);
  await box.fill(text);
  await page.getByLabel('Send', { exact: true }).click();
};
const until = async (isMet, seconds) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await page.waitForTimeout(100)) {
    if (await isMet()) return true;
  }
  return false;
};
/** There is one line, whatever is behind it. */
const showsWork = (isShown, seconds = 40) => until(async () => (await stops.count()) === (isShown ? 1 : 0), seconds);
const says = () => stops.first().getAttribute('aria-label', { timeout: 1000 }).catch(() => null);
/** Every answer, by what a user would see: words, links, and no trace of tools. */
const TRACES = /helper|subtask|startWork|workReports|used the tool|tool_call|<function|<\|/i;
const looksRight = async (index) => {
  const text = await replies.nth(index).innerText();
  must(!TRACES.test(text), `answer ${index + 1} shows no trace of tools`);
  must(text.length > 200, `answer ${index + 1} says something (${text.length} characters)`);
  must((await replies.nth(index).getByRole('link').count()) > 0, `answer ${index + 1} has links`);
};

const FLOWS = {
  async work() {
    await send('Research software internships in Bangalore for summer 2027');
    must(await showsWork(true), 'one line says what Dolphin is doing');
    must((await replies.first().innerText()).length < 260, 'its reply is one short line');
    await shot('working');
    await send('what is 17*23?');
    must(await until(() => page.getByText('391').count(), 30), 'it answers something else meanwhile');
    const before = await replies.count();
    await shot('chatting');
    must(await until(async () => (await replies.count()) > before, 200), 'the answer comes by itself');
    must(await showsWork(false, 5), 'the line is gone');
    await looksRight(before);
    await page.waitForTimeout(1500);
    await shot('answer');
    await page.reload();
    must(await until(async () => (await replies.count()) === before + 1, 20), 'it is there after a reload, once');
  },
  async several() {
    await send('Do these in parallel: research software internships in Bangalore for summer 2027, compare 3 phones under 20000, and find weekend treks near Pune');
    must(await showsWork(true), 'one line for all of it');
    must(await until(async () => (await says())?.includes('3 things'), 5), 'it says that there are three things');
    await page.waitForTimeout(1500);
    await shot('working');
    must(await until(async () => (await replies.count()) >= 4, 280), 'three answers come, one for each thing');
    must(await showsWork(false, 5), 'the line is gone');
    for (const index of [1, 2, 3]) await looksRight(index);
    await page.waitForTimeout(1500);
    await shot('answers');
  },
  async stop() {
    await send('Compare broadband plans in Bangalore');
    must(await showsWork(true), 'the work starts');
    await stops.first().click();
    must(await showsWork(false, 3), 'the line goes at once');
    const before = await replies.count();
    await page.waitForTimeout(60_000);
    must((await replies.count()) === before, 'no answer comes in the next minute');
    await shot('stopped');
  },
  async change() {
    await send('Find weekend treks near Pune');
    must(await showsWork(true), 'the work starts');
    const old = await stops.first().getAttribute('aria-label');
    await send('only easy ones, my parents are coming');
    must(await until(async () => (await replies.count()) >= 2 && (await stops.count()) === 1, 40), 'one piece of work goes on');
    note(`${old} -> ${await stops.first().getAttribute('aria-label')}`);
    must(await until(async () => (await replies.count()) >= 3, 200), 'one answer comes');
    await page.waitForTimeout(5_000);
    must((await replies.count()) === 3, 'and no second one');
    await looksRight(2);
    await shot('answer');
  },
  async away() {
    await send('Compare 3 phones under 20000');
    must(await showsWork(true), 'the work starts');
    const title = await page.title();
    // A headless page is never hidden, so the browser's word for it is replaced.
    await page.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }));
    must(await until(async () => (await page.title()).includes('answered'), 200), 'the tab says that it answered');
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    must((await page.title()) === title, 'the title is back when the user is');
    await shot('back');
  },
};

if (!FLOWS[name]) {
  console.error(`Choose one of: ${Object.keys(FLOWS).join(', ')}`);
  process.exitCode = 2;
} else {
  await FLOWS[name]().catch((error) => must(false, String(error)));
}
await browser.close();
note(`${process.exitCode ? 'BROKEN' : 'good'}. Screenshots in ${evidence}`);
