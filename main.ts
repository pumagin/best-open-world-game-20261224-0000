// main.ts — hands in Vale of the Five Beacons for the make.fun open world bounty.
// Copies game/ and screenshots/ to the output directory and writes dossier.json
// with the kit's buildDossier, exactly as the gate will rebuild it.

import { cpSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

mkdirSync(outputDir, { recursive: true });

for (const part of ['game', 'screenshots']) {
  const source = join(repoRoot, part);
  if (!existsSync(source)) {
    throw new Error(`Missing ${part}/ in the repository — cannot hand in the game.`);
  }
  cpSync(source, join(outputDir, part), { recursive: true });
}

const dossier = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);
console.log(`Vale of the Five Beacons handed in: game/, screenshots/ and dossier.json (${dossier.length} bytes) written to ${outputDir}`);
