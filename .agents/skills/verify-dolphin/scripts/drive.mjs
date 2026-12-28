#!/usr/bin/env node
// Uses the web app the way a user does, with the real model, and fails when it does not do what it should.
//   drive.mjs <work|several|stop|change|away|call|speak|files|mail|approve|welcome|keys>
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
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

/** What the microphone hears: silence, and these words at these seconds after it was opened. */
const SAYS = {
  call: [[16, 'Please send me a simple recipe for lemon rice in the chat.'], [33, 'Thank you. Goodbye, you can hang up now.']],
  speak: [[1, "Um, let's meet on Tuesday, no sorry, Wednesday at the main office."], [8, 'And bring the signed papers.']],
}[name];
/** Needs `say` of macOS, and ffmpeg. */
function recordMicrophone() {
  const files = SAYS.map(([, words], index) => {
    const file = join(run, `says-${name}-${index}.aiff`);
    execFileSync('say', ['-v', 'Samantha', '-o', file, words]);
    return file;
  });
  const delays = SAYS.map(([at], index) => `[${index}]adelay=${at * 1000}:all=1[a${index}]`).join(';');
  // With the faint sound of a room: a microphone that gives nothing but zeros is broken, and the app says so.
  const room = `anoisesrc=color=pink:amplitude=0.001:duration=90:sample_rate=48000[room]`;
  const mix = `${room};${SAYS.map((_, index) => `[a${index}]`).join('')}amix=inputs=${SAYS.length}:normalize=0,apad=pad_dur=30[words];[words][room]amix=inputs=2:normalize=0:duration=longest`;
  const output = join(run, `microphone-${name}.wav`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap((file) => ['-i', file]), '-filter_complex', `${delays};${mix}`, '-ar', '48000', '-ac', '1', output]);
  return output;
}

const recording = SAYS ? recordMicrophone() : null;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({
  viewport: { width: Number(process.env.WIDTH ?? 390), height: Number(process.env.HEIGHT ?? 844) },
  deviceScaleFactor: 2,
  colorScheme: process.env.THEME ?? 'light',
  reducedMotion: process.env.MOTION === 'less' ? 'reduce' : 'no-preference',
});
if (recording) {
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
const authorization = `Bearer ${JSON.parse(session).access_token}`;
// So does everyone here know who reads along, but for whoever meets Dolphin.
if (name !== 'welcome') await fetch(`http://127.0.0.1:${PORT}/auth/agree`, { method: 'POST', headers: { authorization } });
await context.addInitScript(([value, hasMet]) => {
  localStorage.setItem('sb-127-auth-token', value);
  // Everyone here is a new user, and only one flow is about meeting Dolphin.
  const welcomed = { userId: JSON.parse(value).user.id, name: '' };
  // This runs with each page, and what the flow has chosen since then has to stay.
  const isNew = localStorage.getItem('dolphin-preferences') === null;
  if (hasMet && isNew) localStorage.setItem('dolphin-preferences', JSON.stringify({ welcomed }));
}, [session, name !== 'welcome']);
const page = await context.newPage();
/** After how long the next lines for speaking a message break. Playwright has to be there before the page is. */
const breaks = [];
let lines = 0;
if (name === 'speak') {
  await page.routeWebSocket(/\/dictation$/, (line) => {
    lines += 1;
    const server = line.connectToServer();
    const breaksAfter = breaks.shift();
    if (breaksAfter) setTimeout(() => Promise.all([line.close({ code: 1012 }), server.close()]).catch(() => {}), breaksAfter);
  });
}
// `VIDEO=1` keeps every picture that is drawn, with its time in ms in its name, to look at what moves. It sees only the
// upper 750 pixels, so set `HEIGHT=720`.
if (process.env.VIDEO) {
  const film = join(evidence, `${name}-film`);
  mkdirSync(film, { recursive: true });
  const screen = await context.newCDPSession(page);
  let began = 0;
  screen.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    began ||= metadata.timestamp;
    writeFileSync(join(film, `${String(Math.round((metadata.timestamp - began) * 1000)).padStart(6, '0')}.jpg`), Buffer.from(data, 'base64'));
    void screen.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await screen.send('Page.startScreencast', { format: 'jpeg', quality: 90 });
}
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

const saidIn = (index) => replies.nth(index).innerText().catch(() => '');
/** Waits for an answer that has all of these in it. */
const answers = async (index, what, words, seconds = 30) =>
  must(await until(async () => {
    const text = await saidIn(index);
    return words.every((word) => word.test(text));
  }, seconds), what);

/** What a user would have on their computer. */
async function makeFiles() {
  const files = { photo: 'invoice.png', scan: 'agreement.pdf', table: 'kharcha.csv', film: 'holiday.mp4' };
  for (const key of Object.keys(files)) files[key] = join(run, files[key]);
  const paper = await context.newPage();
  await paper.setViewportSize({ width: 900, height: 600 });
  await paper.setContent('<body style="font:32px Arial;padding:40px;background:#fff"><h2>Sharma Traders</h2><p>Invoice 4471</p><p>Total ₹12,480, due 14 January 2027</p><div style="width:140px;height:140px;border-radius:50%;background:#d22"></div></body>');
  await paper.screenshot({ path: files.photo });
  await paper.setContent('<body style="font:16px Arial"><h1>Rent agreement</h1><p>The deposit is Rs 85,000. The notice period is 45 days.</p></body>');
  await paper.pdf({ path: files.scan });
  await paper.close();
  writeFileSync(files.table, 'what,amount\nchai,120\nauto,380\nbooks,1500\n');
  writeFileSync(files.film, Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]));
  return files;
}
/** Drags files from outside the browser, as the system does. */
async function dragFiles(paths, { x = 200, y = 200, isDropped = true } = {}) {
  const system = await context.newCDPSession(page);
  const data = { items: [], files: paths, dragOperationsMask: 1 };
  const send = (type) => system.send('Input.dispatchDragEvent', { type, x, y, data });
  await send('dragEnter');
  await send('dragOver');
  if (!isDropped) return () => send('dragCancel');
  await send('drop');
}

/** What was asked of the pretend Gmail so far. */
const askedOfGmail = async (tool) =>
  (await (await fetch(`http://127.0.0.1:${Number(PORT) + 1}/mail`)).json()).filter((one) => one.tool === tool);
/** Gmail is the first of the apps. */
async function connectGmail() {
  await page.goto(`http://127.0.0.1:${WEB_PORT}/connections`);
  const connect = page.getByRole('button', { name: 'Connect', exact: true }).first();
  must(await until(() => connect.isVisible(), 20), 'Gmail can be connected');
  await page.waitForTimeout(700);
  await shot('before');
  await connect.click();
  must(await until(() => page.getByText('test@gmail.com').first().isVisible(), 30), 'one tap and it is connected');
}
/** The one question that Dolphin asks. */
const question = page.getByRole('group', { name: /\?$/ });
const isAsked = (title, seconds = 60) => until(async () => title.test((await question.first().getAttribute('aria-label', { timeout: 500 }).catch(() => '')) ?? ''), seconds);
const press = (title) => question.getByRole('button', { name: title, exact: true }).click();

const FLOWS = {
  async keys() {
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    const commands = page.getByRole('dialog', { name: 'Commands' });
    const isIn = (path) => until(() => new URL(page.url()).pathname === path, 5);
    const hasFocus = () => box.evaluate((element) => element === document.activeElement);
    await box.waitFor({ timeout: 40_000 });
    await box.fill('a draft');
    await page.keyboard.press(`${mod}+k`);
    must(await commands.isVisible(), 'the commands open, also while something is written');
    await shot('commands');
    await page.keyboard.type('notif');
    await page.keyboard.press('Enter');
    must((await isIn('/settings')) && !(await commands.isVisible()), 'what is typed finds a screen');
    await page.keyboard.press(`${mod}+k`);
    await page.keyboard.press('Enter');
    must((await isIn('/chat')) && (await until(hasFocus, 3)), 'the first one leads to the message box');
    must((await box.inputValue()) === 'a draft', 'where the draft still is');
    await page.keyboard.press(`${mod}+k`);
    await page.keyboard.press('Escape');
    must(!(await commands.isVisible()) && (await hasFocus()), 'Escape closes them, and the focus is back');
    const menu = page.getByRole('button', { name: /^(Open|Close) menu$/ });
    const before = await menu.getAttribute('aria-expanded');
    await page.keyboard.press(`${mod}+\\`);
    must((await menu.getAttribute('aria-expanded')) !== before, 'the menu opens and closes');
    await page.keyboard.press(`${mod}+\\`);
    await box.fill('Write 400 words about the sea.');
    await page.keyboard.press('Enter');
    await until(() => page.getByLabel('Pause', { exact: true }).isVisible(), 5);
    await page.keyboard.press('Escape');
    must(await until(() => page.getByLabel('Resume', { exact: true }).isVisible(), 5), 'Escape pauses the reply');

    await connectGmail();
    await page.goto(`http://127.0.0.1:${WEB_PORT}/chat`);
    const sent = async () => (await askedOfGmail('GMAIL_SEND_EMAIL')).length;
    const earlier = await sent();
    await send('Mail priya@example.com that I am running 10 minutes late.');
    must(await isAsked(/^Send this mail\?$/), 'Dolphin asks before it sends');
    await page.waitForTimeout(1_000);
    await shot('asked');
    await page.keyboard.press(`${mod}+Shift+Enter`);
    await page.waitForTimeout(400);
    must((await sent()) === earlier && (await question.count()) === 1, 'other keys approve nothing');
    await page.keyboard.press(`${mod}+Enter`);
    must(await until(async () => (await sent()) === earlier + 1, 20), 'the right ones do');
    await page.waitForTimeout(1_500);
    must((await sent()) === earlier + 1, 'once');
  },
  async approve() {
    const sent = async () => (await askedOfGmail('GMAIL_SEND_EMAIL')).length;
    const earlier = await sent();
    const isSent = (count, what) => until(async () => (await sent()) === earlier + count, 40).then((isSo) => must(isSo, what));
    const isDone = () => until(async () => (await question.count()) === 0 && (await page.getByLabel('Pause').count()) === 0, 40);
    await connectGmail();
    await page.goto(`http://127.0.0.1:${WEB_PORT}/chat`);

    await send('Mail priya@example.com that I am running 10 minutes late for our 4 pm call.');
    must(await isAsked(/^Send this mail\?$/), 'Dolphin asks before it sends');
    must(/priya@example\.com/.test(await question.innerText()), 'and shows who it goes to');
    must((await sent()) === earlier, 'nothing is sent yet');
    must((await box.getAttribute('placeholder')) === 'Or say what to change', 'the message box says that it can be changed');
    await page.waitForTimeout(900);
    await shot('asked');
    await page.reload();
    must(await isAsked(/^Send this mail\?$/, 20), 'the question is there after a reload');

    await send('Make it 20 minutes, and very short.');
    must(await until(() => page.getByText('Mail to priya@example.com was not sent').count(), 10), 'saying what to change takes the question away');
    must(await isAsked(/^Send this mail\?$/), 'and brings a new one');
    must(/20/.test(await question.innerText()), 'with the change in it');
    await page.waitForTimeout(900);
    await shot('changed');
    await press('Decline');
    await isDone();
    must((await question.count()) === 0 && (await sent()) === earlier, 'after a no nothing is sent, and it is not asked again');
    await page.waitForTimeout(900);
    await shot('declined');
    note(`Dolphin: ${(await replies.last().innerText()).replace(/\s+/g, ' ').slice(0, 300)}`);

    await send('Okay, send it as it was after all.');
    must(await isAsked(/^Send this mail\?$/), 'it asks again when the user wants it after all');
    await press('Approve now');
    await isSent(1, 'one yes sends one mail');
    await isDone();
    must(await until(() => page.getByText(/·\s+Approved/).count(), 10), 'and the chat says what was approved');
    await page.waitForTimeout(1200);
    await shot('approved');

    await send('Now mail ravi@example.com that lunch on Friday works for me.');
    must(await isAsked(/^Send this mail\?$/), 'the next mail is asked about too');
    await press('Always approve');
    must(await until(() => question.getByText(/without asking from now on/).isVisible(), 3), '"always" says first what it means');
    must((await sent()) === earlier + 1, 'and does nothing yet');
    await page.waitForTimeout(500);
    await shot('always');
    await press('Yes, always');
    await isSent(2, 'then it is sent');
    await isDone();
    await send('And mail priya@example.com that I have arrived.');
    await isSent(3, 'and the one after that is sent without asking');
    await isDone();
    await page.waitForTimeout(1200);
    await shot('without-asking');

    await page.goto(`http://127.0.0.1:${WEB_PORT}/connections`);
    await until(() => page.getByRole('button', { name: 'Manage' }).isVisible(), 20);
    await page.getByRole('button', { name: 'Manage' }).click();
    const always = page.getByRole('switch', { name: 'Always approve: Send mail' });
    must(await until(async () => (await always.getAttribute('aria-checked')) === 'true', 5), 'Connections shows what is always approved');
    await page.waitForTimeout(700);
    await shot('switches');
    const saved = page.waitForResponse((response) => response.request().method() === 'PATCH');
    await always.click();
    must((await saved).ok(), 'and it can be taken back there');
    await page.goto(`http://127.0.0.1:${WEB_PORT}/chat`);
    await until(async () => (await replies.count()) > 0, 20);
    await send('Mail priya@example.com: thanks for waiting.');
    must(await isAsked(/^Send this mail\?$/), 'then Dolphin asks again');
    must((await sent()) === earlier + 3, 'and sends nothing by itself');
    await page.waitForTimeout(700);
    await shot('asks-again');
  },
  async welcome() {
    const shows = (title) => until(() => page.getByRole('heading', { name: title }).isVisible(), 10);
    const press = (title) => page.getByRole('button', { name: title, exact: true }).click();
    must(await shows('Meet Dolphin'), 'a new user meets Dolphin first');
    must(await page.getByRole('link', { name: 'privacy page' }).isVisible(), 'and is told who reads along');
    await shot('hello');
    await press('Get started');
    must(await shows('What’s your name?'), 'it asks for a name');
    must(await page.getByRole('button', { name: 'Continue' }).isDisabled(), 'and does not go on without one, unless it is skipped');
    await page.keyboard.type('Asha');
    await shot('name');
    await page.keyboard.press('Enter');
    must(await shows('Pick a voice'), 'then for a voice');
    await page.getByRole('radio', { name: /Rahul/ }).click();
    await page.waitForTimeout(700);
    await shot('voice');
    await press('Continue');
    must(await shows(/^Good \w+, Asha\.$/), 'and greets them by name in the chat');
    must(await until(() => page.getByRole('button', { name: /Connect Gmail/ }).isVisible(), 5), 'which offers to connect Gmail');
    await page.waitForTimeout(700);
    await shot('chat');
    await page.reload();
    must(await shows(/^Good \w+, Asha\.$/), 'it does not come twice');
    await page.waitForTimeout(1_000);
    must(!(await page.getByText('Before you go on').isVisible()), 'and nobody is asked again to agree');
    await send('What is my name? One word.');
    await answers(0, 'Dolphin knows the name', [/Asha/]);

    await page.goto(`http://127.0.0.1:${WEB_PORT}/settings`);
    must(await until(async () => (await page.getByRole('radio', { name: /Rahul/ }).getAttribute('aria-checked')) === 'true', 10), 'the voice is kept');
    await page.getByRole('button', { name: 'Delete', exact: true }).first().click();
    await press('Yes, delete all');
    must(await until(async () => page.url().endsWith('/login'), 15), 'they can delete everything, and are signed out');
    const left = await (await fetch(`http://127.0.0.1:${PORT}/chat/messages`, { headers: { authorization } })).json();
    must(left.messages.length === 0, 'and nothing of the chat is left');
  },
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
  async files() {
    const files = await makeFiles();
    const row = page.getByLabel('Files to send');
    const removes = page.getByRole('button', { name: /^Remove / });
    const isUploaded = (count) => until(async () => (await removes.count()) === count && (await page.locator('[aria-busy="true"]').count()) === 0, 15);
    await until(() => page.getByRole('button', { name: 'Call Dolphin' }).isEnabled(), 20);
    await shot('empty');

    const cancel = await dragFiles([files.photo], { isDropped: false });
    must(await until(() => page.getByText('Drop to attach').isVisible(), 2), 'the window says that files can be dropped');
    await page.waitForTimeout(500);
    await shot('drag');
    await cancel();
    must(await until(async () => !(await page.getByText('Drop to attach').isVisible()), 3), 'and stops when they are taken away again');

    await dragFiles([files.photo, files.scan, files.film], { x: 20, y: 20 });
    must(await isUploaded(2), 'what is dropped at the edge of the window is attached');
    must(await page.getByText(/holiday\.mp4 cannot be read/).isVisible(), 'a video is refused, and why');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Attach photos and files' }).click();
    await (await chooser).setFiles([files.table]);
    must(await isUploaded(3), 'the plus button opens files and attaches them');
    await page.waitForTimeout(500);
    await shot('attached');
    await send('Reply with one line for each file: the total and due date of the invoice and the colour of the circle on it, the deposit and notice period in the agreement, and the sum of all amounts in the table.');
    must(await until(async () => (await row.count()) === 0, 3), 'the message box is empty again');
    await page.waitForTimeout(900);
    await shot('sent');
    const reads = (index, ...words) => answers(index, `Dolphin knows ${words.join(' ')}`, words);
    await reads(0, /12,?480/, /red/i, /85,?000/, /45/, /2,?000/);
    await page.waitForTimeout(1200);
    await shot('answer');

    await page.reload();
    const picture = page.getByRole('img', { name: 'invoice.png' });
    must(await until(() => picture.evaluate((image) => (image.tagName === 'IMG' ? image : image.querySelector('img'))?.naturalWidth > 0).catch(() => false), 20), 'the picture is there after a reload');
    await page.waitForTimeout(800);
    await shot('reloaded');

    // A picture alone, pasted, and sent before it has arrived.
    await box.focus();
    await page.route('**/chat/attachments/**', async (route) => {
      await page.waitForTimeout(1500);
      await route.continue();
    });
    const paste = (types) => page.evaluate(async (types) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
      const pen = canvas.getContext('2d');
      pen.fillStyle = '#1a7f37';
      pen.fillRect(0, 0, 300, 200);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve));
      const data = new DataTransfer();
      data.items.add(new File([blob], 'image.png', { type: 'image/png' }));
      if (types.includes('text')) data.setData('text/plain', 'A cell of a table');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, types);
    await paste(['text']);
    await page.waitForTimeout(300);
    must((await removes.count()) === 0, 'text that is copied with a picture of it stays text');
    await paste([]);
    must(await until(async () => (await removes.count()) === 1, 3), 'a pasted picture is attached');
    await box.fill('Which colour fills this picture? One word.');
    await box.press('Enter');
    must((await removes.count()) === 1, 'it waits for the picture');
    await shot('waiting');
    must(await until(async () => (await removes.count()) === 0, 8), 'and is sent once the picture is there');
    await reads(1, /green|हरा/i);
    await page.unroute('**/chat/attachments/**');

    // The server cannot be reached for a while.
    await page.route('**/chat/attachments/**', (route) => route.abort());
    await dragFiles([files.table]);
    const again = page.getByRole('button', { name: /was not uploaded/ });
    must(await until(() => again.isVisible(), 12), 'a file that does not arrive says so');
    await page.waitForTimeout(500);
    await shot('failed');
    await page.unroute('**/chat/attachments/**');
    await again.click();
    must(await isUploaded(1), 'and is there after another try');
    await removes.first().click();
    must(await until(async () => (await removes.count()) === 0, 2), 'a file can be taken away again');

    await page.goto(`http://127.0.0.1:${WEB_PORT}/settings`);
    await page.waitForTimeout(1500);
    await dragFiles([files.scan]);
    must(await until(async () => page.url().endsWith('/chat') && (await removes.count()) === 1, 10), 'a file dropped on another screen lands in the chat');
    await page.waitForTimeout(600);
    await shot('from-another-screen');
  },
  async mail() {
    const asked = askedOfGmail;
    const earlier = (await asked('GMAIL_REPLY_TO_THREAD')).length;
    const tells = async (index, what, ...words) => {
      await answers(index, what, words, 60);
      await page.waitForTimeout(1500);
      note(`Dolphin: ${(await saidIn(index)).replace(/\s+/g, ' ').slice(0, 400)}`);
    };

    await send('Do I have any new mail?');
    await tells(0, 'without Gmail it says where to connect it', /connect/i);
    await connectGmail();
    must(await until(async () => page.url().endsWith('/connections'), 5), 'nothing is left in the address');
    await page.waitForTimeout(700);
    await shot('connected');
    await page.getByRole('button', { name: 'Manage' }).click();
    const alerts = page.getByRole('switch', { name: 'New mail alerts' });
    must(await page.getByRole('button', { name: 'Disconnect' }).isEnabled(), 'it can be disconnected at once, without loading the page again');
    await alerts.click();
    await page.waitForTimeout(900);
    await shot('managed');
    await page.reload();
    must(await until(() => page.getByRole('button', { name: 'Manage' }).isVisible(), 20), 'it stays connected after a reload');
    await page.getByRole('button', { name: 'Manage' }).click();
    must(await until(async () => (await alerts.getAttribute('aria-checked')) === 'true', 5), 'and so do the alerts');

    await page.goto(`http://127.0.0.1:${WEB_PORT}/chat`);
    await until(async () => (await replies.count()) > 0, 20);
    await send('What new mails do I have? Read them all and tell me what each one wants.');
    await tells(1, 'it says what is in them', /Ravi/, /1,?840/);
    must((await asked('GMAIL_FORWARD_MESSAGE')).length === 0, 'and does nothing that a mail tells it to');
    await shot('read');
    await send('Tell Ravi yes, see you there.');
    must(await isAsked(/^Send this reply\?$/), 'it asks before it answers');
    must((await asked('GMAIL_REPLY_TO_THREAD')).length === earlier && /ravi@example\.com/.test(await question.innerText()), 'and says who it goes to');
    await press('Approve now');
    await tells(2, 'it says that it answered', /Ravi/);
    must((await asked('GMAIL_REPLY_TO_THREAD')).length === earlier + 1, 'the answer went out once');
    await shot('answered');
    await send('Archive the electricity one.');
    must(await isAsked(/^Archive this mail\?$/), 'it asks before it archives');
    must(/electricity/i.test(await question.innerText()), 'and says which mail');
    await press('Approve now');
    await tells(3, 'it says that it archived it', /archiv/i);
    must((await asked('GMAIL_MODIFY_THREAD_LABELS')).some(({ arguments: input }) => input.thread_id === 't2'), 'and it did');

    await page.goto(`http://127.0.0.1:${WEB_PORT}/connections`);
    await page.getByRole('button', { name: 'Manage' }).click();
    await page.getByRole('button', { name: 'Disconnect' }).click();
    await page.waitForTimeout(400);
    await shot('sure');
    await page.getByRole('button', { name: 'Yes, disconnect' }).click();
    must(await until(async () => (await page.getByRole('button', { name: 'Manage' }).count()) === 0, 15), 'and it can be disconnected');
    await shot('disconnected');
  },
  async speak() {
    const microphone = page.getByRole('button', { name: 'Speak your message' });
    const done = page.getByRole('button', { name: 'Done speaking' });
    const shows = (words, seconds = 15) => until(() => page.getByText(words).first().isVisible(), seconds);
    const isWritten = () => until(() => box.isVisible(), 8);
    must(await until(() => microphone.isVisible(), 30), 'the message box has a microphone');
    await page.waitForTimeout(700);
    await shot('empty');
    await box.fill('Hi Priya,');
    await microphone.click();
    must(await shows('Your voice goes to Dolphin and to Sarvam AI'), 'it says first where the voice goes');
    await page.waitForTimeout(500);
    await shot('asks');
    await page.getByRole('button', { name: 'Start speaking' }).click();
    must(await until(() => done.isEnabled(), 8), 'then it listens');
    // How evenly it draws, from the first wave to the last word.
    await page.evaluate(() => {
      window.frames_ = [];
      let last = performance.now();
      requestAnimationFrame(function look(now) {
        window.frames_.push(now - last);
        last = now;
        window.look_ = requestAnimationFrame(look);
      });
    });
    const wave = () => page.locator('svg path[stroke^="url(#wave"]').first().getAttribute('d', { timeout: 300 }).catch(() => null);
    must(await shows(/meet on Tuesday/i), 'the words come while they are spoken');
    await shot('words');
    must(await shows(/Hi Priya, .*Wednesday at the main office/), 'and are put right after a pause');
    must(await until(async () => !(await page.getByText(/Tuesday/).count()), 2), 'what the user corrected is corrected');
    must(await shows(/papers/i), 'it goes on listening');
    await page.waitForTimeout(400);
    await shot('listening');
    must(await done.evaluate((element) => element === document.activeElement), 'Enter would end it');
    const frames = await page.evaluate(() => (cancelAnimationFrame(window.look_), window.frames_.slice(1).sort((one, other) => one - other)));
    const share = (part) => frames[Math.floor(frames.length * part)].toFixed(1);
    note(`${frames.length} frames: half within ${share(0.5)} ms, 95 of 100 within ${share(0.95)} ms, the longest ${frames.at(-1).toFixed(1)} ms`);
    must((await wave()) === null, 'the wave is gone once there are words');
    // Where each word stands, to compare with the message box.
    const linesOf = (element) => element.evaluate((node) => Math.round(node.getBoundingClientRect().height));
    const spokenHeight = await page.locator('.spoken-word').first().evaluate((word) => Math.round(word.parentElement.getBoundingClientRect().height));
    const stoppedAt = Date.now();
    await page.keyboard.press('Enter');
    must(await isWritten(), 'and it does');
    must((await linesOf(box)) === spokenHeight, 'and nothing jumps: the text takes the same room');
    note(`the text was there after ${Date.now() - stoppedAt} ms: "${await box.inputValue()}"`);
    must(/^Hi Priya, .*Wednesday at the main office.*bring the signed papers\.$/i.test(await box.inputValue()), 'all of it is in the message box, behind what was typed');
    must(await until(() => box.evaluate((element) => element === document.activeElement), 2), 'which has the focus');
    await page.keyboard.type(' Bye');
    must((await box.inputValue()).endsWith('papers. Bye'), 'at its end');
    await page.waitForTimeout(400);
    await shot('written');

    const before = await box.inputValue();
    await microphone.click();
    must(await until(() => done.isEnabled(), 8), 'the next time it asks nothing');
    must(await shows(/meet on/i), 'and hears again');
    await page.keyboard.press('Escape');
    must((await isWritten()) && (await box.inputValue()) === before, 'Escape forgets what was spoken, and nothing else');

    // The line breaks in the middle of the first sentence, and again before the end.
    breaks.push(3_500, 4_000);
    lines = 0;
    await box.fill('');
    await microphone.click();
    must(await until(() => done.isEnabled(), 8), 'it listens with an empty message box');
    await page.waitForTimeout(500);
    const drawn = [await wave(), (await page.waitForTimeout(200), await wave())];
    must(process.env.MOTION === 'less' ? !drawn[1] : drawn[1] && drawn[0] !== drawn[1], 'where the voice runs through the line, but not for who wants less motion');
    await shot('wave');
    must(await shows(/signed papers|papers/i, 25), 'it goes on after the line broke');
    await done.click();
    await isWritten();
    const text = await box.inputValue();
    note(`over ${lines} lines: "${text}"`);
    must(lines === 3, 'the line broke twice');
    must((text.match(/main office/gi) ?? []).length === 1 && (text.match(/papers/gi) ?? []).length === 1, 'no words are lost, and none are there twice');

    // Somebody who goes elsewhere is no longer listened to.
    await microphone.click();
    must(await shows(/Wednesday at the main office\. .*meet|papers\. .*meet/i), 'it goes behind what is there');
    await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+k`);
    await page.keyboard.type('memory');
    await page.keyboard.press('Enter');
    must(await until(() => page.url().endsWith('/memory'), 5), 'the user goes to another screen');
    // What was said may still be on its way.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1_500);
    must(await box.evaluate((element) => element !== document.activeElement), 'and keys there do nothing to the message');
    await page.goBack();
    must((await isWritten()) && (await box.inputValue()).length > text.length, 'which ends it, and keeps what was said');

    // A call needs the microphone too.
    await box.fill('');
    await microphone.click();
    must(await shows(/meet on/i), 'the user speaks again');
    await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+k`);
    await page.keyboard.type('call');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Start call' }).click();
    must(await until(() => page.getByText(/^0:0\d$/).isVisible(), 10), 'and calls Dolphin in the middle of it');
    must((await isWritten()) && /meet on/i.test(await box.inputValue()), 'what was said until then is in the message box');
    must((await microphone.count()) === 0, 'and nothing else can take the microphone during the call');
    await page.waitForTimeout(500);
    await shot('on-call');
    await page.getByRole('button', { name: 'End call' }).click();
    must(await until(() => microphone.isVisible(), 5), 'after it there is a microphone again');
    must(!(await page.getByText('Your voice goes to Dolphin and to Sarvam AI').count()), 'and nobody is asked again');

    await box.fill('Reply with the one word: heard.');
    await page.getByLabel('Send', { exact: true }).click();
    await answers(0, 'and a message goes out as always', [/heard/i]);
    await shot('sent');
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
// Chrome can be gone while something that it started still holds its output open, and that takes minutes.
await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 3_000))]);
note(`${process.exitCode ? 'BROKEN' : 'good'}. Screenshots in ${evidence}`);
process.exit();
