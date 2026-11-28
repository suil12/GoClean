'use strict';

const { cleanupAllServers, runSuites } = require('./helpers');
const { createTier1Suite } = require('./tier1-features.test');
const { createTier2Suite } = require('./tier2-boundaries.test');
const { createTier3Suite } = require('./tier3-combinations.test');
const { createTier4Suite } = require('./tier4-scenarios.test');

function parseSelectedTiers(argv) {
  const requested = new Set();
  for (const arg of argv) {
    const match = /^--tier=(.+)$/.exec(arg);
    if (match) {
      for (const token of match[1].split(',')) {
        const n = Number(token.trim());
        if ([1, 2, 3, 4].includes(n)) {
          requested.add(n);
        } else {
          throw new Error(`Invalid tier selector "${token}". Expected 1, 2, 3, or 4.`);
        }
      }
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node tests/e2e/run-all.js [--tier=1|2|3|4]');
      process.exit(0);
    }
  }
  return requested.size ? Array.from(requested).sort() : [1, 2, 3, 4];
}

async function main() {
  const tiers = parseSelectedTiers(process.argv.slice(2));
  const factories = {
    1: createTier1Suite,
    2: createTier2Suite,
    3: createTier3Suite,
    4: createTier4Suite,
  };

  const suites = tiers.map((t) => factories[t]());
  const summary = await runSuites(suites);
  process.exitCode = summary.ok ? 0 : 1;
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await cleanupAllServers();
    process.exit(130);
  });
}

main().catch(async (err) => {
  console.error('Fatal E2E runner error:', err);
  await cleanupAllServers();
  process.exit(1);
});
