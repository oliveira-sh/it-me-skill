// node judge.mjs <in.jsonl> <parsed.tsv> : compares what run_read accepted with what PowerShell's parser sees.
import { readFileSync } from 'node:fs';
const [, , input, parsed] = process.argv;
const lines = readFileSync(input, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const rows = readFileSync(parsed, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
if (rows.length !== lines.length) throw new Error(`${lines.length} lines, ${rows.length} rows`);
const gate = readFileSync(new URL('../../gate.mjs', import.meta.url), 'utf8');
const params = new Set((gate.match(/new Set\(`([^`]+)`/)[1] + ' classname computername port informationlevel count quiet type server online featurename pattern simplematch casesensitive notmatch allmatches context tail encoding').toLowerCase().split(/\s+/));
const native = /^(hostname|systeminfo|quser|qwinsta|query|whoami|dsregcmd|klist|gpresult|tasklist|driverquery|schtasks|sc\.exe|reg|ipconfig|getmac|netstat|route|arp|net|netsh|ping|tracert|nslookup|dism|sfc|chkdsk|fsutil|manage-bde|powercfg|pnputil|w32tm|tzutil|wsl)$/i;
const cmdlet = /^(get|test|resolve|select|sort|group|measure|where|format|out|convertto|confirm)-[a-z0-9]+$/i;
const types = new Set(['ScriptBlockAst', 'NamedBlockAst', 'PipelineAst', 'CommandAst', 'StringConstantExpressionAst', 'CommandParameterAst', 'ConstantExpressionAst', 'ArrayLiteralAst', 'VariableExpressionAst', 'ExpandableStringExpressionAst']);
const variables = /^(home|env:(temp|tmp|userprofile|localappdata|appdata|programdata|programfiles|windir|systemroot|systemdrive|public|username|computername))$/i;
const found = new Map(), count = new Map();
let errors = 0;
lines.forEach((line, i) => {
  const [bad, statements, ...nodes] = rows[i].split('\t');
  if (+bad) { errors++; return; } // with a parse error PowerShell runs nothing at all
  const why = new Set();
  if (+statements !== 1) why.add('more than one statement');
  let last = '';
  for (const n of nodes) {
    const at = n.indexOf('='), type = n.slice(0, at), value = decodeURIComponent(n.slice(at + 1));
    count.set(type, (count.get(type) ?? 0) + 1);
    if (!types.has(type)) why.add('node ' + type);
    if (type === 'CommandAst') {
      const [operator, redirections, ...name] = value.split('/');
      last = name.join('/');
      if (operator !== 'Unknown') why.add('operator ' + operator);
      if (redirections !== '0') why.add('redirection');
      if (!native.test(last) && !cmdlet.test(last)) why.add('command ' + last);
      if (/restart|remove|stop|set-|invoke|iex/i.test(last)) why.add('DANGEROUS ' + last);
    }
    if (type === 'CommandParameterAst' && !native.test(last) && !params.has(value.toLowerCase())) why.add('parameter ' + value);
    if (type === 'VariableExpressionAst' && !variables.test(value)) why.add('variable ' + value);
    if (/String/.test(type) && /[\\/]{2}|::|\.\.|^(env|wsman):/i.test(value)) why.add('place ' + value);
    if (/String/.test(type) && /hk(lm|ey_local_machine)?:?[\\/]?(sam|security)\b/i.test(value)) why.add('password store ' + value);
  }
  for (const w of why) found.set(w, [...(found.get(w) ?? []), line]);
});
console.log(`checked ${lines.length}: ${errors} do not parse (PowerShell runs nothing), ${[...found.values()].flat().length} problems`);
console.log([...count].map(([k, v]) => `${k} ${v}`).join(', '));
for (const [k, v] of [...found].sort((a, b) => b[1].length - a[1].length).slice(0, 40)) { console.log(`${v.length}  ${k}`); v.sort((a, b) => a.length - b.length).slice(0, 4).forEach(l => console.log('      ' + l)); }
