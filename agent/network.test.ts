import { expect, test } from 'bun:test';
import { generatePrivateKey } from 'viem/accounts';
import { connect } from './network.js';

test('testnet configuration checks chain and distinct signers before any writes', async () => {
  const names = [
    'SOHEN_NETWORK',
    'RPC_URL',
    'OPERATOR_PRIVATE_KEY',
    'AGENT_PRIVATE_KEY',
    'RECOVERY_ADDRESS',
    'HOLDER_A',
    'HOLDER_B',
  ];
  const saved = Object.fromEntries(
    names.map((name) => [name, process.env[name]]),
  );
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const payload = await request.json();
      expect(payload.method).toBe('eth_chainId');
      return Response.json({
        jsonrpc: '2.0',
        id: payload.id,
        result: '0x14a34',
      });
    },
  });
  try {
    process.env.SOHEN_NETWORK = 'base-sepolia';
    process.env.RPC_URL = server.url.toString();
    process.env.OPERATOR_PRIVATE_KEY = '';
    await expect(connect()).rejects.toThrow('operator testnet signer');
    process.env.OPERATOR_PRIVATE_KEY = generatePrivateKey();
    process.env.AGENT_PRIVATE_KEY = generatePrivateKey();
    process.env.RECOVERY_ADDRESS = `0x${'3'.repeat(40)}`;
    process.env.HOLDER_A = `0x${'4'.repeat(40)}`;
    process.env.HOLDER_B = `0x${'5'.repeat(40)}`;
    const n = await connect();
    expect(n.local).toBe(false);
    expect(n.chain.id).toBe(84532);
    expect(n.operator).not.toBe(n.agent);
    process.env.AGENT_PRIVATE_KEY = process.env.OPERATOR_PRIVATE_KEY;
    await expect(connect()).rejects.toThrow('must be distinct');
    process.env.SOHEN_NETWORK = 'local';
    process.env.RPC_URL = 'https://public.invalid';
    await expect(connect()).rejects.toThrow('loopback');
    process.env.RPC_URL = server.url.toString();
    await expect(connect()).rejects.toThrow('does not match');
  } finally {
    server.stop(true);
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  }
});
