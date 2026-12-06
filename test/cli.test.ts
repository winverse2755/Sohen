import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestClient, createWalletClient, erc20Abi, http } from 'viem';
import { foundry } from 'viem/chains';
import { command } from '../agent/commands.js';
import { connect } from '../agent/network.js';
import { validateResolution, vaultAbi } from '../agent/settlement.js';
import { guardFor } from '../agent/sponsor.js';
import { locked, readCase, readDeployment, writeJson } from '../agent/store.js';
import { localChain } from '../script/local-chain.js';

test('real Bloxchain role separation, atomic payout and recovery from both missed writes', async () => {
  const chain = await localChain();
  const dir = await mkdtemp(join(tmpdir(), 'sohen-test-'));
  const previous = {
    RPC_URL: process.env.RPC_URL,
    SOHEN_STATE_DIR: process.env.SOHEN_STATE_DIR,
    SOHEN_NETWORK: process.env.SOHEN_NETWORK,
  };
  process.env.RPC_URL = chain.url;
  process.env.SOHEN_STATE_DIR = dir;
  process.env.SOHEN_NETWORK = 'local';
  const run = (name: string, flags: string[] = []) =>
    locked(() => command(name, flags));
  try {
    expect(await run('seed')).toHaveProperty('state', 'seeded');
    await expect(run('seed')).rejects.toThrow('already seeded');
    expect(await run('request', ['--scripted'])).toHaveProperty(
      'state',
      'held',
    );
    await run('correct');
    expect(await run('request', ['--scripted'])).toHaveProperty(
      'state',
      'held',
    );
    await run('review');
    const approved = await readCase();
    if (!approved.resolution) throw new Error('Expected reviewer signature.');
    const n = await connect();
    const d = await readDeployment();
    await expect(
      validateResolution(n, d, {
        ...approved,
        resolution: {
          ...approved.resolution,
          data: { ...approved.resolution.data, amount: '2000000001' },
        },
      }),
    ).rejects.toThrow('fixed coupon');
    await expect(
      validateResolution(n, d, {
        ...approved,
        correction: { ...approved.notice, excerpt: 'injected evidence' },
      }),
    ).rejects.toThrow();
    await expect(
      validateResolution(n, d, {
        ...approved,
        resolution: { ...approved.resolution, signature: '0x' },
      }),
    ).rejects.toThrow();
    const before = await n.client.getTransactionCount({ address: n.agent });
    await run('request', ['--scripted', '--skip-writeback']);
    expect((await readCase()).pending).toBeUndefined();
    const afterRequest = await n.client.getTransactionCount({
      address: n.agent,
    });
    expect(afterRequest).toBe(before + 1);
    await run('recover');
    expect((await readCase()).pending?.requestId).toBeDefined();
    expect(await run('request')).toHaveProperty('state', 'pending');
    expect(await run('request', ['--scripted'])).toHaveProperty(
      'state',
      'pending',
    );
    expect(await n.client.getTransactionCount({ address: n.agent })).toBe(
      afterRequest,
    );
    const pending = await readCase();
    expect(pending.pending?.requestId).toBeDefined();
    await expect(run('correct')).rejects.toThrow(
      'already has payment activity',
    );
    expect(await run('reject')).toHaveProperty('status', 'reverted');
    await run('approve', ['--skip-receipt']);
    expect((await readCase()).receipt).toBeUndefined();
    const agentNonce = await n.client.getTransactionCount({ address: n.agent });
    const operatorNonce = await n.client.getTransactionCount({
      address: n.operator,
    });
    await run('recover');
    const settled = await readCase();
    expect(settled.receipt?.amountA).toBe('1200000000');
    expect(settled.receipt?.amountB).toBe('800000000');
    expect(await run('request', ['--scripted'])).toHaveProperty(
      'state',
      'settled',
    );
    await run('approve');
    expect(await n.client.getTransactionCount({ address: n.agent })).toBe(
      agentNonce,
    );
    expect(await n.client.getTransactionCount({ address: n.operator })).toBe(
      operatorNonce,
    );
    expect((await readCase()).receipt).toEqual(settled.receipt);
    const rejection = JSON.parse(
      await readFile(join(dir, 'rejection.json'), 'utf8'),
    );
    expect(rejection.reason).toContain('NoPermission');
    if (!settled.resolution) throw new Error('Missing settled resolution');
    await writeJson('case.json', {
      ...settled,
      resolution: {
        ...settled.resolution,
        data: {
          ...settled.resolution.data,
          cashReference: `0x${'0'.repeat(64)}`,
        },
      },
    });
    await expect(run('recover')).rejects.toThrow('does not match');
    process.env.SOHEN_STATE_DIR = join(dir, 'underfunded');
    await run('seed');
    await run('correct');
    await run('review');
    await run('request', ['--scripted']);
    const failedCase = await readCase();
    const failedDeployment = await readDeployment();
    const fault = createTestClient({
      chain: foundry,
      mode: 'anvil',
      transport: http(chain.url),
    });
    await fault.impersonateAccount({ address: failedDeployment.vault });
    await fault.setBalance({
      address: failedDeployment.vault,
      value: 10n ** 18n,
    });
    const vaultWallet = createWalletClient({
      account: failedDeployment.vault,
      chain: foundry,
      transport: http(chain.url),
    });
    const drain = await vaultWallet.writeContract({
      address: failedDeployment.token,
      abi: erc20Abi,
      functionName: 'transfer',
      args: [n.operator, 1n],
    });
    expect(
      (await n.client.waitForTransactionReceipt({ hash: drain })).status,
    ).toBe('success');
    await fault.stopImpersonatingAccount({ address: failedDeployment.vault });
    await expect(run('approve')).rejects.toThrow('FAILED');
    expect((await readCase()).receipt).toBeUndefined();
    expect(
      await n.client.readContract({
        address: failedDeployment.vault,
        abi: vaultAbi,
        functionName: 'paid',
      }),
    ).toBe(false);
    expect(
      await n.client.readContract({
        address: failedDeployment.token,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [failedDeployment.holderA],
      }),
    ).toBe(0n);
    expect(
      await n.client.readContract({
        address: failedDeployment.token,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [failedDeployment.holderB],
      }),
    ).toBe(0n);
    if (!failedCase.pending) throw new Error('Missing failed request');
    expect(
      (
        await guardFor(n, failedDeployment).getTransaction(
          BigInt(failedCase.pending.requestId),
        )
      ).status,
    ).toBe(6);
    await expect(run('recover')).rejects.toThrow('terminal');
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    chain.child.kill();
    await chain.child.exited;
    await rm(dir, { recursive: true, force: true });
  }
}, 120_000);
