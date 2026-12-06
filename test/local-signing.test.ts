import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  http,
  recoverTransactionAddress,
  type TransactionSerialized,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';
import {
  approve,
  correct,
  rejectAgentApproval,
  request,
  review,
  seed,
} from '../agent/commands.js';
import type { Network } from '../agent/network.js';
import { readCase, readDeployment } from '../agent/store.js';
import { localChain } from '../script/local-chain.js';

test('deployment, writes, typed-data and sponsor calls sign locally with no unlocked RPC accounts', async () => {
  const chain = await localChain({ accounts: 0 });
  const dir = await mkdtemp(join(tmpdir(), 'sohen-signing-'));
  const previous = process.env.SOHEN_STATE_DIR;
  process.env.SOHEN_STATE_DIR = dir;
  const operator = privateKeyToAccount(generatePrivateKey());
  const agent = privateKeyToAccount(generatePrivateKey());
  const publicAddress = () => privateKeyToAccount(generatePrivateKey()).address;
  const rawSenders: string[] = [];
  const forbidden: string[] = [];
  const rpc = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(incoming) {
      const body = await incoming.json();
      if (body.method === 'eth_accounts')
        return Response.json({ jsonrpc: '2.0', id: body.id, result: [] });
      if (
        [
          'eth_sendTransaction',
          'eth_signTransaction',
          'eth_sign',
          'eth_signTypedData',
          'eth_signTypedData_v4',
          'eth_requestAccounts',
        ].includes(body.method) ||
        body.method.startsWith('personal_')
      ) {
        forbidden.push(body.method);
        return Response.json({
          jsonrpc: '2.0',
          id: body.id,
          error: {
            code: -32601,
            message: 'No unlocked accounts or RPC signing available',
          },
        });
      }
      if (body.method === 'eth_sendRawTransaction') {
        rawSenders.push(
          (
            await recoverTransactionAddress({
              serializedTransaction: body.params[0] as TransactionSerialized,
            })
          ).toLowerCase(),
        );
      }
      const upstream = await fetch(chain.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return new Response(await upstream.text(), {
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  try {
    const funding = createTestClient({
      chain: foundry,
      mode: 'anvil',
      transport: http(chain.url),
    });
    await funding.setBalance({
      address: operator.address,
      value: 100n * 10n ** 18n,
    });
    await funding.setBalance({
      address: agent.address,
      value: 100n * 10n ** 18n,
    });
    const transport = http(rpc.url.toString(), { retryCount: 0 });
    const operatorWallet = createWalletClient({
      chain: foundry,
      transport,
      account: operator,
    });
    const agentWallet = createWalletClient({
      chain: foundry,
      transport,
      account: agent,
    });
    expect(
      await createWalletClient({ chain: foundry, transport }).getAddresses(),
    ).toEqual([]);
    expect(
      await createWalletClient({
        chain: foundry,
        transport: http(chain.url),
      }).getAddresses(),
    ).toEqual([]);
    const n: Network = {
      client: createPublicClient({
        chain: foundry,
        transport,
        cacheTime: 0,
        pollingInterval: 10,
      }),
      chain: foundry,
      local: true,
      operator: operator.address,
      agent: agent.address,
      recovery: publicAddress(),
      holderA: publicAddress(),
      holderB: publicAddress(),
      operatorWallet,
      agentWallet,
    };
    const seeded = await seed(n).catch((error: unknown) => {
      throw new Error(
        error instanceof Error
          ? error.message.split('\n')[0]
          : 'Seeding failed',
      );
    });
    expect(seeded).toHaveProperty('state', 'seeded');
    const d = await readDeployment();
    expect(await correct(await readCase())).toHaveProperty(
      'state',
      'corrected-but-unapproved',
    );
    expect(await review(n, d, await readCase())).toHaveProperty(
      'state',
      'reviewer-approved',
    );
    expect(await request(n, d, await readCase(), true, false)).toHaveProperty(
      'state',
      'pending',
    );
    expect(await rejectAgentApproval(n, d, await readCase())).toHaveProperty(
      'status',
      'reverted',
    );
    expect(await approve(n, d, await readCase(), false)).toHaveProperty(
      'state',
      'settled',
    );
    expect((await readCase()).receipt?.amountA).toBe('1200000000');
    expect((await readCase()).receipt?.amountB).toBe('800000000');
    expect(
      rawSenders.filter((sender) => sender === agent.address.toLowerCase()),
    ).toHaveLength(2);
    expect(
      rawSenders.filter((sender) => sender === operator.address.toLowerCase()),
    ).toHaveLength(13);
    expect(rawSenders).toHaveLength(15);
    expect(forbidden).toEqual([]);
  } finally {
    rpc.stop(true);
    chain.child.kill();
    await chain.child.exited;
    if (previous === undefined) delete process.env.SOHEN_STATE_DIR;
    else process.env.SOHEN_STATE_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  }
}, 120_000);
