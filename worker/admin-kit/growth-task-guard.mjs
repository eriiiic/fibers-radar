#!/usr/bin/env node
// Growth task guard (shared admin kit, copied to .github/ by sync.mjs --repo: do not edit here).
//   node .github/growth-task-guard.mjs           fails when the change is empty or touches a path the repo does not allow
//   node .github/growth-task-guard.mjs --title   the PR title, from the brief
//   node .github/growth-task-guard.mjs --body    the PR body, from the brief
// Allowed and denied paths: .github/growth-task.json { check, allow: [prefix], deny: [prefix or exact path] }.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const clean = (s, n = 300) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/[<>`]/g, '').slice(0, n);

/**
 * Every path the task changed since the commit it started from (GROWTH_BASE, set by the workflow before the Claude step):
 * committed, staged, unstaged and untracked. Without GROWTH_BASE (a local run), the uncommitted changes only.
 */
export function changed() {
  const base = process.env.GROWTH_BASE;
  const lines = (cmd) => execSync(cmd, { encoding: 'utf8' }).split('\n').filter(Boolean);
  const files = base
    ? [...lines(`git diff --name-only --no-renames ${/^[0-9a-f]{7,64}$/.test(base) ? base : 'HEAD'}`), ...lines('git ls-files --others --exclude-standard')]
    : lines('git status --porcelain --untracked-files=all').map((l) => l.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, ''));
  return [...new Set(files)].filter((p) => !p.startsWith('.growth/'));
}

/** The task may not commit on its own: the workflow makes the one commit, after these checks. */
export function headMoved() {
  const base = process.env.GROWTH_BASE;
  return !!base && execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim() !== base;
}

export function check(files, c) {
  const bad = [];
  for (const f of files) {
    const allowed = (c.allow ?? []).some((a) => f.startsWith(a));
    const denied = (c.deny ?? []).some((d) => f === d || (d.endsWith('/') && f.startsWith(d)));
    if (!allowed || denied) bad.push(f);
  }
  return bad;
}

function main(arg) {
// GROWTH_CONFIG: the copy of .github/growth-task.json taken before the Claude step, so the task cannot widen its own rules.
const cfg = JSON.parse(readFileSync(process.env.GROWTH_CONFIG || '.github/growth-task.json', 'utf8'));
const brief = JSON.parse(readFileSync('.growth/brief.json', 'utf8'));
if (arg === '--title') {
  process.stdout.write(`Growth: ${clean(brief.title, 90)}`);
} else if (arg === '--body') {
  const lines = [
    `**Growth task ${clean(brief.id, 40)}**: ${clean(brief.title)}`, '',
    `Why: ${clean(brief.why, 1000)}`, '',
    ...(brief.pages?.length ? ['Pages:', ...brief.pages.map((p) => `- ${clean(p.url ?? p, 200)}${p.goal ? `: ${clean(p.goal, 300)}` : ''}`), ''] : []),
    `Files changed: ${changed().map((f) => `\`${f}\``).join(', ')}`, '',
    'The repo\'s own checks passed before this PR opened. After merge, the dashboard checks the live pages and pings IndexNow; if a check fails it opens a revert PR.',
    'To undo after merge: revert this PR.', '',
    '_Opened by the growth engine (eriiiic/dashboard). It never merges: the owner reviews and merges._',
  ];
  process.stdout.write(lines.join('\n'));
} else {
  if (headMoved()) { console.error('The task made its own commit: not allowed (the workflow commits after the checks).'); process.exit(1); }
  const files = changed();
  if (!files.length) { console.error('No change was made: nothing to open.'); process.exit(1); }
  const bad = check(files, cfg);
  if (bad.length) { console.error(`These paths may not be changed by a growth task: ${bad.join(', ')}`); process.exit(1); }
  console.log(`OK: ${files.length} files: ${files.join(', ')}`);
}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv[2]);
