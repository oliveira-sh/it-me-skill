// node test/connect.test.mjs : the ways to reach Chrome, with a pretend Chrome behind a real local port. In WSL also the real relay.ps1.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { release, tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'live-shell-')), FAKE_LOG = join(dir, 'fake'), WSL = /microsoft/i.test(release());
const sleep = ms => new Promise(r => setTimeout(r, ms));
let allow = true, origin;

// A WebSocket server for text messages, in front of fake-browser.mjs.
const chrome = createServer().on('upgrade', async (q, s) => {
  origin = q.headers.origin;
  await sleep(300); // the time to click Allow
  if (!allow || q.url !== '/devtools/browser/x') return s.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '
    + createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
  const browser = spawn(process.execPath, [join(import.meta.dirname, 'fake-browser.mjs')], { env: { ...process.env, FAKE: '{}', FAKE_LOG }, stdio: ['pipe', 'pipe', 'inherit'] });
  let rest = '', data = Buffer.alloc(0);
  browser.stdout.setEncoding('utf8').on('data', d => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const l of lines) {
      const b = Buffer.from(l), h = Buffer.alloc(b.length < 126 ? 2 : b.length < 65536 ? 4 : 10);
      h[0] = 0x81;
      if (h.length === 2) h[1] = b.length; else if (h.length === 4) { h[1] = 126; h.writeUInt16BE(b.length, 2); } else { h[1] = 127; h.writeBigUInt64BE(BigInt(b.length), 2); }
      s.write(Buffer.concat([h, b]));
    }
  });
  s.on('error', () => {}).on('close', () => browser.stdin.end()).on('data', d => {
    data = Buffer.concat([data, d]);
    for (;;) {
      if (data.length < 6) return;
      let n = data[1] & 127, at = 2;
      if (n === 126) { n = data.readUInt16BE(2); at = 4; } else if (n === 127) { n = Number(data.readBigUInt64BE(2)); at = 10; }
      if (data.length < at + 4 + n) return;
      const text = Buffer.from(data.subarray(at + 4, at + 4 + n)).map((b, i) => b ^ data[at + i % 4]).toString(), op = data[0] & 15;
      data = data.subarray(at + 4 + n);
      if (op === 8) return s.end();
      if (op === 1) browser.stdin.write(text + '\n');
    }
  });
});
await new Promise(r => chrome.listen(0, '127.0.0.1', r));
const port = p => writeFileSync(join(dir, 'DevToolsActivePort'), `${p}\n/devtools/browser/x`);

async function open(direct) {
  const notWsl = `import os from 'node:os'; import { syncBuiltinESMExports } from 'node:module'; os.release = () => ''; syncBuiltinESMExports();`;
  const p = spawn(process.execPath, [...(direct ? ['--import', 'data:text/javascript,' + encodeURIComponent(notWsl)] : []), join(import.meta.dirname, '../live-shell.mjs')], {
    stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, CDP_RELAY: '', LIVE_SHELL_COMPUTERS: '', LIVE_SHELL_LOG: join(dir, 'log'), CHROME_PROFILE: direct ? dir : execFileSync('wslpath', ['-w', dir], { encoding: 'utf8' }).trim() } });
  const waiting = new Map(), told = []; // what the technician sees while the tool runs
  let rest = '', id = 0;
  p.stdout.on('data', d => { const l = (rest + d).split('\n'); rest = l.pop(); for (const m of l.map(JSON.parse)) m.method ? told.push(m.params.message) : waiting.get(m.id)?.(m); });
  const call = (name, args) => new Promise(ok => { waiting.set(++id, ok); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: { computer_name: 'PC1', ...args }, _meta: { progressToken: 0 } } }) + '\n'); }).then(m => (m.result.isError ? 'ERROR ' : '') + m.result.content[0].text);
  const answer = await call('open_shell', { computer_id: '1234567', ticket: 't' });
  return { answer, told, call, end: () => { p.stdin.end(); return new Promise(r => p.on('exit', r)); } };
}

for (const direct of WSL ? [true, false] : [true]) {
  const name = direct ? 'direct' : 'relay.ps1';
  port(chrome.address().port);
  writeFileSync(FAKE_LOG, '');
  allow = true;
  const s = await open(direct);
  assert.match(s.answer, /^Open: PC1/, name);
  assert.match(s.told.join(), /click Allow.*,Connected/, name);
  assert.equal(origin, undefined, 'Chrome refuses connections with an origin');
  assert.match(await s.call('run_read', { command: 'Get-Item á lines480' }), /line 480\nOUT<Get-Item á lines480>$/, name);
  await s.end(); // without close_shell: the window must still be closed
  await sleep(1500);
  assert.match(readFileSync(FAKE_LOG, 'utf8'), /window closed/, name);
  const no = async why => { const s = await open(direct); assert.match(s.answer, /^ERROR No connection to Chrome/, `${name}: ${why}`); assert.match(s.told.join(), /click Allow[^,]*$/); await s.end(); };
  allow = false;
  await no('the technician does not allow it');
  port(9);
  await no('Chrome is closed, the file is old');
  rmSync(join(dir, 'DevToolsActivePort'));
  await no('never turned on');
  console.log(name, 'ok');
}
rmSync(dir, { recursive: true });
process.exit(0);
