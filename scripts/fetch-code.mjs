// Pulls real source from Thomas's public repos and packs it into the glyph streams the renderer draws with.
// Run: node scripts/fetch-code.mjs   (needs an authenticated `gh`)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

export const BAND = 8192;

// One band per object, in the order the renderer indexes them.
const bands = [
  { name: 'orca host', repo: 'multiagentcouncil-orca', path: 'src/host/orca.ts' },
  { name: 'council engine', repo: 'multiagentcouncil-orca', path: 'src/engine.ts' },
  { name: 'clean + ram-borrower', parts: [
    { repo: 'cleanskill', path: 'skills/clean/scripts/clean.mjs', ref: 'Toom68/continue' },
    { repo: 'ram-borrower', path: 'skill/ram-borrower/scripts/borrow.mjs', ref: 'master' },
  ] },
  { name: 'jobhire guard', parts: [
    { repo: 'auto-job-hire-mcp', path: 'src/browser/guard.ts' },
    { repo: 'auto-job-hire-mcp', path: 'src/approval.ts' },
  ] },
  { name: 'cadence voice', repo: 'cadence', path: 'src/audio/voice.rs' },
  { name: 'sentinel transit', repo: 'Brisbane-Sentinel', path: 'web/src/map/transit.ts' },
  { name: 'this site', local: 'src/scripts/render/shaders.ts' },
  { name: 'stanczyk sheets', repo: 'Stanczyk-Sheets', path: 'agent.py' },
];

const SECRETISH = /(api[_-]?key|token|secret|password|passwd|bearer|authorization|private[_-]?key|client_secret)\s*[:=]/i;

function fetch({ repo, path, ref, local }) {
  if (local) return readFileSync(local, 'utf8');
  const args = ['api', `repos/Toom68/${repo}/contents/${path}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`, '--jq', '.content'];
  const b64 = execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return Buffer.from(b64.replace(/\s/g, ''), 'base64').toString('utf8');
}

function pack(src) {
  const text = src
    .split('\n')
    .filter((l) => !SECRETISH.test(l))
    .filter((l) => !/^\s*(\/\/|#|\*|\/\*)/.test(l) || l.length > 40)
    .join(' ')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\s+/g, ' ');
  const start = Math.min(600, Math.max(0, text.length - BAND));
  let out = text.slice(start, start + BAND);
  while (out.length < BAND) out += ' ' + text.slice(0, BAND - out.length - 1);
  return out.slice(0, BAND);
}

const out = bands.map((b) => {
  const src = b.parts ? b.parts.map(fetch).join('\n') : fetch(b);
  const packed = pack(src);
  console.log(`${b.name.padEnd(22)} ${packed.slice(0, 60)}`);
  return packed;
});

mkdirSync('public/glyphs', { recursive: true });
writeFileSync('public/glyphs/code.txt', out.join(''));
console.log(`wrote ${out.length} bands, ${out.join('').length} chars`);
