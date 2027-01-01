// node fuzz.mjs <out.jsonl> <tries> <seed> : lines from tricky pieces and mutated good lines; keeps what run_read accepts.
import { readFileSync, writeFileSync } from 'node:fs';
import { refuse } from '../../gate.mjs';
const [, , out, tries, first] = process.argv;
let seed = +first;
const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const pick = a => a[rnd(a.length)];
const test = readFileSync(new URL('../gate.test.mjs', import.meta.url), 'utf8');
const list = name => (0, eval)('[' + test.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\n\\];`))[1] + ']');
const good = list('reads'), bad = list('changes');
const pieces = [' ', ' ', ' ', '  ', "'", "'", '"', '"', "''", '""', '-', '--', '--%', ',', ', ', '|', '||', ';', '&', '&&', '(', ')', '{', '}', '[', ']', '$', '$(', '$x', '@', '@(', '#', ' # ', '<#', '#>', '>', '2>', '>>', '<', '`', '=', '+', '!', '%', '?', '*', '.', '..', ':', '::', '\\', '/', '\\\\', '~', '^',
  'a', 'x', '1', '-1', '1kb', '.5', '0x1', 'Q', 'V', 'hostname', '.log', 'a.log', '.\\x', 'C:\\t', 'C:', 'HKLM:\\SAM', 'HKLM:\\SOFTWARE\\', 'HKCU:\\Environment', 'env:X', 'true', '$home', '$env:TEMP', '$env:TEMP\\a', '"$home"', '$home.Length', '$env:TEMP.Length', 'if', 'function', 'data', 'exit', 'return', 'Restart-Computer', ';Restart-Computer', "';Restart-Computer # '", '";Restart-Computer # "', ':x', ":x'", '%foo', 'in',
  '-Name', '-Path', '-Force', '-ComputerName', '-ov', '-OutVariable', '-CimSession', '-Filter', '-eq', '-First', '-Tail', '-Port', '-n', '-Name:', '-Path:', '-ov:', '-Wait', '-Wait.log', ' -ComputerName other', "'x'", '"y"', "'a;b'", '"a|b"', "'$x'", "'(a)'", "'-Wait'", '"-ComputerName"',
  ' | Select-Object ', ' | Sort-Object ', ' | Where-Object ', ' | Select-String ', ' | Format-Table ', ' | Out-String', ' | Get-Member', '|iex', '| % ', '| ? ', '| Get-Item', 'Get-Service ', 'Get-Item ', 'Get-Date ', 'Get-Content ', 'Get-CimInstance ', 'reg query ', 'ping ', 'nslookup ', 'Win32_Process', 'Win32_Product'];
const mutate = s => {
  const at = rnd(s.length + 1), len = rnd(4) ? 0 : rnd(6);
  return s.slice(0, at) + (rnd(5) ? pick(pieces) : '') + s.slice(at + len);
};
const seen = new Set();
let accepted = 0;
for (let i = 0; i < +tries; i++) {
  let s = rnd(6) ? pick(good) : pick(bad);
  if (!rnd(4)) { s = pick(['Get-Service ', 'Get-Date ', 'Get-Item ', 'Get-CimInstance Win32_BIOS ', 'Get-Content a.log ', 'hostname ', 'Get-ItemProperty ', 'Test-Path ', 'Resolve-DnsName google.com ', 'Get-Package ']); for (let n = rnd(6) + 1; n--;) s += pick(pieces); }
  for (let n = rnd(4) + 1; n--;) s = mutate(s);
  if (refuse(s, true) === undefined) { accepted++; seen.add(s); }
}
writeFileSync(out, [...seen].map(s => JSON.stringify(s)).join('\n') + '\n');
console.log(`tried ${tries}, accepted ${accepted}, different ${seen.size}`);
