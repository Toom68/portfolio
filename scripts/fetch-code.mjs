// Pulls real source from Thomas's public repos and writes the glyph text the art is drawn with.
// Run once with `node scripts/fetch-code.mjs` (needs an authenticated `gh`); the output is committed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const SIZE = 128 * 128;
const sources = {
  hero: [['cleanskill', 'skills/clean/scripts/clean.mjs'], ['ram-borrower', 'skill/ram-borrower/scripts/borrow.mjs']],
  council: [['multiagentcouncil-orca', 'src/claims.ts'], ['multiagentcouncil-orca', 'src/engine.ts']],
  skills: [['ram-borrower', 'skill/ram-borrower/scripts/borrow.mjs']],
  jobhire: [['auto-job-hire-mcp', 'src/browser/guard.ts'], ['auto-job-hire-mcp', 'src/approval.ts']],
  cadence: [['cadence', 'src/audio/renderer.rs']],
  sentinel: [['Brisbane-Sentinel', 'web/src/map/transit.ts']],
};

const fetchFile = (repo, path) =>
  execFileSync('gh', ['api', `repos/Toom68/${repo}/contents/${path}`, '-H', 'Accept: application/vnd.github.raw'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

const clean = (text) =>
  text
    .split(/\r?\n/)
    .filter((l) => !/(api[_-]?key|token|secret|password|bearer)/i.test(l))
    .join(' ')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

mkdirSync('public/code', { recursive: true });
for (const [name, files] of Object.entries(sources)) {
  let text = '';
  for (const [repo, path] of files) {
    text += clean(fetchFile(repo, path)) + ' ';
    if (text.length >= SIZE) break;
  }
  while (text.length < SIZE) text += text;
  writeFileSync(`public/code/${name}.txt`, text.slice(0, SIZE));
  console.log(name, files.map((f) => f.join(':')).join(', '));
}
