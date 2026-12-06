import official from '@bloxchain/contracts/official-deployed-addresses.json' with {
  type: 'json',
};
import {
  BasicFactory,
  EngineBlox,
  encodeAddFunctionToRole,
  encodeAddTargetToWhitelist,
  encodeAddWallet,
  encodeCreateRole,
  encodeRegisterFunction,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as G,
  GUARD_CONTROLLER_OPERATION_TYPES as GO,
  GuardConfigActionType,
  GuardController,
  getOfficialAddress,
  getOfficialBasicMint,
  guardConfigBatchExecutionParams,
  MetaTransactionBuilder,
  MetaTransactionSigner,
  metaTxDeadlineFor,
  type OfficialAddressesFile,
  RUNTIME_RBAC_FUNCTION_SELECTORS as R,
  RUNTIME_RBAC_OPERATION_TYPES as RO,
  RoleConfigActionType,
  RuntimeRBAC,
  resolveOfficialNetwork,
  roleConfigBatchExecutionParams,
  TxAction,
  TxStatus,
} from '@bloxchain/sdk';
import { type Address, type Hex, toFunctionSelector } from 'viem';
import { z } from 'zod';
import { artifact } from './artifacts.js';
import { idHash } from './case.js';
import type { Network } from './network.js';
import type { Deployment } from './schema.js';

export const PAYOUT_SIGNATURE =
  'settle((bytes32,uint256,bytes32,bytes32,address,uint256,bytes32,bytes32,uint256),bytes)';
export const PAYOUT_SELECTOR = toFunctionSelector(PAYOUT_SIGNATURE);
export const OPERATION = idHash('SOHEN_PAYOUT');
const ROLE = idHash('SOHEN_AGENT');
export const guardFor = (
  n: Network,
  d: Pick<Deployment, 'account'>,
  role: 'operator' | 'agent' = 'operator',
) =>
  new GuardController(
    n.client,
    role === 'operator' ? n.operatorWallet : n.agentWallet,
    d.account,
    n.chain,
  );

export async function deployContract(
  n: Network,
  name: string,
  args: readonly unknown[] = [],
  sponsor = false,
  libraries: Record<string, Address> = {},
) {
  const a = await artifact(name, sponsor, libraries);
  const tx = await n.operatorWallet.deployContract({
    ...a,
    args,
    account: n.operatorWallet.account,
    chain: n.chain,
  });
  const receipt = await n.client.waitForTransactionReceipt({ hash: tx });
  if (receipt.status !== 'success' || !receipt.contractAddress)
    throw new Error(`Deployment failed: ${name}`);
  return receipt.contractAddress;
}

export async function provisionAccount(n: Network) {
  const libraries: Record<string, Address> = {};
  let factory: Address;
  if (n.local) {
    for (const name of [
      'EngineBlox',
      'SecureOwnableDefinitions',
      'RuntimeRBACDefinitions',
      'GuardControllerDefinitions',
    ]) {
      libraries[name] = await deployContract(n, name, [], true);
    }
    const implementation = await deployContract(
      n,
      'BasicAccount',
      [],
      true,
      libraries,
    );
    factory = await deployContract(n, 'BasicFactory', [implementation], true);
  } else {
    const network = resolveOfficialNetwork(
      official as OfficialAddressesFile,
      n.chain.id,
    );
    factory = getOfficialBasicMint(network).factory;
    libraries.GuardControllerDefinitions = getOfficialAddress(
      network,
      'GuardControllerDefinitions',
    );
    libraries.RuntimeRBACDefinitions = getOfficialAddress(
      network,
      'RuntimeRBACDefinitions',
    );
    if (!(await n.client.getCode({ address: factory })))
      throw new Error('No factory code at catalog address.');
  }
  const f = new BasicFactory(n.client, n.operatorWallet, factory, n.chain);
  const result = await f.cloneBlox(
    {
      initialOwner: n.operator,
      broadcaster: n.operator,
      recovery: n.recovery,
      timeLockPeriodSec: 86400n,
    },
    { from: n.operatorWallet.account.address, gas: 16777216n },
  );
  const receipt = await result.wait();
  const account = f.cloneAddressFromReceipt(receipt);
  if (receipt.status !== 'success' || !account)
    throw new Error('Account mint failed.');
  const guardDefinitions = libraries.GuardControllerDefinitions;
  const roleDefinitions = libraries.RuntimeRBACDefinitions;
  if (!guardDefinitions || !roleDefinitions)
    throw new Error('Definition libraries not resolved.');
  return { account, guardDefinitions, roleDefinitions };
}

export async function configure(n: Network, d: Deployment) {
  const g = guardFor(n, d);
  const signer = new MetaTransactionSigner(
    n.client,
    n.operatorWallet,
    d.account,
    n.chain,
  );
  const signedConfig = async (
    handler: Hex,
    selector: Hex,
    operation: Hex,
    params: Hex,
  ) => {
    const meta = await g.createMetaTxParams(
      d.account,
      handler,
      TxAction.SIGN_META_REQUEST_AND_APPROVE,
      await metaTxDeadlineFor(n.client, 600n),
      0n,
      n.operator,
    );
    const unsigned = await signer.createUnsignedMetaTransactionForNew(
      MetaTransactionBuilder.createTxParams(
        n.operator,
        d.account,
        0n,
        5_000_000n,
        operation,
        selector,
        params,
      ),
      meta,
    );
    return signer.signMetaTransactionWithWallet(unsigned);
  };
  const guardParams = guardConfigBatchExecutionParams(
    n.client,
    d.guardDefinitions,
    [
      {
        actionType: GuardConfigActionType.REGISTER_FUNCTION,
        data: encodeRegisterFunction(
          n.client,
          d.guardDefinitions,
          PAYOUT_SIGNATURE,
          'SOHEN_PAYOUT',
          [
            TxAction.EXECUTE_TIME_DELAY_REQUEST,
            TxAction.SIGN_META_APPROVE,
            TxAction.EXECUTE_META_APPROVE,
          ],
        ),
      },
      {
        actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
        data: encodeAddTargetToWhitelist(
          n.client,
          d.guardDefinitions,
          PAYOUT_SELECTOR,
          d.vault,
        ),
      },
    ],
  );
  const signedGuard = await signedConfig(
    G.GUARD_CONFIG_BATCH_META_SELECTOR,
    G.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR,
    GO.CONTROLLER_CONFIG_BATCH,
    guardParams,
  );
  await g.waitForTransactionAndAssertInner(
    await g.guardConfigBatchRequestAndApprove(signedGuard, {
      from: n.operatorWallet.account.address,
      gas: 7_000_000n,
    }),
  );
  const grant = (roleHash: Hex, functionSelector: Hex, bitmap: number) => ({
    actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
    data: encodeAddFunctionToRole(n.client, d.roleDefinitions, roleHash, {
      functionSelector,
      grantedActionsBitmap: bitmap,
      handlerForSelectors: [functionSelector],
    }),
  });
  const roleParams = roleConfigBatchExecutionParams(
    n.client,
    d.roleDefinitions,
    [
      {
        actionType: RoleConfigActionType.CREATE_ROLE,
        data: encodeCreateRole(n.client, d.roleDefinitions, 'SOHEN_AGENT', 1n),
      },
      {
        actionType: RoleConfigActionType.ADD_WALLET,
        data: encodeAddWallet(n.client, d.roleDefinitions, ROLE, n.agent),
      },
      grant(ROLE, PAYOUT_SELECTOR, 1),
      grant(ROLE, G.EXECUTE_WITH_TIMELOCK_SELECTOR, 1),
      grant(EngineBlox.OWNER_ROLE, PAYOUT_SELECTOR, 16),
      grant(EngineBlox.BROADCASTER_ROLE, PAYOUT_SELECTOR, 128),
    ],
  );
  const signedRole = await signedConfig(
    R.ROLE_CONFIG_BATCH_META_SELECTOR,
    R.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR,
    RO.ROLE_CONFIG_BATCH,
    roleParams,
  );
  const rbac = new RuntimeRBAC(n.client, n.operatorWallet, d.account, n.chain);
  await rbac.waitForTransactionAndAssertInner(
    await rbac.roleConfigBatchRequestAndApprove(signedRole, {
      from: n.operatorWallet.account.address,
      gas: 7_000_000n,
    }),
  );
  if (
    !(await g.getFunctionWhitelistTargets(PAYOUT_SELECTOR)).some(
      (a) => a.toLowerCase() === d.vault.toLowerCase(),
    )
  )
    throw new Error('Vault allowlist read-back failed.');
  const permissionSchema = z.array(
    z.object({
      functionSelector: z.string(),
      grantedActionsBitmap: z.number(),
    }),
  );
  const agentRoles = await g.getWalletRoles(n.agent);
  if (agentRoles.length !== 1 || agentRoles[0] !== ROLE)
    throw new Error('Agent has unexpected roles.');
  const agentPermissions = permissionSchema.parse(
    await g.getActiveRolePermissions(ROLE),
  );
  if (
    agentPermissions.length !== 2 ||
    agentPermissions.some(
      (p) =>
        p.grantedActionsBitmap !== 1 ||
        ![PAYOUT_SELECTOR, G.EXECUTE_WITH_TIMELOCK_SELECTOR].includes(
          p.functionSelector as Hex,
        ),
    )
  )
    throw new Error('Agent request permissions differ from the fixed policy.');
  for (const [role, bitmap] of [
    [EngineBlox.OWNER_ROLE, 16],
    [EngineBlox.BROADCASTER_ROLE, 128],
  ] as const) {
    const permissions = permissionSchema.parse(
      await g.getActiveRolePermissions(role),
    );
    for (const selector of [
      PAYOUT_SELECTOR,
      G.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
    ]) {
      if (
        !permissions.some(
          (p) =>
            p.functionSelector === selector &&
            (p.grantedActionsBitmap & bitmap) === bitmap,
        )
      )
        throw new Error('Operator approval permission read-back failed.');
    }
  }
}

export async function signedApproval(n: Network, d: Deployment, id: bigint) {
  const g = guardFor(n, d);
  const meta = await g.createMetaTxParams(
    d.account,
    G.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR,
    TxAction.SIGN_META_APPROVE,
    await metaTxDeadlineFor(n.client, 600n),
    0n,
    n.operator,
  );
  const signer = new MetaTransactionSigner(
    n.client,
    n.operatorWallet,
    d.account,
    n.chain,
  );
  return signer.signMetaTransactionWithWallet(
    await signer.createUnsignedMetaTransactionForExisting(id, meta),
  );
}

export function requireCompleted(status: number) {
  if (status !== TxStatus.COMPLETED)
    throw new Error('Sponsor inner execution did not complete.');
}
