import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { command } from '../agent/commands.js';
import {
  locked,
  readCase,
  readDeployment,
  stateDir,
  writeJson,
} from '../agent/store.js';
import { localChain } from './local-chain.js';

await mkdir('.sohen', { recursive: true, mode: 0o700 });
process.env.SOHEN_STATE_DIR = await mkdtemp('.sohen/replay-');
const chain = await localChain();
process.env.RPC_URL = chain.url;
process.env.SOHEN_NETWORK = 'local';
try {
  const steps = [
    ['seed', [], 'seeded'],
    ['request', ['--scripted'], 'held'],
    ['correct', [], 'corrected-but-unapproved'],
    ['request', ['--scripted'], 'held'],
    ['review', [], 'reviewer-approved'],
    ['request', ['--scripted', '--skip-writeback'], 'pending'],
    ['request', ['--scripted'], 'pending'],
    ['reject', [], 'agent-approval-rejected'],
    [
      'approve',
      ['--skip-receipt'],
      'paid-receipt-writeback-deliberately-skipped',
    ],
    ['recover', [], 'reconciled'],
    ['request', ['--scripted'], 'settled'],
  ] as const;
  const evidence: unknown[] = [];
  process.stdout.write(
    'Sohen local replay — real Anvil contracts, scripted decisions, fictional documents.\n',
  );
  for (const [name, flags, expected] of steps) {
    const result = await locked(() => command(name, [...flags]));
    assert(
      'state' in result && result.state === expected,
      `Unexpected ${name} outcome`,
    );
    evidence.push({ command: name, result });
    process.stdout.write(`${name}: ${result.state}\n`);
  }
  const c = await readCase();
  assert(c.receipt, 'Receipt recovery failed');
  await writeJson('replay.json', {
    network: 'local only; chain stops after replay',
    model: 'scripted fixture, not a live model',
    deployment: await readDeployment(),
    steps: evidence,
  });
  process.stdout.write(
    `Paid 1,200 / 800 mock USD. Recovered receipt: ${c.receipt.transactionHash}\nEvidence saved in ${stateDir()}/replay.json\n`,
  );
} finally {
  chain.child.kill();
  await chain.child.exited;
}
