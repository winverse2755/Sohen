import { encodeAbiParameters, hashTypedData, keccak256, toHex } from 'viem';
import type { Case, Decision, Deployment, Resolution } from './schema.js';

export const TOTAL = 2_000_000_000n;
export const AMOUNT_A = 1_200_000_000n;
export const AMOUNT_B = 800_000_000n;
export const PERIOD = '2026-Q4';
export const REFERENCE = 'SOHEN-Q4-001';
export const idHash = (value: string) => keccak256(toHex(value));

export const resolutionTypes = {
  Resolution: [
    { name: 'caseId', type: 'bytes32' },
    { name: 'version', type: 'uint256' },
    { name: 'cashReference', type: 'bytes32' },
    { name: 'couponId', type: 'bytes32' },
    { name: 'token', type: 'address' },
    { name: 'amount', type: 'uint256' },
    { name: 'registerHash', type: 'bytes32' },
    { name: 'evidenceHash', type: 'bytes32' },
    { name: 'expiry', type: 'uint256' },
  ],
} as const;

export function makeCase(): Case {
  return {
    id: 'case-001',
    notice: {
      reference: 'SOHEN-Q3-001',
      period: '2026-Q3',
      excerpt:
        'FICTIONAL: USD 2,000 remitted for the prior quarter. No correction approved.',
    },
  };
}

export function evidenceHash(c: Case) {
  return keccak256(
    encodeAbiParameters(
      [{ type: 'string' }, { type: 'string' }],
      [JSON.stringify(c.notice), JSON.stringify(c.correction ?? null)],
    ),
  );
}

export function evaluateCase(c: Case): Decision {
  const evidence = c.correction ?? c.notice;
  if (evidence.period !== PERIOD || evidence.reference !== REFERENCE) {
    return {
      action: 'hold',
      reason:
        'Remittance references the wrong coupon. Obtain a reviewer-approved correction for SOHEN-Q4-001.',
      evidence: ['notice'],
    };
  }
  if (!c.resolution)
    return {
      action: 'hold',
      reason: 'Corrected evidence needs reviewer approval.',
      evidence: ['correction'],
    };
  if (c.resolution.data.evidenceHash !== evidenceHash(c))
    return {
      action: 'hold',
      reason: 'Evidence changed after approval. Obtain new reviewer approval.',
      evidence: ['resolution'],
    };
  return {
    action: 'request',
    reason:
      'Matching correction and approved resolution; chain verification is required before requesting.',
    evidence: ['correction', 'resolution', 'vault'],
  };
}

export function typedResolution(d: Deployment, r: Resolution) {
  return {
    domain: {
      name: 'Sohen',
      version: '1',
      chainId: d.chainId,
      verifyingContract: d.vault,
    },
    types: resolutionTypes,
    primaryType: 'Resolution' as const,
    message: {
      ...r,
      version: BigInt(r.version),
      amount: BigInt(r.amount),
      expiry: BigInt(r.expiry),
    },
  };
}

export function resolutionDigest(d: Deployment, r: Resolution) {
  return hashTypedData(typedResolution(d, r));
}
