import type { Address, Hex } from 'viem';
import { z } from 'zod';

export const hex = z
  .string()
  .regex(/^0x(?:[0-9a-fA-F]{2})*$/)
  .transform((value) => value as Hex);
export const hash = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/)
  .transform((value) => value as Hex);
export const address = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/)
  .transform((value) => value as Address);
export const integer = z.string().regex(/^(0|[1-9][0-9]*)$/);
export const noticeSchema = z
  .object({
    reference: z.string().min(1),
    period: z.string().min(1),
    excerpt: z.string().min(1).max(16000),
  })
  .strict();
export const resolutionSchema = z
  .object({
    caseId: hash,
    version: integer,
    cashReference: hash,
    couponId: hash,
    token: address,
    amount: integer,
    registerHash: hash,
    evidenceHash: hash,
    expiry: integer,
  })
  .strict();
export const receiptSchema = z
  .object({
    transactionHash: hash,
    blockHash: hash,
    blockNumber: integer,
    amountA: integer,
    amountB: integer,
  })
  .strict();
export const caseSchema = z
  .object({
    id: z.literal('case-001'),
    notice: noticeSchema,
    correction: noticeSchema.optional(),
    resolution: z
      .object({ data: resolutionSchema, signature: hex })
      .strict()
      .optional(),
    pending: z
      .object({ requestId: integer, transactionHash: hash.optional() })
      .strict()
      .optional(),
    broadcastIntent: z
      .object({ nonce: integer, calldataHash: hash })
      .strict()
      .optional(),
    receipt: receiptSchema.optional(),
  })
  .strict();
export type Case = z.infer<typeof caseSchema>;
export type Resolution = z.infer<typeof resolutionSchema>;

export const deploymentSchema = z
  .object({
    chainId: z.union([z.literal(31337), z.literal(84532)]),
    account: address,
    vault: address,
    token: address,
    operator: address,
    agent: address,
    recovery: address,
    holderA: address,
    holderB: address,
    couponId: hash,
    registerHash: hash,
    fromBlock: integer,
    guardDefinitions: address,
    roleDefinitions: address,
  })
  .strict();
export type Deployment = z.infer<typeof deploymentSchema>;

export const decisionSchema = z
  .object({
    action: z.enum(['hold', 'clarify', 'request']),
    reason: z.string().min(1).max(2000),
    evidence: z
      .array(z.enum(['notice', 'correction', 'resolution', 'vault']))
      .min(1)
      .max(4),
  })
  .strict();
export type Decision = z.infer<typeof decisionSchema>;
