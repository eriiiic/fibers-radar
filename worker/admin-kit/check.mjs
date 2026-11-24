#!/usr/bin/env node
// Shared admin kit: checks that the kit files next to this one are exactly the version in kit.json.
// Run by each site's tests (node admin-kit/check.mjs, or import { checkKit }). A failure means a kit file was edited
// in place: make the change in eriiiic/dashboard admin-kit/ instead, then copy it here with sync.mjs.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The problems found (empty when the copy matches kit.json). */
export function checkKit(dir = HERE) {
  const path = join(dir, 'kit.json');
  if (!existsSync(path)) return ['kit.json is missing'];
  const { files = {} } = JSON.parse(readFileSync(path, 'utf8'));
  const problems = [];
  for (const [f, want] of Object.entries(files)) {
    if (!existsSync(join(dir, f))) problems.push(`${f} is missing`);
    else if (createHash('sha256').update(readFileSync(join(dir, f))).digest('hex') !== want) problems.push(`${f} differs from the kit version in kit.json`);
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = checkKit();
  const { version } = existsSync(join(HERE, 'kit.json')) ? JSON.parse(readFileSync(join(HERE, 'kit.json'), 'utf8')) : {};
  if (problems.length) {
    console.error(`Admin kit check failed:\n- ${problems.join('\n- ')}\nChange the kit in eriiiic/dashboard admin-kit/ and copy it with sync.mjs; do not edit it here.`);
    process.exit(1);
  }
  console.log(`admin kit ${version}: ok`);
}
