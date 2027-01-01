// node test/faults.test.mjs : the real server with a pretend Chrome that breaks on purpose. Takes about 35 seconds.
// What must never happen: a command that runs twice or in part, output given to the wrong command, a shell that stays open and forgotten.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'live-shell-'));
const IDLE = ms => ({ 900000: ms }); // the 15 minutes without use
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async test => { for (let i = 0; i < 1000 && !test(); i++) await sleep(20); };
const started = [];

function start(fake = {}, { limits = {}, clock = 1, only = '', relay = `exec "${process.execPath}" "${join(import.meta.dirname, 'fake-browser.mjs')}"` } = {}) {
  const FAKE_LOG = join(dir, `${started.length}.fake`), LIVE_SHELL_LOG = join(dir, `${started.length}.log`);
  for (const f of [FAKE_LOG, LIVE_SHELL_LOG]) writeFileSync(f, '');
  const shorter = `const t = setTimeout, limits = ${JSON.stringify(limits)}; globalThis.setTimeout = (f, ms, ...a) => t(f, limits[ms] ?? ms, ...a); const now = Date.now, first = now(); Date.now = () => first + (now() - first) * ${clock}`;
  const p = spawn(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(shorter), join(import.meta.dirname, '../live-shell.mjs')],
    { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, LIVE_SHELL_COMPUTERS: only, LIVE_SHELL_LOG, CDP_RELAY: relay, FAKE: JSON.stringify(fake), FAKE_LOG } });
  const waiting = new Map(), exit = new Promise(r => p.on('exit', r));
  let rest = '', id = 0;
  p.stdin.on('error', () => {});
  p.stdout.on('data', d => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const m of lines.map(JSON.parse)) waiting.get(m.id)?.(m);
  });
  const lines = f => readFileSync(f, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  const s = {
    p, exit,
    line: text => p.stdin.write(text + '\n'),
    req: (method, params) => new Promise((ok, no) => {
      waiting.set(++id, ok);
      s.line(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
      exit.then(() => no(new Error('The server stopped.')));
      setTimeout(() => no(new Error('No answer in 60 seconds.')), 60_000);
    }),
    call: async (name, args) => { const { result: r } = await s.req('tools/call', { name, arguments: { computer_name: 'PC1', ...args } }); return (r.isError ? 'ERROR ' : '') + r.content[0].text; },
    open: (computer_name = 'pc1', more) => s.call('open_shell', { computer_name, computer_id: '1234567', ticket: 't', ...more }),
    read: (command, timeout_seconds = 5) => s.call('run_read', { command, timeout_seconds }),
    change: (command, timeout_seconds = 5, more) => s.call('run_change', { run_as: 'system', why: 'test of the server', command, timeout_seconds, ...more }),
    message: (text, more) => s.call('message_user', { text, ...more }),
    wait: timeout_seconds => s.call('wait_shell', { timeout_seconds }), close: () => s.call('close_shell'),
    browser: event => lines(FAKE_LOG).filter(e => e.event === event),
    commands: () => s.browser('command').map(e => e.c).slice(2), // without the two of open_shell
    log: () => lines(LIVE_SHELL_LOG),
  };
  started.push(s);
  return s;
}
const only = (answer, command) => assert.equal(answer, `worked: true, exit code of the last program: none\n\nOUT<${command}>`);

const tests = {
  async 'text drawn too late or in the wrong place'() {
    for (const still of [false, true]) {
      const s = start({ still });
      await s.open();
      for (const c of ['late80', 'late700', 'mixed', 'over', 'column', 'bad2', 'column ' + 'b'.repeat(150), 'mixed ' + 'c'.repeat(90)]) only(await s.read('Get-Item ' + c), 'Get-Item ' + c);
      assert.match(await s.read('Get-Item mixed fail'), /^worked: false.*\n\nOUT<Get-Item mixed fail>$/); // the result of the command, not of printing it again
      only(await s.read('Get-Item b'), 'Get-Item b');
      assert.equal(s.browser('typed while running').length, 0);
      const printed = s.commands().filter(c => c.startsWith('__r ')).length; // only when the computer does not send the screen again
      assert.ok(still ? printed >= 6 : printed === 0, `${printed} times`);
    }
  },
  async 'end of the text lost with the network'() {
    const s = start();
    await s.open();
    for (const c of ['Restart-X lost', 'Restart-X lost fail', 'Restart-X lost sleep7000']) assert.equal(await s.change(c, 30), `worked: ${!c.includes('fail')}, exit code of the last program: none\n\nOUT<${c}>`);
    assert.deepEqual(s.commands(), ['Restart-X lost', 'Restart-X lost fail', 'Restart-X lost sleep7000']);
    for (const c of ['Restart-X lost b', 'Restart-X enter1 b']) { // also with short waits
      assert.match(await s.change(c, 1), /^STILL RUNNING/);
      only(await s.wait(1), c);
    }
    const hidden = `Set-X ${'y'.repeat(88)} eyJabcdefghijklmnop.abcdefghijklmnop.abcdefghij lost`; // a token over two rows, while the command seems to run
    assert.match(await s.change(hidden, 1), /^STILL RUNNING[^]*y <hidden> lost>$/);
  },
  async 'end of the text lost after a long silence'() { // of 90 seconds, for a server with a clock that is 20 times faster
    const s = start({}, { clock: 20 });
    await s.open();
    only(await s.change('Install-X lost sleep4500', 200), 'Install-X lost sleep4500');
  },
  async 'a page that never shows the right text'() {
    const s = start();
    await s.open();
    assert.match(await s.read('Get-Item always'), /^worked: true.*\nNOT CHECKED: [^]*\n\nOUT of order$/);
    assert.equal(s.log().filter(l => l.wrong).length, 1);
    assert.match(await s.read('Get-Item c'), /^worked: true.*\nNOT CHECKED: [^]*\n\nOUT of order$/);
  },
  async 'shell of the employee: the computer cannot read its own screen'() {
    const s = start({ unread: true });
    await s.open();
    for (const c of ['a', 'late80', 'late600', 'b'.repeat(150), 'text1', 'part1', 'enter1', 'mixed', 'over', 'column', 'bad1', 'bad2', 'lost']) only(await s.read('Get-Item ' + c, 12), 'Get-Item ' + c);
    assert.match(await s.read('Get-Item mixed fail'), /^worked: false.*\n\nOUT<Get-Item mixed fail>$/);
    assert.match(await s.read('Get-Item bad9', 10), /^worked: true.*\nNOT CHECKED: [^]*\n\ncopy \d$/); // never twice the same
    assert.match(await s.read('Get-Item lines600', 10), /^worked: true.*\nOnly the end of the output.*\n\nline 1\d\d\n[^]*line 600\nOUT<Get-Item lines600/);
    assert.equal(s.browser('typed while running').length, 0);
    assert.equal(s.commands().filter(c => c.startsWith('__r ')).length, 0);
    assert.match(await s.read('Get-Item short lines3', 10), /^worked: .*\nNOT CHECKED: /); // the same twice, but the computer says that there are more rows
  },
  async 'shell of the employee on a computer that does not send its screen again'() {
    const s = start({ unread: true, still: true });
    await s.open();
    for (const c of ['a', 'over', 'column', 'over fail']) assert.match(await s.read('Get-Item ' + c, 10), new RegExp(`^worked: ${!c.includes('fail')}.*\\nNOT CHECKED: [^]*\\n\\nOUT<Get-Item ${c}>$`));
    assert.match(await s.change('Restart-X mixed'), /^worked: true.*\nNOT CHECKED: [^]*\n\nOUT<Rmixed/);
    assert.equal(s.browser('typed while running').length, 0);
  },
  async 'text or Enter lost on the way: runs one time or not at all'() {
    await Promise.all(['text1', 'text2', 'part1', 'part2', 'enter1', 'enter2', 'swap1', 'swap2', 'text1 mixed', 'part1 column', 'enter1 fail', 'text3', 'part3', 'enter4'].map(async fault => {
      const s = start(), command = 'Restart-X ' + fault, runs = !/3|4/.test(fault);
      await s.open();
      const answer = await s.change(command, 16);
      if (fault === 'enter4') assert.match(answer, /^STILL RUNNING.*So far:\n\n$/); // Enter comes three times at most, so that it does not answer a question of the command
      else runs ? assert.equal(answer, `worked: ${!fault.includes('fail')}, exit code of the last program: none\n\nOUT<${command}>`) : assert.match(answer, /^NOT RUN/);
      if (fault !== 'enter4') only(await s.read('Get-Item b'), 'Get-Item b');
      assert.deepEqual(s.commands().filter(c => !c.startsWith('__r ')), [...(runs ? [command] : []), ...(fault === 'enter4' ? [] : ['Get-Item b'])], fault);
    }));
  },
  async 'more than fits on the screen'() {
    const s = start();
    await s.open();
    for (const more of ['', ' mixed', ' column', ' over', ' lost']) {
      const text = await s.read('Get-Item lines600' + more, 10);
      assert.match(text, /^worked: true.*\nOnly the end of the output.*\n\nline 1\d\d\n[^]*line 600\nOUT<Get-Item lines600/, more);
      only(await s.read('Get-Item b'), 'Get-Item b');
    }
    assert.doesNotMatch(await s.read('Get-Item lines400'), /Only the end/);
  },
  async 'normal work'() {
    const s = start();
    assert.equal((await s.req('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
    assert.equal((await s.req('nope')).error.code, -32601);
    assert.match(await s.read('Get-Item early'), /ERROR No open shell/);
    assert.match(await s.open(), /^Open: PC1 nt authority\\system/);
    assert.match(s.browser('window opened')[0].url, /system-manager\/1234567\/sm-live/);
    assert.match(await s.open(), /already open/);
    only(await s.read('Get-Item a'), 'Get-Item a');
    for (let i = 95; i < 125; i++) only(await s.read('Get-Item ' + 'b'.repeat(i)), 'Get-Item ' + 'b'.repeat(i)); // around the width of the screen, 120
    only(await s.read('Get-Item ' + 'b'.repeat(500)), 'Get-Item ' + 'b'.repeat(500));
    only(await s.change('Set-X "a # b" # c'), 'Set-X "a # b" # c');
    for (let i = 80; i < 125; i++) assert.doesNotMatch(await s.change(`Set-X ${'y'.repeat(i)} eyJabcdefghijklmnop.abcdefghijklmnop.abcdefghij`), /efgh/); // a token over two rows
    assert.match(await s.read('Get-Item sleep2500', 1), /^STILL RUNNING/);
    assert.match(await s.read('Get-Item b'), /ERROR The last command is still running/);
    assert.match(await s.message('x'), /ERROR The last command is still running/);
    only(await s.wait(), 'Get-Item sleep2500');
    assert.equal(await s.wait(), 'Nothing is running.');
    assert.match(await s.change('echo "abc'), /^NOT RUN: PowerShell cannot read.*\n\nNo closing quote\.$/);
    assert.match(await s.change('Restart-X', 5, { computer_name: 'PC2' }), /ERROR No open shell/);
    assert.match(await s.change('Restart-X', 5, { computer_id: '1' }), /ERROR Wrong value or unknown field/);
    assert.match(await s.change('Restart-X', 5, { run_as: 'ana' }), /ERROR This shell runs as SYSTEM, not as ana/);
    assert.match(await s.read('Restart-X'), /ERROR Not on the list of read-only/);
    only(await s.change('Restart-X TOKEN=abcd1234 -Force'), 'Restart-X TOKEN=<hidden> -Force');
    assert.deepEqual(s.log().map(l => l.action).slice(-4), ['refused', 'refused', 'change', 'result']);
    const names = ['d', 'sleep300', 'e', 'f'].map(n => 'Get-Item ' + n), answers = await Promise.all([...names.map(n => s.read(n)), s.wait()]); // all at once
    names.forEach((n, i) => only(answers[i], n));
    assert.equal(answers[4], 'Nothing is running.');
    assert.deepEqual(s.commands().slice(-4), names);
    const late = [s.read('Get-Item sleep5000', 1), s.change('Restart-Z')]; // the second one waits, and then the first still runs
    assert.match(await late[0], /^STILL RUNNING/);
    assert.match(await late[1], /ERROR The last command is still running/);
    const cut = s.change('Restart-Z');
    assert.equal(await s.wait().then(() => s.close()), 'Closed.');
    assert.match(s.commands().at(-1), /Toolsmanager \| Stop-Process -Force$/); // nothing stays on the computer
    assert.match(await cut, /^ERROR The (shell was closed|last command)/);
    assert.ok(!s.commands().includes('Restart-Z'));
    assert.match(await s.read('Get-Item c'), /ERROR No open shell/);
    assert.equal(s.browser('window closed').length, 1);
    assert.equal(s.browser('typed while running').length, 0);
    assert.equal(s.log().at(-1).action, 'close');
    assert.doesNotMatch(JSON.stringify(s.log()), /abcd1234/);
    s.p.stdin.end();
    assert.equal(await s.exit, 0);
  },
  async 'window for the employee'() {
    const s = start({ click: 'click 6' });
    assert.match(await s.message('x'), /ERROR No open shell/);
    await s.open();
    assert.equal(await s.message("Já está\n“funcionando” – d'água?", { question: true }), 'The employee clicked Yes.');
    assert.match(s.commands()[0], /\$b=\('Já está','"funcionando" - d''água\?'\)-join"`r`n";.*0x50024,120,\[ref\]\$r,\$true\)/); // quotes cannot end the text
    assert.match(await s.message('👍'), /ERROR Only plain letters/);
    for (const bad of [{ text: '' }, { text: 'x'.repeat(601) }, { question: 'yes' }, { title: '' }]) assert.match(await s.message('x', bad), /ERROR Wrong value/);
    for (const [click, says] of [['click 7', /clicked No/], ['click 32000', /^No answer in time/], ['click 32001', /^The window stays on the screen/], ['error 7022', /^ERROR The window was NOT shown.*error 7022/], ['', /^ERROR The window was NOT shown/]]) {
      const s = start({ click });
      await s.open();
      assert.match(await s.message('x', { timeout_seconds: 30 }), says);
    }
    const late = start({ queue: 33_000, click: 'click 7' }); // another window is still open on that screen
    await late.open();
    assert.match(await late.message('x', { question: true, timeout_seconds: 1 }), /^NOT SHOWN YET/);
    assert.match(await late.read('Get-Item a'), /ERROR The last command is still running/);
    assert.equal(await late.wait(), 'The employee clicked No.');
    only(await late.read('Get-Item a'), 'Get-Item a');
    const file = start({ file: 'click 6', click: 'click 6' }); // these words in a file are not a click
    await file.open();
    assert.equal(await file.read('Get-Content C:\\a.log -Tail 1'), 'worked: true, exit code of the last program: none\n\nclick 6');
    assert.equal(await file.message('x', { question: true }), 'The employee clicked Yes.');
    assert.equal(await file.read('Get-Content C:\\a.log -Tail 1'), 'worked: true, exit code of the last program: none\n\nclick 6');
    const blind = start({ click: 'click 6' }); // the page never shows the first row
    await blind.open();
    await blind.read('Get-Item short lines3');
    assert.match(await blind.message('x', { question: true }), /^ERROR NOT CHECKED: the window was probably shown/);
    assert.equal(blind.commands().filter(c => c.includes('WTSSendMessage')).length, 1);
  },
  async 'wrong computer'() {
    const s = start();
    assert.match(await s.open('PC2'), /ERROR Wrong computer: 1234567 is PC1, not PC2/);
    assert.equal(s.browser('window closed').length, 1);
    for (const computer_id of ['12', '1234567/x', 1234567]) assert.match(await s.open('PC1', { computer_id }), /ERROR Wrong value/);
    const pilot = start({}, { only: 'PC2, PC3' });
    assert.match(await pilot.open(), /ERROR Only these computers may be opened: PC2, PC3/);
    assert.equal(s.browser('window opened').length + pilot.browser('window opened').length, 1);
  },
  async 'strange input lines'() {
    const s = start();
    await s.open();
    for (const line of ['null', '{', '[]', '"x"', '']) s.line(line);
    assert.match(await s.read('Get-Item a\u2028b'), /ERROR Send one line/);
    only(await s.read('Get-Item b'), 'Get-Item b');
  },
  async 'Chrome silent for 20 seconds during a command'() {
    const s = start();
    await s.open();
    assert.match(await s.change('Install-X mute20500 sleep25000', 60), /ERROR Chrome did not answer/);
    assert.match(await s.change('Restart-Y'), /ERROR The last command is still running/);
    await sleep(1000);
    only(await s.wait(), 'Install-X mute20500 sleep25000');
    only(await s.change('Restart-Y'), 'Restart-Y');
    assert.equal(s.browser('typed while running').length, 0);
  },
  async 'Chrome types the text but does not say so'() {
    const s = start({}, { limits: { 300000: 1500 } });
    await s.open();
    assert.match(await s.change('Restart-X unanswered'), /ERROR Chrome did not answer/);
    assert.match(await s.change('Restart-Y'), /ERROR The last command is still running/); // nothing may be typed on top of it
    only(await s.wait(), 'Restart-X unanswered');
    only(await s.change('Restart-Y'), 'Restart-Y');
    assert.deepEqual(s.commands(), ['Restart-X unanswered', 'Restart-Y']);
  },
  async 'computer very slow at the start'() {
    const s = start({ who: 31_000 });
    assert.match(await s.open(), /ERROR PowerShell did not answer/);
    assert.equal(s.browser('typed while running').length, 0);
    assert.equal(s.browser('window closed').length, 1);
  },
  async 'closed when nobody uses it'() {
    const s = start({}, { limits: IDLE(1000) });
    await s.open();
    await sleep(3000);
    assert.match(await s.read('Get-Item a'), /ERROR No open shell/);
    assert.equal(s.browser('window closed').length, 1);
  },
  async 'an approved change is not killed by accident'() {
    const s = start();
    await s.open();
    assert.match(await s.change('Install-X sleep4000', 1), /^STILL RUNNING/);
    assert.match(await s.close(), /^ERROR NOT closed: an approved change still runs/);
    only(await s.wait(), 'Install-X sleep4000');
    assert.match(await s.change('Install-X sleep60000', 1), /^STILL RUNNING/);
    assert.match(await s.close(), /^ERROR NOT closed/);
    assert.equal(await s.call('kill_shell'), 'Closed.');
    assert.equal(s.browser('window closed').length, 1);
    const { tools } = (await s.req('tools/list')).result; // a person decides about these, in every permission mode
    assert.deepEqual(tools.filter(t => t._meta?.['anthropic/requiresUserInteraction']).map(t => t.name), ['open_shell', 'run_change', 'kill_shell']);
  },
  async 'timer of an old shell does not close the new one'() {
    const s = start({}, { limits: IDLE(3000) });
    await s.open();
    const old = s.read('Get-Item sleep60000', 50);
    await sleep(500);
    assert.equal(await s.close(), 'Closed.');
    assert.match(await old, /ERROR The shell was closed/);
    assert.deepEqual(s.commands(), ['Get-Item sleep60000']); // nothing typed on top of a command that runs
    assert.match(await s.open(), /^Open/);
    for (let i = 0; i < 6; i++) { only(await s.read('Get-Item ' + i), 'Get-Item ' + i); await sleep(700); }
    assert.equal(s.browser('window closed').length, 1);
  },
  async 'Chrome lost during a command'() {
    const s = start({}, { limits: IDLE(3000) });
    await s.open();
    assert.match(await s.read('Get-Item die'), /ERROR The (connection to Chrome was lost|shell was closed, or Chrome was lost)/);
    assert.equal(s.browser('window opened').length, 1); // nothing reconnects by itself, because Chrome asks a person every time
    assert.match(await s.open(), /^Open/);
    assert.deepEqual(s.browser('window closed').map(e => e.targetId), [s.browser('window opened')[0].targetId]); // the forgotten one
    for (let i = 0; i < 6; i++) { only(await s.read('Get-Item ' + i), 'Get-Item ' + i); await sleep(700); }
    assert.ok(s.log().some(l => l.action === 'lost'));
  },
  async 'Chrome lost, and the technician does not click Allow the next time'() {
    const once = join(dir, 'second'), fake = `"${process.execPath}" "${join(import.meta.dirname, 'fake-browser.mjs')}"`;
    const s = start({}, { relay: `n=$(cat "${once}" 2>/dev/null); echo "x$n" > "${once}"; [ "$n" = x ] && exit 1; exec ${fake}` });
    await s.open();
    await s.read('Get-Item die');
    assert.match(await s.open(), /^ERROR No connection to Chrome/);
    assert.match(await s.open(), /^Open/);
    assert.deepEqual(s.browser('window closed').map(e => e.targetId), [s.browser('window opened')[0].targetId]); // still known
  },
  async 'closed while it opens'() {
    const s = start({ create: 1000 });
    const open = s.open();
    await until(() => s.browser('window asked').length);
    assert.equal(await s.close(), 'Closed.');
    assert.match(await open, /ERROR/);
    assert.equal(s.browser('window closed').length, 1);
  },
  async 'closed while Chrome still asks: no window opens'() {
    const s = start({}, { relay: `sleep 1; exec "${process.execPath}" "${join(import.meta.dirname, 'fake-browser.mjs')}"` });
    const open = s.open();
    assert.equal(await s.close(), 'Closed.');
    assert.match(await open, /ERROR/);
    assert.equal(s.browser('window asked').length, 0);
  },
  async 'closed while it opens, then opened again'() {
    const s = start({ frame: 1500 });
    const first = s.open();
    await until(() => s.browser('window opened').length);
    await s.close();
    const second = s.open();
    assert.match(await first, /ERROR/);
    assert.match(await second, /^Open/);
    only(await s.read('Get-Item a'), 'Get-Item a');
    await s.close();
    assert.equal(s.browser('window closed').length, 2);
  },
  async 'window that opens after the server gave up'() {
    const s = start({ create: 2000 }, { limits: { 300000: 1000 } });
    assert.match(await s.open(), /ERROR Chrome did not answer/);
    await sleep(1500);
    assert.equal(s.browser('window closed').length, 1);
  },
  async 'server stopped while it opens'() {
    const s = start({ create: 1000 });
    s.open().catch(() => {});
    await until(() => s.browser('window asked').length);
    s.p.stdin.end();
    assert.equal(await s.exit, 0);
    assert.equal(s.browser('window closed').length, 1);
  },
  async 'server stopped'() {
    for (const signals of [['SIGTERM'], ['SIGINT'], ['SIGHUP'], ['', 'SIGTERM'], ['SIGTERM', 'SIGTERM']]) {
      const s = start();
      await s.open();
      for (const signal of signals) signal ? s.p.kill(signal) : s.p.stdin.end();
      assert.equal(await s.exit, 0, signals.join());
      assert.equal(s.browser('window closed').length, 1, signals.join());
      assert.equal(s.log().at(-1).action, 'close', signals.join());
    }
  },
  async 'Chrome does not close the window'() {
    const s = start({ closeMute: true }, { limits: { 10000: 500 } });
    for (let i = 0; i < 3; i++) {
      await s.open();
      assert.match(await s.close(), /ERROR NOT closed/);
      assert.equal(s.log().at(-1).closed, false);
    }
    const [{ targetId }] = s.browser('window opened');
    assert.equal(s.browser('window closed').filter(e => e.targetId === targetId).length, 3); // it tries again each time
  },
  async 'window already closed by hand'() {
    const s = start({ gone: true });
    await s.open();
    assert.equal(await s.close(), 'Closed.');
  },
  async 'slow screen'() {
    const s = start({ echo: 1500 });
    await s.open();
    only(await s.read('Get-Item old'), 'Get-Item old');
    const early = await s.read('Get-Item new', 1);
    assert.match(early, /^STILL RUNNING/);
    assert.doesNotMatch(early, /old/);
    only(await s.wait(), 'Get-Item new');
  },
  async 'relay that fails'() {
    for (const [relay, says] of [['exit 1', /No connection to Chrome/], ['nosuchprogram 2>&-', /No connection to Chrome/], ['exec 0<&-; sleep 0.3; exit 1', /No connection to Chrome/],
      ['echo {}; exec 0<&-; sleep 0.3; exit 1', /connection to Chrome was lost/], [`echo {}; exec 0<&-; sleep 0.3; echo '{"id":1,"result":{"targetId":"T"}}'; sleep 1`, /connection to Chrome was lost/]]) {
      const s = start({}, { relay });
      assert.match(await s.open(), says, relay);
      assert.deepEqual((await s.req('ping')).result, {}, relay);
    }
  },
};

const chosen = Object.entries(tests).filter(([name]) => name.includes(process.argv[2] ?? ''));
const results = await Promise.all(chosen.map(([name, test]) => test().then(() => true, e => { console.error(`FAILED: ${name}\n`, e); return false; })));
for (const s of started) s.p.stdin.end();
await Promise.all(started.map(s => s.exit));
rmSync(dir, { recursive: true });
console.log(`${results.filter(Boolean).length} of ${results.length} ok`);
process.exit(results.every(Boolean) ? 0 : 1);
