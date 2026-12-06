import {
  type Address,
  type Chain,
  createPublicClient,
  createWalletClient,
  http,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia, foundry } from 'viem/chains';
import { address } from './schema.js';

export async function connect() {
  const url = new URL(process.env.RPC_URL ?? 'http://127.0.0.1:18545');
  const local = process.env.SOHEN_NETWORK !== 'base-sepolia';
  if (local && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    throw new Error('Local mode requires a loopback RPC.');
  const chain: Chain = local ? foundry : baseSepolia;
  const transport = http(url.toString(), { timeout: 15_000, retryCount: 0 });
  const client: PublicClient = createPublicClient({
    chain,
    transport,
    cacheTime: 0,
    pollingInterval: local ? 50 : 2000,
  });
  if ((await client.getChainId()) !== chain.id)
    throw new Error('RPC chain does not match the selected network.');
  const wallet = createWalletClient({ chain, transport });
  const unlocked = local ? await wallet.getAddresses() : [];
  const accountFor = (role: 'operator' | 'agent') => {
    if (local) {
      const account = unlocked[role === 'operator' ? 0 : 1];
      if (!account)
        throw new Error(
          'Anvil must expose separate operator and agent accounts.',
        );
      return account;
    }
    const key =
      process.env[
        role === 'operator' ? 'OPERATOR_PRIVATE_KEY' : 'AGENT_PRIVATE_KEY'
      ];
    if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key))
      throw new Error(`Configure ${role} testnet signer in local .env.`);
    return privateKeyToAccount(key as `0x${string}`);
  };
  const operatorClient = createWalletClient({
    account: accountFor('operator'),
    chain,
    transport,
  });
  const agentClient = createWalletClient({
    account: accountFor('agent'),
    chain,
    transport,
  });
  const operator = operatorClient.account.address;
  const agent = agentClient.account.address;
  const configuredAddress = (name: string, index: number): Address =>
    address.parse(local ? unlocked[index] : process.env[name]);
  const recovery = configuredAddress('RECOVERY_ADDRESS', 2);
  const holderA = configuredAddress('HOLDER_A', 3);
  const holderB = configuredAddress('HOLDER_B', 4);
  if (
    new Set([operator, agent, recovery].map((a) => a.toLowerCase())).size !== 3
  )
    throw new Error('Operator, agent and recovery must be distinct.');
  if (holderA.toLowerCase() === holderB.toLowerCase())
    throw new Error('Holders must be distinct.');
  return {
    client,
    chain,
    local,
    operator,
    agent,
    recovery,
    holderA,
    holderB,
    operatorWallet: operatorClient as WalletClient,
    agentWallet: agentClient as WalletClient,
  };
}
export type Network = Awaited<ReturnType<typeof connect>>;
