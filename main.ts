// Lantern Atlas — hand-in program for make.fun "Make the best maze game".
//
// The game itself is the static site under game/ (index.html plus ES modules,
// no build step, no network). This program copies game/ and screenshots/
// into the output directory (/output in the grader, MAKEFUN_OUTPUT_DIR
// locally) and writes dossier.json there with buildDossier from the vendored
// make.fun library, so the judge reads exactly the sources and screenshots
// that ship in this repository.
//
// Local check:  MAKEFUN_OUTPUT_DIR=out node main.ts
// Play locally: node serve.ts   (then open http://localhost:8080)

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Caps mirror the competition gate: at most 4 screenshots of 256 KiB each,
// a bounded game/ tree, and 160 KiB of source text in the dossier.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`Lantern Atlas handed in: game/ + screenshots/ copied to ${out}, ` +
    `dossier.json written (${dossier.length} bytes).`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: dossier refused (${err.limit ?? 'rule'}): ${err.message}`);
  console.error('Fix the entry above the cap and run again locally with ' +
    'MAKEFUN_OUTPUT_DIR=out node main.ts');
  process.exitCode = 1;
}
