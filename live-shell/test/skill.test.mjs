// Every command that the skill teaches must be one that the server accepts, and every call must be right JSON. Run: node skill.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { refuse } from '../gate.mjs';

const [skill, reference] = ['SKILL.md', 'references/manage-engine-mcp.md'].map(f => readFileSync(new URL('../../skills/service-desk/' + f, import.meta.url), 'utf8'));
const READS = /^(Get-|Test-|dsregcmd|wsl (-l|--status))/;
const fill = command => command.replaceAll('<login>', 'jane.doe').replaceAll('<number>', '1234');
const table = skill.split('## Tickets that come often')[1].split('\n## ')[0];
const commands = [
  ...[...skill.matchAll(/```powershell\n([^]*?)```/g)].flatMap(m => m[1].trim().split('\n')),
  ...[...table.matchAll(/`([^`]+)`/g)].map(m => m[1]).filter(c => /[ -]/.test(c)),
].map(fill);

let reads = 0;
for (const c of commands) {
  const readOnly = READS.test(c) && !/@\{/.test(c);
  reads += readOnly;
  assert.equal(refuse(c, readOnly), undefined, `${readOnly ? 'run_read' : 'run_change'} refuses: ${c}`);
}
assert.ok(reads > 5 && commands.length - reads > 5, 'the examples were not found in SKILL.md');
const calls = [...(skill + reference).matchAll(/```json\n([^]*?)```|`(\{"[^`]*\})`/g)].map(m => JSON.parse(m[1] ?? m[2]));
assert.ok(calls.length > 10, 'the calls were not found');
console.log(`ok: ${reads} reads and ${commands.length - reads} changes of the skill are accepted, ${calls.length} calls are right JSON`);
