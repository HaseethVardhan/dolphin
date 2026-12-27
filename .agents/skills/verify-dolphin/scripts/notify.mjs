#!/usr/bin/env node
// Notifications in a real browser, through the real service of Google, from turning them on to signing out.
// Not a flow of drive.mjs, because Playwright starts Chrome with push messages turned off.
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { PORT = '3111', WEB_PORT = '8099', POSTGRES = 'postgresql://localhost:5432' } = process.env;
const run = join(process.env.TMPDIR ?? '/tmp', `verify-dolphin-${PORT}`);
const evidence = process.env.EVIDENCE ?? join(process.env.TMPDIR ?? tmpdir(), 'verify-dolphin-evidence');
const { chromium } = createRequire(join(run, 'package.json'))('playwright-core');
const database = `${POSTGRES}/${readFileSync(join(run, 'database'), 'utf8').trim()}`;
const site = `http://127.0.0.1:${WEB_PORT}`;
const LONGEST_MS = 150_000;
mkdirSync(evidence, { recursive: true });

const startedAt = Date.now();
const note = (text) => console.log(`${((Date.now() - startedAt) / 1000).toFixed(1).padStart(6)}s  ${text}`);
const must = (isSo, what) => {
  note(`${isSo ? 'ok  ' : 'FAIL'} ${what}`);
  if (!isSo) process.exitCode = 1;
};
const until = async (isMet, seconds) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) {
    if (await isMet()) return true;
  }
  return false;
};
const sql = (query) => execFileSync('psql', ['-qAt', database, '-c', query]).toString().trim();

const profile = mkdtempSync(join(tmpdir(), 'verify-dolphin-chrome-'));
const debugPort = Number(PORT) + 5_000;
const chrome = spawn(
  process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, '--no-first-run', '--use-mock-keychain', 'about:blank'],
  { stdio: 'ignore' },
);
const end = async () => {
  const closed = new Promise((resolve) => chrome.on('exit', resolve));
  chrome.kill();
  await closed;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  note(process.exitCode ? 'BROKEN' : `good. Screenshots in ${evidence}`);
  process.exit();
};
setTimeout(() => {
  must(false, 'it takes too long');
  void end();
}, LONGEST_MS);

try {
  let browser = null;
  await until(async () => (browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`).catch(() => null)), 15);
  const context = browser.contexts()[0];
  await context.grantPermissions(['notifications'], { origin: site });
  const session = await (await fetch(`http://127.0.0.1:${Number(PORT) + 1}`)).text();
  const user = JSON.parse(session).user.id;
  await context.addInitScript(([value, userId]) => {
    localStorage.setItem('sb-127-auth-token', value);
    const isNew = localStorage.getItem('dolphin-preferences') === null;
    if (isNew) localStorage.setItem('dolphin-preferences', JSON.stringify({ welcomed: { userId, name: '' }, wantsNotifications: false }));
  }, [session, user]);
  const page = context.pages()[0];
  await page.setViewportSize({ width: 1280, height: 860 });
  page.on('pageerror', (error) => must(false, `the page broke: ${error.message}`));

  const shown = () =>
    page.evaluate(async () => {
      const worker = await navigator.serviceWorker.getRegistration('/sw.js');
      return ((await worker?.getNotifications()) ?? []).map(({ title, body }) => `${title}: ${body}`);
    });
  const devices = () => Number(sql(`select count(*) from push_tokens where user_id = '${user}'`));
  const goTo = (name) => page.getByRole('link', { name, exact: true }).click();
  // Without a window, a tab is never in the background.
  const setHidden = (isHidden) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, isHidden);
  const say = async (text) => {
    await page.getByLabel('Message Dolphin').fill(text);
    await page.getByLabel('Send', { exact: true }).click();
  };

  await page.goto(`${site}/settings`);
  const toggle = page.getByRole('switch', { name: 'Notifications on this device' });
  await toggle.waitFor({ timeout: 40_000 });
  must(devices() === 0, 'nobody is notified who has not asked for it');
  await toggle.click();
  must(await until(() => devices() === 1, 35), 'one switch turns them on');
  const test = page.getByRole('button', { name: 'Send a test' });
  await test.waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(evidence, 'notify-1-on.png') });
  await test.click();
  must(await until(async () => (await shown()).join().includes('Notifications are on'), 15), 'a test arrives');

  await goTo('Chat');
  must(await until(async () => (await shown()).length === 0, 5), 'the chat takes away what is there');
  await say('Reply with just: hello');
  await until(async () => (await page.getByRole('article', { name: 'Dolphin' }).count()) > 0, 30);
  await page.waitForTimeout(2_000);
  must((await shown()).length === 0, 'nothing comes while the user looks');
  await say('Reply with just: good evening');
  await page.waitForTimeout(150);
  await setHidden(true);
  must(await until(async () => (await shown()).join().includes('Dolphin replied'), 30), 'with the tab in the background, a reply is announced');
  must(!(await shown()).join().includes('evening'), 'without what it says');
  await setHidden(false);

  await goTo('Settings');
  const id = randomUUID();
  sql(`insert into memories (id, user_id, type, content, data, source_message_ids, updated_at) values ('${id}', '${user}', 'prospective', 'Remind me to call mom', '{}', '{}', now());
    insert into reminders (memory_id, user_id, kind, trigger_type, due_at, updated_at) values ('${id}', '${user}', 'remind', 'time', now(), now())`);
  must(await until(async () => (await shown()).includes('Reminder: Call mom'), 40), 'a reminder comes also while the user looks');
  const worker = context.serviceWorkers().find((one) => one.url().endsWith('/sw.js'));
  await worker.evaluate(async () => {
    const [notification] = await self.registration.getNotifications();
    self.dispatchEvent(new NotificationEvent('notificationclick', { notification }));
  });
  must(await until(() => new URL(page.url()).pathname === '/chat', 5), 'a click on it leads to the chat in the same tab');

  await goTo('Settings');
  await page.getByRole('switch', { name: 'Reminders and tasks' }).click();
  must(await until(() => sql(`select muted_notifications from user_profiles where id = '${user}'`) === '{reminders}', 5), 'reminders can be turned off');
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(evidence, 'notify-2-muted.png') });
  await page.getByRole('button', { name: 'Sign out' }).click();
  must(await until(() => devices() === 0, 6), 'after signing out the server knows no device');
  const isSubscribed = () =>
    page.evaluate(async () => Boolean(await (await navigator.serviceWorker.getRegistration('/sw.js'))?.pushManager.getSubscription()));
  must(await until(async () => !(await isSubscribed()), 5), 'and the browser takes nothing more');
} catch (error) {
  must(false, String(error));
}
await end();
