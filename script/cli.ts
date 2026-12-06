import { command } from '../agent/commands.js';
import { locked } from '../agent/store.js';

const [name = 'status', ...flags] = process.argv.slice(2);
try {
  const result = await locked(() => command(name, flags));
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  const message =
    error instanceof Error ? error.message.split('\n')[0] : 'Command failed.';
  process.stderr.write(`Sohen: ${message}\n`);
  process.exitCode = 1;
}
