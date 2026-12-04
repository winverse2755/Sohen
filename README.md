# Sohen

Sohen is a planned demo of a tokenized note servicing agent. A paying-agent operator will review evidence for one fictional coupon payment, then separately approve a governed payout. The agent will be able to request that payout, but its wallet must be rejected if it tries to approve its own request.

This repository currently contains **scaffolding only**. It has no note or vault contracts, agent logic, operator screen, funded wallets, testnet deployment, or working payment flow.

## Planned demo

- One fictional $100,000 note: 100 units at $1,000 face value, held 60/40 by two approved wallets.
- One $20-per-unit coupon, giving entitlements of $1,200 and $800 in integer mock USD token units.
- A frozen record-date register and a $2,000 payout vault.
- An initially ambiguous remittance notice that causes a hold, followed by corrected evidence that permits an agent request and separate operator approval.
- A Bloxchain governed Account on Base Sepolia that restricts the agent to the fixed payout call and enforces the separate approval role on-chain.

Note terms, holder records, remittance notices, and corrections will be **fixtures**. Any later testnet authorization, balances, payouts, and receipts must be verified live before being described as such.

The authoritative build checklist and current handoff are in [PLAN.md](PLAN.md). The workflow is designed around the [Bloxchain official deployment catalog](https://github.com/PracticalParticle/Bloxchain-Protocol/blob/main/official-deployed-addresses.json); no addresses or deployment claims are recorded yet.

## Scaffold layout

| Path | Intended use |
| --- | --- |
| `src/`, `test/`, `script/` | Foundry contracts, tests, and deployment scripts |
| `agent/` | TypeScript read tools and decision orchestration |
| `operator/` | Operator review screen |
| `fixtures/` | Fictional note and remittance evidence |
| `docs/` | Architecture and later testnet receipts |

## Local setup

Requires Foundry, Bun 1.3.x, and Node.js 22.x. No wallet or RPC credentials are needed to inspect this scaffold.

```sh
git submodule update --init --recursive
bun install --frozen-lockfile
forge fmt --check
forge build
```

When implementation begins, use two distinct Base Sepolia signers for agent request and operator approval. Keep private keys and RPC credentials in a local `.env` file that is never committed.

## Prior work

The problem framing benefited from earlier KAVWA research. This is a fresh project; prior project-specific code, designs, and assets are not included.
