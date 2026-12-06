import { TxStatus } from '@bloxchain/sdk';
import {
  encodeFunctionData,
  erc20Abi,
  type Hex,
  isAddressEqual,
  keccak256,
  parseAbi,
  verifyTypedData,
} from 'viem';
import {
  AMOUNT_A,
  AMOUNT_B,
  evaluateCase,
  evidenceHash,
  idHash,
  resolutionDigest,
  TOTAL,
  typedResolution,
} from './case.js';
import type { Network } from './network.js';
import type { Case, Deployment } from './schema.js';
import {
  guardFor,
  OPERATION,
  PAYOUT_SELECTOR,
  requireCompleted,
} from './sponsor.js';
import { writeJson } from './store.js';

export const vaultAbi = parseAbi([
  'function paid() view returns (bool)',
  'function REVIEWER() view returns (address)',
  'function COUPON_ID() view returns (bytes32)',
  'function REGISTER_HASH() view returns (bytes32)',
  'function settle((bytes32 caseId,uint256 version,bytes32 cashReference,bytes32 couponId,address token,uint256 amount,bytes32 registerHash,bytes32 evidenceHash,uint256 expiry) r, bytes signature)',
  'event Settled(bytes32 indexed caseId, bytes32 indexed couponId, bytes32 indexed cashReference, bytes32 resolutionHash, address token, address holderA, address holderB, uint256 amountA, uint256 amountB)',
]);

export async function balances(n: Network, d: Deployment) {
  const read = (owner: `0x${string}`) =>
    n.client.readContract({
      address: d.token,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [owner],
    });
  const [vault, holderA, holderB] = await Promise.all([
    read(d.vault),
    read(d.holderA),
    read(d.holderB),
  ]);
  return {
    vault: vault.toString(),
    holderA: holderA.toString(),
    holderB: holderB.toString(),
  };
}

export async function validateResolution(
  n: Network,
  d: Deployment,
  c: Case,
  allowExpired = false,
) {
  if (evaluateCase(c).action !== 'request' || !c.resolution)
    throw new Error('Case is not approved for a request.');
  const r = c.resolution.data;
  const now = (await n.client.getBlock()).timestamp;
  if (
    r.caseId !== idHash(c.id) ||
    r.version !== '1' ||
    r.cashReference !== idHash('cash-receipt-001') ||
    r.couponId !== d.couponId ||
    !isAddressEqual(r.token, d.token) ||
    BigInt(r.amount) !== TOTAL ||
    r.registerHash !== d.registerHash ||
    r.evidenceHash !== evidenceHash(c) ||
    (!allowExpired && BigInt(r.expiry) < now)
  ) {
    throw new Error(
      'Resolution does not match fixed coupon terms or is expired.',
    );
  }
  if (
    !(await verifyTypedData({
      ...typedResolution(d, r),
      address: d.operator,
      signature: c.resolution.signature,
    }))
  )
    throw new Error('Invalid reviewer signature.');
  const [reviewer, coupon, register] = await Promise.all([
    n.client.readContract({
      address: d.vault,
      abi: vaultAbi,
      functionName: 'REVIEWER',
    }),
    n.client.readContract({
      address: d.vault,
      abi: vaultAbi,
      functionName: 'COUPON_ID',
    }),
    n.client.readContract({
      address: d.vault,
      abi: vaultAbi,
      functionName: 'REGISTER_HASH',
    }),
  ]);
  if (
    !isAddressEqual(reviewer, d.operator) ||
    coupon !== r.couponId ||
    register !== r.registerHash
  )
    throw new Error('Deployment terms differ from the approved resolution.');
  return encodeFunctionData({
    abi: vaultAbi,
    functionName: 'settle',
    args: [typedResolution(d, r).message, c.resolution.signature],
  });
}

export async function recoverSettlement(
  n: Network,
  d: Deployment,
  c: Case,
): Promise<Case | null> {
  const logs = await n.client.getContractEvents({
    address: d.vault,
    abi: vaultAbi,
    eventName: 'Settled',
    fromBlock: BigInt(d.fromBlock),
    toBlock: 'latest',
    strict: true,
  });
  if (logs.length === 0) {
    if (c.receipt)
      throw new Error(
        'Stored receipt is not backed by a canonical settlement event.',
      );
    return null;
  }
  if (logs.length !== 1 || !c.resolution)
    throw new Error('Unexpected settlement history.');
  const event = logs[0];
  if (!event?.transactionHash || !event.blockHash || event.blockNumber === null)
    throw new Error('Incomplete settlement event.');
  const a = event.args;
  if (
    a.caseId !== idHash(c.id) ||
    a.couponId !== d.couponId ||
    a.cashReference !== c.resolution.data.cashReference ||
    a.resolutionHash !== resolutionDigest(d, c.resolution.data) ||
    !isAddressEqual(a.token, d.token) ||
    !isAddressEqual(a.holderA, d.holderA) ||
    !isAddressEqual(a.holderB, d.holderB) ||
    a.amountA !== AMOUNT_A ||
    a.amountB !== AMOUNT_B
  )
    throw new Error('Settlement event does not match this approved case.');
  const receipt = await n.client.getTransactionReceipt({
    hash: event.transactionHash,
  });
  const block = await n.client.getBlock({ blockNumber: event.blockNumber });
  const confirmations = n.local ? 1n : 3n;
  const head = await n.client.getBlockNumber();
  if (
    receipt.status !== 'success' ||
    receipt.blockHash !== event.blockHash ||
    block.hash !== event.blockHash ||
    head - event.blockNumber + 1n < confirmations
  )
    throw new Error(
      'Settlement is unconfirmed or noncanonical. Retry reconciliation later.',
    );
  const g = guardFor(n, d);
  const records = await g.getTransactionHistory(1n, 256n);
  const calldata = encodeFunctionData({
    abi: vaultAbi,
    functionName: 'settle',
    args: [
      typedResolution(d, c.resolution.data).message,
      c.resolution.signature,
    ],
  });
  const record = records.find(
    (r) =>
      isAddressEqual(r.params.target, d.vault) &&
      r.params.executionSelector === PAYOUT_SELECTOR &&
      r.params.executionParams === `0x${calldata.slice(10)}`,
  );
  if (!record) throw new Error('No sponsor request matches settlement.');
  requireCompleted(record.status);
  const b = await balances(n, d);
  if (
    BigInt(b.holderA) !== AMOUNT_A ||
    BigInt(b.holderB) !== AMOUNT_B ||
    b.vault !== '0'
  )
    throw new Error('Holder balances do not reconcile with the demo payout.');
  const updated = {
    ...c,
    receipt: {
      transactionHash: event.transactionHash,
      blockHash: event.blockHash,
      blockNumber: event.blockNumber.toString(),
      amountA: a.amountA.toString(),
      amountB: a.amountB.toString(),
    },
  };
  await writeJson('case.json', updated);
  return updated;
}

export async function recoverPending(
  n: Network,
  d: Deployment,
  c: Case,
): Promise<Case | null> {
  if (!c.resolution) return null;
  const calldata = await validateResolution(n, d, c, true);
  const params = `0x${calldata.slice(10)}`;
  const g = guardFor(n, d);
  const history = await g.getTransactionHistory(1n, 256n);
  const existing = history.filter(
    (r) =>
      isAddressEqual(r.params.target, d.vault) &&
      r.params.executionSelector === PAYOUT_SELECTOR &&
      isAddressEqual(r.params.requester, n.agent) &&
      r.params.operationType === OPERATION &&
      r.params.executionParams === params,
  );
  if (existing.length > 1)
    throw new Error(
      'Multiple matching requests require operator reconciliation.',
    );
  if (existing[0]) {
    if (existing[0].status !== TxStatus.PENDING)
      throw new Error(
        'Request is terminal without a verified settlement; operator review required.',
      );
    const updated = {
      ...c,
      pending: { ...c.pending, requestId: existing[0].txId.toString() },
    };
    await writeJson('case.json', updated);
    return updated;
  }
  if (c.pending || c.broadcastIntent)
    throw new Error('Uncertain request broadcast; reconcile before any retry.');
  return null;
}

export async function requestPayout(
  n: Network,
  d: Deployment,
  c: Case,
  skipWriteBack = false,
) {
  const settled = await recoverSettlement(n, d, c);
  if (settled) return { state: 'settled', case: settled };
  const pending = await recoverPending(n, d, c);
  if (pending) return { state: 'pending', case: pending };
  const calldata = await validateResolution(n, d, c);
  const params = `0x${calldata.slice(10)}` as Hex;
  const g = guardFor(n, d);
  if (BigInt((await balances(n, d)).vault) < TOTAL)
    throw new Error('Vault is underfunded.');
  const nonce = await n.client.getTransactionCount({
    address: n.agent,
    blockTag: 'pending',
  });
  const intent = {
    ...c,
    broadcastIntent: {
      nonce: String(nonce),
      calldataHash: keccak256(calldata),
    },
  };
  await writeJson('case.json', intent);
  const requestAbi = parseAbi([
    'function executeWithTimeLock(address,uint256,bytes4,bytes,uint256,bytes32) returns (uint256)',
  ]);
  const tx = await n.agentWallet.writeContract({
    address: d.account,
    abi: requestAbi,
    functionName: 'executeWithTimeLock',
    args: [d.vault, 0n, PAYOUT_SELECTOR, params, 1_000_000n, OPERATION],
    account: n.agentWallet.account,
    chain: n.chain,
    nonce,
  });
  const receipt = await n.client.waitForTransactionReceipt({ hash: tx });
  if (receipt.status !== 'success')
    throw new Error('Request transaction reverted.');
  const requests = await g.getPendingTransactions();
  const found = [];
  for (const id of requests) {
    const r = await g.getTransaction(id);
    if (
      r.params.executionParams === params &&
      isAddressEqual(r.params.target, d.vault)
    )
      found.push(id);
  }
  if (found.length !== 1 || found[0] === undefined)
    throw new Error('Request record could not be identified uniquely.');
  const updated = {
    ...intent,
    pending: { requestId: found[0].toString(), transactionHash: tx },
  };
  if (!skipWriteBack) await writeJson('case.json', updated);
  return { state: 'pending', case: updated };
}
