// A pretend Chrome with a pretend terminal, only for the tests. It speaks Chrome's protocol over stdin and stdout.
// Faults come from FAKE (JSON), or from words inside the typed command:
//   sleep2000 lines600 fail mute20500 die     what the computer or Chrome does
//   late80 mixed over column always           what the page shows, not what is on the computer. A clear screen ends it, except for "always" and
//   lost bad2 short                           "short". A new copy of the screen ends it too, but the first two copies after "bad2" are also wrong
//   text2 part2 enter2 swap2                  the text, its end or Enter gets lost, or Enter comes first: two times
//   unanswered                                Chrome types the text, but never says so
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

// FAKE has the times of the browser (create, frame, echo, who, queue, redraw), closeMute, gone, click, file, unread (like a shell of the employee),
// and still: the computer never sends the screen again.
const F = JSON.parse(process.env.FAKE), COLUMNS = 120, ROWS = 490;
const note = (event, more) => appendFileSync(process.env.FAKE_LOG, JSON.stringify({ event, ...more }) + '\n');
const send = o => process.stdout.write(JSON.stringify(o) + '\n');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const number = (text, word) => Number(text.match(new RegExp(`\\b${word}(\\d+)`))?.[1] ?? 0);
const hash = s => createHash('sha1').update(s).digest('hex').slice(0, 8).toUpperCase();
const sessions = new Map(), faults = new Map();
let seq = 0, mutedUntil = 0, sent = '', wanted;
const fault = word => {
  const id = word + sent.replace(/#\w*$/, ''), left = faults.get(id) ?? number(sent, word);
  faults.set(id, left - 1);
  return left > 0;
};

class Terminal {
  rows = ['C:\\WINDOWS\\system32>']; head = this.rows[0]; input = ''; keys = []; n = 0; running = false; draw = x => x; texts = {};
  get screen() { return this.draw(this.rows).join('\n'); }
  clear() { this.rows = []; this.bad = 0; this.copy(); }
  copy() { if (!this.always) this.draw = this.bad-- > 0 ? this.wrong(this.bad) : x => x; }
  wrong(i) { return x => x.map(r => r.startsWith('OUT') ? 'copy ' + i : r); }
  print(s) {
    for (const line of s.split('\n')) for (let i = 0; i === 0 || i < line.length; i += COLUMNS) this.rows.push(line.slice(i, i + COLUMNS));
    this.rows = this.rows.slice(-ROWS);
  }
  prompt(status, reason) {
    if (this.tag) {
      if (!/True|False/.test(status)) this.clear();
      if (reason) this.print(reason);
      const above = this.rows.slice(1 - ROWS).map(r => r.padEnd(COLUMNS)), id = `${++this.n} ${status} `;
      const unread = F.unread && above.length; // like the shell of the employee
      this.head = `[${this.tag} ${id} ${above.length}/${ROWS - 4}x${COLUMNS} ${unread ? '________' : hash(above.join('') + id)}]>`;
      this.texts[this.n] = (unread ? '' : above.slice(4 - ROWS).join('')) + this.head;
    } else this.head = 'PS C:\\WINDOWS\\system32>';
    this.print(this.head);
    this.running = false;
    this.next();
  }
  // Keys wait while a command runs, like in a real console.
  feed(key) {
    if (this.running && key !== '\r') note('typed while running', { key });
    this.keys.push(key);
    this.next();
  }
  next() {
    while (!this.running && this.keys.length) {
      const key = this.keys.shift();
      if (key === '\r') { this.enter(); continue; }
      this.rows.splice(-Math.ceil(`${this.head} ${this.input}`.trimEnd().length / COLUMNS)); // the prompt and what is typed after it can take more than one row
      this.input += key;
      this.print(`${this.head} ${this.input}`);
    }
  }
  async enter() {
    const line = this.input, tag = line.match(/\$l="\[(\w+) /)?.[1];
    this.input = '';
    this.running = true;
    if (tag) this.tag = tag;
    if (tag || !this.tag) return this.prompt('Start');
    const at = Math.max(line.lastIndexOf('#'), 0), c = line.slice(0, at);
    if (!c || hash(this.n + c) !== line.slice(at + 1)) return this.prompt('Lost');
    if (c.split('"').length % 2 === 0) return this.prompt('Syntax', 'No closing quote.');
    this.clear();
    this.prompt(await this.command(c.trim()));
  }
  async command(c) {
    const word = w => new RegExp(`\\b${w}\\b`).test(c);
    note('command', { c });
    if (c.startsWith('__r ')) this.print(this.texts[c.slice(4)]);
    else if (c.includes('whoami')) { await sleep(F.who ?? 20); this.print('PC1 nt authority\\system'); }
    else if (c.includes('WTSSendMessage')) { await sleep(F.queue ?? 0); this.print(F.click ?? 'click 32001'); }
    else if (!c.includes('Toolsmanager')) {
      if (number(c, 'mute')) mutedUntil = Date.now() + number(c, 'mute');
      if (word('die')) process.exit(1);
      await sleep(number(c, 'sleep') || 20);
      for (let i = 1; i <= number(c, 'lines'); i++) this.print('line ' + i);
      if (c.startsWith('Get-Content ')) this.print(F.file); // what somebody wrote into a file
      else this.print(`OUT<${c}>`);
      const change = f => { this.draw = x => x.map((r, i) => i === x.length - 1 && r.startsWith('[') ? f.prompt?.(r) ?? r : r.startsWith('OUT') ? f.out?.(r) ?? r : r); };
      if (number(c, 'late')) { change({ out: () => '' }); setTimeout(() => { this.draw = x => x; }, number(c, 'late')); } // the prompt comes before the output
      if (word('mixed')) change({ out: r => r.slice(0, 5) + 'mixed with something else' });
      if (word('lost')) this.draw = x => x.slice(0, -1); // the prompt never arrives
      if (number(c, 'bad')) { this.bad = number(c, 'bad'); this.draw = this.wrong('of the first time'); }
      if (word('over')) change({ prompt: r => r + ' . . . :' });
      if (word('column')) change({ prompt: () => ' '.repeat(36) + this.head }); // and what is typed after it cannot be seen
      if (word('short')) { this.always = true; this.draw = x => x.length > 1 ? x.slice(1) : x; } // the first row is never there
      if (word('always')) { this.always = true; change({ out: () => 'OUT of order' }); }
      if (word('fail')) return 'False';
    }
    return 'True';
  }
}

async function on({ id, method, params: p, sessionId }) {
  const ok = (result = {}) => send({ id, result, sessionId });
  const s = sessions.get(sessionId);
  if (sessionId && !s) return send({ id, sessionId, error: { message: 'Session with given id not found.' } });
  switch (method) {
    case 'Target.createTarget': {
      note('window asked');
      await sleep(F.create ?? 0);
      const targetId = `T${process.pid}_${++seq}`;
      note('window opened', { targetId, url: p.url });
      return ok({ targetId });
    }
    case 'Target.attachToTarget': {
      const session = `S${process.pid}_${++seq}`;
      sessions.set(session, { target: p.targetId, terminal: new Terminal() });
      return ok({ sessionId: session });
    }
    case 'Target.setAutoAttach': {
      ok();
      await sleep(F.frame ?? 20);
      const frame = `F${process.pid}_${++seq}`;
      sessions.set(frame, s);
      return send({ method: 'Target.attachedToTarget', sessionId, params: { sessionId: frame, targetInfo: { type: 'iframe' } } });
    }
    case 'Target.closeTarget':
      note('window closed', p);
      if (F.closeMute) return;
      if (F.gone) return send({ id, error: { message: 'No target with given id found' } });
      for (const [k, v] of sessions) if (v.target === p.targetId) sessions.delete(k);
      return ok({ success: true });
    case 'Runtime.evaluate':
      if (Date.now() < mutedUntil) return;
      if (p.expression.includes('location.pathname')) return ok({ result: { value: true } });
      if (p.expression === 'window.redrawn') return ok({ result: { value: s.redrawn } });
      if (p.expression.includes('window.redrawn = false')) { s.redrawn = false; return ok({ result: {} }); }
      if (p.expression.includes('getBoundingClientRect')) { wanted = p.expression.includes('PowerShell'); return ok({ result: { value: [1, 2] } }); }
      return ok({ result: { value: s.terminal.screen } });
    case 'Emulation.setDeviceMetricsOverride': {
      ok();
      const before = s.height;
      s.height = p.height;
      if (!before || before === p.height || F.still) return;
      await sleep(F.redraw ?? 30);
      s.terminal.copy();
      s.redrawn = true;
      return;
    }
    case 'Input.dispatchMouseEvent':
      if (p.type === 'mouseReleased' && wanted) s.terminal.prompt();
      return ok();
    case 'Input.insertText':
      if (!/\bunanswered\b/.test(p.text)) ok();
      await sleep(F.echo ?? 0);
      sent = p.text;
      if (fault('text')) return;
      if (fault('part')) return s.terminal.feed(p.text.slice(0, -14));
      if (fault('swap')) await sleep(200);
      return s.terminal.feed(p.text);
    case 'Input.dispatchKeyEvent':
      ok();
      if (p.type !== 'keyDown') return;
      await sleep(F.echo ? F.echo + 1 : 0);
      return fault('enter') || s.terminal.feed('\r');
    default: return ok();
  }
}

process.stdout.on('error', () => {}); // the server can be gone first
send({}); // connected
createInterface({ input: process.stdin }).on('line', line => on(JSON.parse(line))).on('close', () => { if (!F.create) process.exit(0); });
