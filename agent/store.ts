import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type Case,
  caseSchema,
  type Deployment,
  deploymentSchema,
} from './schema.js';

export const stateDir = () => process.env.SOHEN_STATE_DIR ?? '.sohen/state';

export async function readCase(): Promise<Case> {
  return caseSchema.parse(
    JSON.parse(await readFile(join(stateDir(), 'case.json'), 'utf8')),
  );
}

export async function readDeployment(): Promise<Deployment> {
  return deploymentSchema.parse(
    JSON.parse(await readFile(join(stateDir(), 'deployment.json'), 'utf8')),
  );
}

export async function writeJson(name: string, value: unknown) {
  await mkdir(stateDir(), { recursive: true, mode: 0o700 });
  const target = join(stateDir(), name);
  const temp = `${target}.${process.pid}.tmp`;
  const file = await open(temp, 'wx', 0o600);
  try {
    await file.writeFile(`${JSON.stringify(value, null, 2)}\n`);
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(temp, target);
}

export async function locked<T>(operation: () => Promise<T>): Promise<T> {
  await mkdir(stateDir(), { recursive: true, mode: 0o700 });
  const path = join(stateDir(), '.lock');
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(String(process.pid));
    return await operation();
  } finally {
    await file.close();
    await unlink(path);
  }
}
