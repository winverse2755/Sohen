import { readFile } from 'node:fs/promises';
import type { Abi, Address, Hex } from 'viem';
import { z } from 'zod';

const links = z.record(
  z.string(),
  z.record(
    z.string(),
    z.array(z.object({ start: z.number(), length: z.number() })),
  ),
);
const artifactSchema = z.object({
  abi: z.array(z.unknown()),
  bytecode: z.union([z.string(), z.object({ object: z.string() })]),
  linkReferences: links.optional(),
});

export async function artifact(
  name: string,
  sponsor = false,
  libraries: Record<string, Address> = {},
) {
  const file = sponsor
    ? `node_modules/@bloxchain/contracts/artifacts/${name}.json`
    : `out/${name}.sol/${name}.json`;
  const data = artifactSchema.parse(JSON.parse(await readFile(file, 'utf8')));
  let bytecode =
    typeof data.bytecode === 'string' ? data.bytecode : data.bytecode.object;
  for (const contracts of Object.values(data.linkReferences ?? {})) {
    for (const [library, locations] of Object.entries(contracts)) {
      const addr = libraries[library];
      if (!addr) throw new Error(`Missing library ${library}`);
      for (const location of locations) {
        const start = location.start * 2 + (bytecode.startsWith('0x') ? 2 : 0);
        if (location.length !== 20)
          throw new Error('Unexpected library link width.');
        bytecode =
          bytecode.slice(0, start) + addr.slice(2) + bytecode.slice(start + 40);
      }
    }
  }
  if (!bytecode.startsWith('0x')) bytecode = `0x${bytecode}`;
  if (!/^0x[0-9a-fA-F]+$/.test(bytecode))
    throw new Error('Invalid or unlinked bytecode.');
  return { abi: data.abi as Abi, bytecode: bytecode as Hex };
}
