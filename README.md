# Sohen

Sohen takes a fictional approved cash exception to a fixed coupon payout and returns the settlement receipt to the original case. The CLI preserves separate agent-request and operator-approval authority through the actual Bloxchain Protocol.

**Implemented and verified locally:** signed case resolution, deterministic payout construction, Bloxchain Account setup and roles, mined agent self-approval rejection, atomic $1,200/$800 mock USD settlement, recovery of pending requests and missing receipts. The one-command replay uses scripted decisions, not a model. A real tool-calling model adapter is implemented and tested with provider fixtures; a live model call and Base Sepolia payout have not been verified. See [PLAN.md](PLAN.md) for acceptance evidence and remaining work.

## Run the complete local replay

Requires Node.js 22.x, Bun 1.3.9, and Foundry 1.5.0 (`forge` and `anvil` on PATH).

```sh
git submodule update --init --recursive
bun install --frozen-lockfile
bun run demo
```

The command builds the contracts, starts a private loopback Anvil chain, seeds a fresh state directory, runs the flow below, saves evidence under `.sohen/replay-*/`, then stops its own chain. No API key or testnet funds are needed. Those saved hashes refer only to the stopped local chain. A recorded local run is summarized in [docs/local-evidence.json](docs/local-evidence.json).

```text
wrong-period notice             -> HOLD
corrected but unsigned notice   -> HOLD
reviewer-signed resolution      -> REQUEST
missed request write-back       -> recover same pending request
agent self-approval attempt      -> mined NoPermission rejection
separate operator approval      -> $1,200 / $800 atomic payout
missed settlement write-back    -> recover receipt from event
repeat job                      -> same receipt, no new payout
```

## Run separate role commands

For an inspectable local chain, start this in another terminal:

```sh
anvil --host 127.0.0.1 --port 18545 --hardfork osaka --silent
```

Then run commands individually. Local mode uses Anvil's unlocked test accounts; it stores no private keys. Never use those accounts on a public network.

```sh
bun run cli preflight
bun run cli seed
bun run cli request --scripted
bun run cli correct
bun run cli request --scripted
bun run cli review
bun run cli request --scripted --skip-writeback
bun run cli recover
bun run cli reject
bun run cli approve --skip-receipt
bun run cli recover
bun run cli status
bun run cli request --scripted
```

`review` signs the business resolution with the operator acting as demo reviewer. `approve` signs the Bloxchain approval of the exact existing request and submits it with the operator wallet. The agent wallet has request permission only. Its self-signed approval attempt uses the same meta-approval handler as the operator, and is deliberately broadcast with a gas limit so a real reverted receipt is retained.

Each state directory can be seeded once. For a new instance, select a fresh `SOHEN_STATE_DIR`; do not reuse a directory containing a partial setup. Commands lock the directory and replace JSON files atomically. If a process is killed, a `.lock` may remain: verify no Sohen command is running before manually removing that specific lock. An uncertain broadcast is held for manual reconciliation, never blindly retried. One account's first 256 records are the bounded demo history; this is not a general account indexer.

## Real agent and Base Sepolia

Copy [.env.example](.env.example) to a local `.env` and configure it there. Never put keys in chat, command arguments, tracked files or logs.

- Select an HTTPS model API base URL explicitly with `MODEL_BASE_URL`, the provider's model with `MODEL_NAME`, and **that same provider's** key with `OPENAI_API_KEY`. No provider is selected by default. The API must support OpenAI-compatible chat completions and function tools. A missing configuration holds the case.
- Use `bun run cli request` without `--scripted` to invoke the model. It can read case evidence, the signed resolution and the fixed vault snapshot. Only deterministic code validates the signature and constructs calldata. Model output cannot sign, approve, select recipients or select amounts.
- For Base Sepolia set `SOHEN_NETWORK=base-sepolia`, its RPC URL, distinct funded `OPERATOR_PRIVATE_KEY` and `AGENT_PRIVATE_KEY`, a separate controlled `RECOVERY_ADDRESS`, and two distinct recipient addresses (`HOLDER_A`, `HOLDER_B`). Start with `preflight`, then use the same commands. `--scripted` is refused on testnet. `seed` mints through the factory from the installed official deployment catalog and deploys the demo cash/vault; it spends test ETH.
- Testnet receipt recovery requires three block confirmations. A successful payout can precede receipt write-back while confirmations accumulate; run `recover` again. This threshold is a demo policy, not irreversible finality.

The local replay deploys the published Bloxchain 2.0.0 artifacts, including linked EngineBlox and definition libraries, and clones BasicAccount through its factory. On testnet, the official factory and definition addresses are used. Direct delayed approval waits for the Account timelock; the protocol's signed approval of an existing request intentionally does not. Sign and submit permissions must be in separate roles; in this demo both roles belong to the operator, while the agent has neither. Source and local behavior do not establish compatibility with the hosted deployment.

## Boundaries

The note is a frozen fictional register in the vault, not a transferable security: 100 units at $1,000 face, held 60/40, one $20-per-unit coupon. Mock USD has six decimals and permissionless minting, with no monetary value. The note terms, notices, corrections, holder identities and reviewer authorization are fixtures. There is no Duco, Securitize, bank, or investor-record integration.

The EIP-712 reviewer signature binds case/version, cash reference, coupon, token, amount, register hash, evidence hash and expiry to the chain and vault. Evidence hashing commits to the JSON notice and correction in their schema field order. The fixed recipients and amounts are enforced in the vault. Case, cash receipt and coupon reuse protection applies to this one vault, not across deployments. Evidence amendments after request creation are unsupported; signatures expire after one hour. Documents never grant authority.

Successful settlement requires a `COMPLETED` sponsor record, a matching vault event, canonical successful receipt and exact holder balances. The tests also demonstrate a caught inner payout failure with a successful outer transaction: it must never close the case. Receipt recovery remains available after a resolution's expiry; new requests and approvals do not.

## Checks and layout

```sh
bun run check
bun run coverage
bun audit --audit-level=moderate
```

Foundry uses the exact npm `solc` 0.8.35 compiler through [script/solc.cjs](script/solc.cjs); the initial native compiler download failed checksum validation, so it was not trusted. The npm compiler is pinned in the lockfile. Own contracts target Cancun; the published sponsor artifacts target Osaka, so the local chain uses Osaka.

| Path | Purpose |
| --- | --- |
| [src/CouponVault.sol](src/CouponVault.sol) | Signed, fixed, atomic coupon settlement |
| [agent](agent) | Case schema, model read tools, sponsor workflow and reconciliation |
| [script/cli.ts](script/cli.ts) | Separate role commands |
| [script/demo.ts](script/demo.ts) | Isolated local replay |
| [test](test) | Solidity invariants and real Account fault/recovery integration |
| [PLAN.md](PLAN.md) | Authoritative scope, acceptance status, review and handoff |

The problem framing benefited from earlier KAVWA research. This project contains fresh implementation and public dependencies, with no earlier project-specific code, designs or assets. OpenZeppelin is MIT licensed; Bloxchain contracts and SDK are MPL-2.0. Their upstream license notices remain in the installed packages.
