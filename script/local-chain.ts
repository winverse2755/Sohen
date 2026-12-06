import { createServer } from 'node:net';

export async function localChain(options: { accounts?: number } = {}) {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Cannot allocate local RPC port.');
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  const child = Bun.spawn(
    [
      'anvil',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--hardfork',
      'osaka',
      '--silent',
      '--accounts',
      String(options.accounts ?? 10),
    ],
    { stdin: 'ignore', stdout: 'ignore', stderr: 'pipe' },
  );
  const url = `http://127.0.0.1:${port}`;
  try {
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        const result = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_chainId',
            params: [],
          }),
          signal: AbortSignal.timeout(500),
        });
        if (result.ok && (await result.json()).result === '0x7a69')
          return { child, url };
      } catch (error) {
        if (child.exitCode !== null)
          throw new Error('Anvil exited before becoming ready.', {
            cause: error,
          });
      }
      await Bun.sleep(100);
    }
    throw new Error('Anvil did not become ready within five seconds.');
  } catch (error) {
    child.kill();
    await child.exited;
    throw error;
  }
}
