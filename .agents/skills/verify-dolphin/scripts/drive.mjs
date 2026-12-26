#!/usr/bin/env node
// Uses the web app the way a user does, with the real model, and fails when it does not do what it should.
//   drive.mjs <work|several|stop|change|away|call>
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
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

/** What the microphone of a call hears: silence, and these words at these seconds. */
const SAYS = [[16, 'Please send me a simple recipe for lemon rice in the chat.'], [33, 'Thank you. Goodbye, you can hang up now.']];
/** Needs `say` of macOS, and ffmpeg. */
function recordMicrophone() {
  const files = SAYS.map(([, words], index) => {
    const file = join(run, `says-${index}.aiff`);
    execFileSync('say', ['-v', 'Samantha', '-o', file, words]);
    return file;
  });
  const delays = SAYS.map(([at], index) => `[${index}]adelay=${at * 1000}:all=1[a${index}]`).join(';');
  const mix = `${SAYS.map((_, index) => `[a${index}]`).join('')}amix=inputs=${SAYS.length}:normalize=0,apad=pad_dur=30`;
  const output = join(run, 'microphone.wav');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap((file) => ['-i', file]), '-filter_complex', `${delays};${mix}`, '-ar', '48000', '-ac', '1', output]);
  return output;
}

const recording = name === 'call' ? recordMicrophone() : null;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({
  viewport: { width: Number(process.env.WIDTH ?? 390), height: Number(process.env.HEIGHT ?? 844) },
  deviceScaleFactor: 2,
  colorScheme: process.env.THEME ?? 'light',
});
if (name === 'call') {
  // macOS asks for the microphone itself, which nobody can answer here, so the page gets a recording.
  await context.route('**/microphone.wav', (route) => route.fulfill({ path: recording }));
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const room = new AudioContext();
      const voice = room.createBufferSource();
      voice.buffer = await room.decodeAudioData(await (await fetch('/microphone.wav')).arrayBuffer());
      const stream = room.createMediaStreamDestination();
      voice.connect(stream);
      voice.start();
      return stream.stream;
    };
  });
}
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
  async call() {
    await page.goto(`http://127.0.0.1:${WEB_PORT}/settings`);
    const sample = page.waitForResponse((response) => response.url().includes('simran'), { timeout: 20000 });
    must(await page.getByRole('radio', { name: /^Ishita/ }).isChecked(), 'Dolphin has the voice of Ishita at first');
    await page.getByRole('radio', { name: /^Simran/ }).click();
    must((await sample).ok(), 'a tap on a voice in Settings plays it');
    must(await page.getByRole('radio', { name: /^Simran/ }).isChecked(), 'and picks it');
    await page.waitForTimeout(400);
    await shot('settings');
    await page.goto(`http://127.0.0.1:${WEB_PORT}/chat`);
    await page.getByLabel('Call Dolphin').click();
    must(await until(() => page.getByText('Talk with Dolphin').isVisible(), 5), 'it says first where the voice goes');
    await page.waitForTimeout(600);
    await shot('asks');
    await page.getByRole('button', { name: 'Start call' }).click();
    must(await until(() => page.getByText(/^0:0\d$/).isVisible(), 10), 'Dolphin picks up, and the time runs');
    await page.waitForTimeout(600);
    await shot('on-call');
    await page.getByRole('button', { name: 'Voice', exact: true }).click();
    await page.waitForTimeout(600);
    must(await page.getByRole('radio', { name: /^Simran/ }).isChecked(), 'the call has the voice from Settings');
    await page.getByRole('radio', { name: /^Rahul/ }).click();
    must(await until(() => page.getByRole('radio', { name: /^Rahul/ }).isChecked(), 5), 'another voice can be picked during the call');
    await shot('voices');
    await page.getByRole('button', { name: 'Voice', exact: true }).click();
    // The user goes on typing meanwhile.
    await box.fill('what is 17*23?');
    await page.getByLabel('Send', { exact: true }).click();
    must(await until(() => page.getByText('391').count(), 20), 'a typed question is answered in the chat during the call');
    must(await page.getByRole('button', { name: 'End call' }).isVisible(), 'and the call goes on');
    await page.waitForTimeout(600);
    await shot('typed');
    must(await until(async () => /rice/i.test(await replies.last().innerText().catch(() => '')), 30), 'what was asked for aloud is in the chat');
    await page.waitForTimeout(600);
    await shot('sent');
    must(await until(async () => !(await page.getByRole('button', { name: 'End call' }).isVisible()), 40), 'Dolphin hangs up after the goodbye');
    const card = page.getByRole('article', { name: 'Voice call' });
    must(await until(async () => /\d+ sec/.test(await card.innerText().catch(() => '')), 15), 'one message with its length is left');
    must((await card.innerText()).split('\n').length === 2, 'and nothing of what was said');
    await page.waitForTimeout(600);
    await shot('after');
    const before = await replies.count();
    await send('What did we talk about on the call? One sentence.');
    must(await until(async () => (await replies.count()) > before && /rice/i.test(await replies.last().innerText()), 40), 'but Dolphin knows it when asked');
    await page.waitForTimeout(800);
    await shot('asked');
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
