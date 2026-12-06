#!/usr/bin/env node
const fs = require('node:fs');
const solc = require('solc');

if (process.argv.includes('--version')) {
  process.stdout.write(
    `solc, the solidity compiler\nVersion: ${solc.version()}\n`,
  );
} else if (process.argv.includes('--standard-json')) {
  const input = fs.readFileSync(0, 'utf8');
  process.stdout.write(solc.compile(input));
} else {
  process.stderr.write('Only --version and --standard-json are supported.\n');
  process.exitCode = 1;
}
