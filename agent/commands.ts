import { access } from 'node:fs/promises';
import { join } from 'node:path';
import accountAbi from '@bloxchain/contracts/abi/BasicAccount.abi.json' with {
  type: 'json',
};
import {
  GUARD_CONTROLLER_FUNCTION_SELECTORS as G,
  MetaTransactionSigner,
  metaTxDeadlineFor,
  TxAction,
  TxStatus,
} from '@bloxchain/sdk';
import type { Abi } from 'viem';
import { BaseError, ContractFunctionRevertedError, parseAbi } from 'viem';
import {
  AMOUNT_A,
  AMOUNT_B,
  evaluateCase,
  evidenceHash,
  idHash,
  makeCase,
  PERIOD,
  REFERENCE,
  TOTAL,
  typedResolution,
} from './case.js';
import { modelDecision } from './model.js';
import { connect, type Network } from './network.js';
import type { Case, Deployment, Resolution } from './schema.js';
import {
  balances,
  recoverPending,
  recoverSettlement,
  requestPayout,
  validateResolution,
  vaultAbi,
} from './settlement.js';
import {
  configure,
  deployContract,
  guardFor,
  provisionAccount,
  requireCompleted,
  signedApproval,
} from './sponsor.js';
import { readCase, readDeployment, stateDir, writeJson } from './store.js';

async function assertFresh() {
  try {
    await access(join(stateDir(), 'setup.started.json'));
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 'ENOENT'
    )
      return;
    throw error;
  }
  throw new Error(
    'This state directory was already seeded or setup was interrupted. Use a fresh SOHEN_STATE_DIR.',
  );
}

export async function seed(n: Network) {
  await assertFresh();
  for (const signer of [n.operator, n.agent]) {
    if ((await n.client.getBalance({ address: signer })) === 0n)
      throw new Error('Both test signers need gas funding.');
  }
  await writeJson('setup.started.json', {
    chainId: n.chain.id,
    operator: n.operator,
    agent: n.agent,
  });
  const fromBlock = (await n.client.getBlockNumber()).toString();
  const account = await provisionAccount(n);
  const token = await deployContract(n, 'MockUSD');
  const couponId = idHash(PERIOD);
  const vault = await deployContract(n, 'CouponVault', [
    account.account,
    token,
    n.operator,
    n.holderA,
    n.holderB,
    couponId,
  ]);
  const registerHash = await n.client.readContract({
    address: vault,
    abi: vaultAbi,
    functionName: 'REGISTER_HASH',
  });
  const d: Deployment = {
    ...account,
    chainId: n.chain.id === 31337 ? 31337 : 84532,
    operator: n.operator,
    agent: n.agent,
    recovery: n.recovery,
    holderA: n.holderA,
    holderB: n.holderB,
    token,
    vault,
    couponId,
    registerHash,
    fromBlock,
  };
  await writeJson('deployment.json', d);
  await configure(n, d);
  const mintAbi = parseAbi(['function mint(address,uint256)']);
  const tx = await n.operatorWallet.writeContract({
    address: token,
    abi: mintAbi,
    functionName: 'mint',
    args: [vault, TOTAL],
    account: n.operatorWallet.account,
    chain: n.chain,
  });
  if (
    (await n.client.waitForTransactionReceipt({ hash: tx })).status !==
    'success'
  )
    throw new Error('Vault funding failed.');
  await writeJson('case.json', makeCase());
  return {
    state: 'seeded',
    deployment: d,
    balances: await balances(n, d),
    fixture: true,
    network: n.local ? 'local Anvil' : 'Base Sepolia',
  };
}

function assertMutable(c: Case) {
  if (c.pending || c.broadcastIntent || c.receipt)
    throw new Error(
      'Case already has payment activity; evidence cannot be amended in this demo.',
    );
}

export async function correct(c: Case) {
  assertMutable(c);
  const updated: Case = {
    ...c,
    resolution: undefined,
    correction: {
      reference: REFERENCE,
      period: PERIOD,
      excerpt:
        'FICTIONAL correction: receipt cash-receipt-001, USD 2,000, belongs to 2026-Q4 coupon SOHEN-Q4-001. Requires reviewer approval.',
    },
  };
  await writeJson('case.json', updated);
  return { state: 'corrected-but-unapproved', case: updated };
}

export async function review(n: Network, d: Deployment, c: Case) {
  assertMutable(c);
  if (
    !c.correction ||
    c.correction.period !== PERIOD ||
    c.correction.reference !== REFERENCE
  )
    throw new Error('Reviewer must inspect a matching correction first.');
  const r: Resolution = {
    caseId: idHash(c.id),
    version: '1',
    cashReference: idHash('cash-receipt-001'),
    couponId: d.couponId,
    token: d.token,
    amount: TOTAL.toString(),
    registerHash: d.registerHash,
    evidenceHash: evidenceHash(c),
    expiry: ((await n.client.getBlock()).timestamp + 3600n).toString(),
  };
  const signature = await n.operatorWallet.signTypedData({
    ...typedResolution(d, r),
    account: n.operatorWallet.account,
  });
  const updated = { ...c, resolution: { data: r, signature } };
  await validateResolution(n, d, updated);
  await writeJson('case.json', updated);
  return { state: 'reviewer-approved', case: updated };
}

export async function request(
  n: Network,
  d: Deployment,
  c: Case,
  scripted: boolean,
  skipWriteBack: boolean,
) {
  if (scripted && !n.local)
    throw new Error(
      'Scripted decisions are allowed only on the local demo chain.',
    );
  const settled = await recoverSettlement(n, d, c);
  if (settled) return { state: 'settled', case: settled };
  const pending = await recoverPending(n, d, c);
  if (pending) return { state: 'pending', case: pending };
  const deterministic = evaluateCase(c);
  const snapshot = {
    couponId: d.couponId,
    registerHash: d.registerHash,
    token: d.token,
    holderA: d.holderA,
    holderB: d.holderB,
    amountA: AMOUNT_A.toString(),
    amountB: AMOUNT_B.toString(),
    paid: await n.client.readContract({
      address: d.vault,
      abi: vaultAbi,
      functionName: 'paid',
    }),
    balances: await balances(n, d),
  };
  const decision = scripted ? deterministic : await modelDecision(c, snapshot);
  await writeJson('decision.json', {
    ...decision,
    mode: scripted ? 'scripted fixture, no model call' : 'model',
    deterministic,
  });
  if (decision.action !== 'request' || deterministic.action !== 'request')
    return { state: 'held', decision, deterministic };
  return { ...(await requestPayout(n, d, c, skipWriteBack)), decision };
}

export async function rejectAgentApproval(n: Network, d: Deployment, c: Case) {
  if (!c.pending) throw new Error('No pending request.');
  const id = BigInt(c.pending.requestId);
  const g = guardFor(n, d);
  if ((await g.getTransaction(id)).status !== TxStatus.PENDING)
    throw new Error('Request must be pending for role rejection evidence.');
  const meta = await g.createMetaTxParams(
    d.account,
    G.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
    TxAction.SIGN_META_APPROVE,
    await metaTxDeadlineFor(n.client, 600n),
    0n,
    n.agent,
  );
  const signer = new MetaTransactionSigner(
    n.client,
    n.agentWallet,
    d.account,
    n.chain,
  );
  const unsigned = await signer.createUnsignedMetaTransactionForExisting(
    id,
    meta,
  );
  const signature = await n.agentWallet.signTypedData({
    ...(await signer.buildTypedData(unsigned)),
    account: n.agentWallet.account,
  });
  const signed = { ...unsigned, signature };
  try {
    await n.client.simulateContract({
      address: d.account,
      abi: accountAbi as Abi,
      functionName: 'approveTimeLockExecutionWithMetaTx',
      args: [signed],
      account: n.agent,
    });
    throw new Error('Agent unexpectedly has approval permission.');
  } catch (error) {
    const reverted =
      error instanceof BaseError
        ? error.walk((e) => e instanceof ContractFunctionRevertedError)
        : null;
    if (
      !(reverted instanceof ContractFunctionRevertedError) ||
      reverted.data?.errorName !== 'NoPermission'
    )
      throw error;
  }
  const tx = await n.agentWallet.writeContract({
    address: d.account,
    abi: accountAbi as Abi,
    functionName: 'approveTimeLockExecutionWithMetaTx',
    args: [signed],
    account: n.agentWallet.account,
    chain: n.chain,
    gas: 1_000_000n,
  });
  const receipt = await n.client.waitForTransactionReceipt({ hash: tx });
  if (
    receipt.status !== 'reverted' ||
    (await g.getTransaction(id)).status !== TxStatus.PENDING
  )
    throw new Error('Agent role rejection was not confirmed.');
  const result = {
    state: 'agent-approval-rejected',
    requestId: id.toString(),
    transactionHash: tx,
    status: receipt.status,
    reason:
      'NoPermission(agent) verified by simulation before the mined transaction',
  };
  await writeJson('rejection.json', result);
  return result;
}

export async function approve(
  n: Network,
  d: Deployment,
  c: Case,
  skipReceipt: boolean,
) {
  const recovered = await recoverSettlement(n, d, c);
  if (recovered) return { state: 'settled', case: recovered };
  const calldata = await validateResolution(n, d, c);
  if (!c.pending) throw new Error('No pending payout to approve.');
  const g = guardFor(n, d);
  const id = BigInt(c.pending.requestId);
  const record = await g.getTransaction(id);
  if (
    record.params.target.toLowerCase() !== d.vault.toLowerCase() ||
    record.params.executionParams !== `0x${calldata.slice(10)}` ||
    record.params.requester.toLowerCase() !== d.agent.toLowerCase()
  )
    throw new Error('Pending request differs from approved case.');
  const result = await g.approveTimeLockExecutionWithMetaTx(
    await signedApproval(n, d, id),
    { from: n.operatorWallet.account.address, gas: 2_000_000n },
  );
  await g.waitForTransactionAndAssertInner(result);
  requireCompleted((await g.getTransaction(id)).status);
  if (skipReceipt)
    return {
      state: 'paid-receipt-writeback-deliberately-skipped',
      transactionHash: result.hash,
    };
  const updated = await recoverSettlement(n, d, c);
  if (!updated) throw new Error('No matching vault settlement event.');
  return { state: 'settled', case: updated };
}

export async function command(name: string, flags: string[] = []) {
  const n = await connect();
  if (name === 'preflight') {
    return {
      state: 'configuration-checked',
      network: n.local ? 'local Anvil' : 'Base Sepolia',
      chainId: n.chain.id,
      operator: n.operator,
      agent: n.agent,
      recovery: n.recovery,
      operatorGasBalance: (
        await n.client.getBalance({ address: n.operator })
      ).toString(),
      agentGasBalance: (
        await n.client.getBalance({ address: n.agent })
      ).toString(),
      modelConfigured: Boolean(
        process.env.OPENAI_API_KEY &&
          process.env.MODEL_NAME &&
          process.env.MODEL_BASE_URL,
      ),
      note: 'Configuration read only; this does not verify a live payout or model response.',
    };
  }
  if (name === 'seed') return seed(n);
  const d = await readDeployment();
  if (
    d.chainId !== n.chain.id ||
    d.operator.toLowerCase() !== n.operator.toLowerCase() ||
    d.agent.toLowerCase() !== n.agent.toLowerCase()
  )
    throw new Error('Signer/network mismatch with deployment.');
  const c = await readCase();
  if (name === 'correct') return correct(c);
  if (name === 'review') return review(n, d, c);
  if (name === 'request')
    return request(
      n,
      d,
      c,
      flags.includes('--scripted'),
      flags.includes('--skip-writeback'),
    );
  if (name === 'reject') return rejectAgentApproval(n, d, c);
  if (name === 'approve')
    return approve(n, d, c, flags.includes('--skip-receipt'));
  if (name === 'recover')
    return {
      state: 'reconciled',
      case:
        (await recoverSettlement(n, d, c)) ??
        (await recoverPending(n, d, c)) ??
        c,
    };
  if (name === 'status')
    return {
      case: c,
      decision: evaluateCase(c),
      balances: await balances(n, d),
      deployment: d,
    };
  throw new Error(
    'Unknown command. Use preflight, seed, correct, review, request, reject, approve, recover, or status.',
  );
}
