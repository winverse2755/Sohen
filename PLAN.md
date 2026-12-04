# Two-day build checklist · Tokenized note servicing agent

**Build window** Friday 4 and Saturday 5 December 2026. One builder, eight focused hours a day, Solidity and TypeScript. Reserve Sunday for submission problems. The official deadline is Sunday 6 December at 6:00 p.m. Lagos time (17:00 UTC). [ETHGlobal submission guide](https://ethglobal.com/events/agenticmarkets/info/details)

**Outcome** A paying-agent operator can open one interest payment, see who is owed what, check whether a remittance belongs to that payment, and approve a distribution. A separate agent wallet can request the distribution and is rejected on-chain if it attempts to approve it. The buyer hypothesis is an issuer's servicing desk or its outsourced paying agent.

## 1. Product decision

| Workflow | What the agent could decide | Two-day assessment |
|---|---|---|
| Issuance | Match an incoming subscription to an approved investor and prepare the correct mint. | Feasible. The most important upstream facts, investor status and cleared funds, would be fixtures. A clean subscription mostly demonstrates a form and a mint. |
| Post-issuance servicing | Resolve whether a remittance funds this coupon, gather evidence, propose payment or route a discrepancy to the operator. | Best choice. Same balances, different supporting evidence, different outcomes. The entitlement calculation and authority can be checked independently. |
| Investor exit | Compare issuer redemption with a firm bid under the investor's size, price and timing constraints. | Valuable later. Without a participating issuer or market maker, both competing terms would be simulated, weakening the main claim. |

**Existing system worth using.** Hedera Asset Tokenization Studio already supports bond issuance, holder snapshots and coupons. Its Mass Payout tooling addresses distribution. For an institution using that stack, first explore an integration that reviews exceptions before payments. Recreating the issuance platform adds little to this experiment. The event build below uses a minimal note on Base Sepolia to match ParticleCS's supported deployment and keep the test to one chain. Securitize is the real-world operating model. This prototype has no connection to its investor records or products. [Hedera ATS bond workflow](https://docs.tokenization-studio.hedera.com/ats/user-guides/creating-bond/) · [ATS and Mass Payout](https://docs.tokenization-studio.hedera.com/) · [Securitize's platform scope](https://investors.securitize.io/news/news-details/2024/Securitize-Launches-New-Fund-Administration-Services-and-Surges-Past-1B-in-On-chain-Issuances-10-31-2024/default.aspx)

## 2. Demo specification

- [ ] Model one fictional $100,000 corporate note. Issue 100 test units at $1,000 face value to two approved wallets in a 60/40 split. For the single coupon period the note owes $20 per unit, or $1,200 and $800. Use integer settlement-token units.
- [ ] Pin a record-date snapshot before opening the coupon. For the demo a one-time frozen register with transfers disabled is sufficient. The cash leg is a mock USD token. Label the note terms, holder records and remittance notices as fixtures. The testnet authorization, balances, payouts and receipts are live.
- [ ] Seed two cases. In both, the payout vault has $2,000. In case A the remittance reference and period match the coupon. In B a credible-looking advice refers to an earlier coupon, with no issuer-confirmed correction. Expected outcomes are request approval for A and hold B for clarification. Use the held case first so the same funded coupon can then settle once on corrected evidence.
- [ ] Give the TypeScript agent three read tools: retrieve the notice and any corrections, read coupon terms and record-date entitlements, and read vault funding and settlement status. The model chooses follow-up lookups and returns a scoped action, evidence references and an operator-facing reason. When evidence conflicts, let it produce a precise clarification request. Keep arithmetic, amounts, destinations and permissions deterministic.
- [ ] Configure a Bloxchain governed Account. The agent may request the fixed payout call. A separate operator holds approval authority. The payout vault accepts calls only from that Account, pays the frozen recipients and marks the coupon paid once. The agent has no general asset-transfer or admin permission. Bind the proposed case/evidence hash to the operator approval so a changed notice produces a new request.

## 3. Day 1 · contracts and sponsor integration (8 hours)

| Time | Build | Completion check |
|---|---|---|
| H1 | Start a fresh public repo. Set up Foundry, TypeScript, viem and two separately funded Base Sepolia signers. Install the latest public Bloxchain contracts and SDK, pin the versions, and read the official deployment catalog. | Both accounts can read the correct network. The repo contains the new project's first commit and dependency versions. |
| H2–3 | Deploy a governed Account using the official factory. Configure the request and approval roles. Exercise the sponsor's guarded call workflow first with a simple target. Configure any supported demo delay early. | An agent request succeeds. An agent attempt to approve fails under the sponsor's on-chain role check. Save explorer links. |
| H4–5 | Write the fixed-supply demo note and one-coupon payout vault. Use a standard mock ERC-20 for settlement cash. Store entitlements, restrict settlement to the governed Account, and make the payout atomic. | Local tests reproduce $1,200/$800, reject insufficient cash or a direct call, and prevent a repeat payout. |
| H6–7 | Deploy and seed the note and vault on Base Sepolia. Register the vault and specific payout function in the governed Account. Create the remittance fixtures. | Read back 60/40 ownership, $2,000 cash, the coupon ID and its unpaid status. |
| H8 | Run the full request, separate approval and payout on a rehearsal coupon/deployment. Retain the receipts and seed a fresh instance for the demo. | Balances reconcile exactly and there is an allowed call and a rejected role violation. |

## 4. Day 2 · agent, operator view and submission (8 hours)

| Time | Build | Completion check |
|---|---|---|
| H1–2 | Wire the model to the three read tools and a typed request-or-hold output. Validate evidence references. Map the permitted request to fixed contract calldata on the server. | Without changing code, changing just the notice changes the decision. A missing or contradictory reference creates a useful operator question. |
| H3–4 | Build one operator screen with coupon terms, holder entitlements, notice excerpts, funding, recommendation, and approval state. Connect the separate operator wallet. | An operator can see why the case is held, inspect a correction, approve a valid request, and open its explorer receipt. |
| H5 | Test the ambiguous notice, its correction, agent self-approval and a repeated settlement. Confirm outputs from a fresh instance. | Hold, valid settlement, a mined sponsor-enforced rejection, and duplicate prevention are reproducible. A client-side error alone does not demonstrate the partner requirement. |
| H6 | Finish the README with setup, roles, decision logic, contract addresses, explorer links and fixture boundaries. Add a one-command seed or replay script. | A reviewer can follow the evidence from the source notice to the payment. |
| H7 | Record a roughly three-minute demo. Start on the held coupon, show the agent reading the correction, then separate approval, payment and the rejected self-approval attempt on a pending request. | The recorded evidence shows both sponsor-required outcomes and the actual holder balances. |
| H8 | Complete the Bloxchain Builder Feedback Form with the repo URL. Note completion in the submission. Submit via the Hacker Dashboard with the repo, video and selected partner prize. | The dashboard confirms submission. Keep the final receipt or confirmation. |

**Scope cut if time slips.** Replace the custom operator screen with a single read-only case view, a CLI and a separate operator-signed command. Preserve the agent decision, governed Account, confirmed payout, rejected on-chain action and recording.

## 5. Event and prize requirements

- [ ] Select **Start Fresh / From Scratch** for a new build begun during the event. Use public libraries or starter kits. Keep incremental commits, acknowledge earlier KAVWA research, and keep prior project-specific code, designs and assets out of this submission. [Event rules](https://ethglobal.com/events/agenticmarkets/info/start) · [ETHGlobal rules on prior work](https://ethglobal.com/rules)
- [ ] Select **ParticleCS · Best Governed Agentic App with Bloxchain Protocol**. The pool is $1,750. Build with the latest public sponsor packages and official addresses on a supported network, deploy at least one governed Account, and show an allowed and a rejected action enforced on-chain. Submit a public repo with setup, architecture and explorer/transaction links, the 2–4 minute video, and the completed feedback form noted in the write-up. [Partner criteria and form link](https://ethglobal.com/events/agenticmarkets/prizes/particlecs) · [Network catalog](https://github.com/PracticalParticle/Bloxchain-Protocol/blob/main/official-deployed-addresses.json)
- [ ] Select **Finalist and Partner Prizes** if pursuing both. The judges assess technicality, originality, practicality, usability and wow factor. Show the same funded coupon first held, then safely settled when the documentary evidence changes. [Judging and submission guide](https://ethglobal.com/events/agenticmarkets/info/details)

**First commercial test.** Ask one paying agent for ten anonymized historical payment exceptions and a reviewer who knows the resolutions. Compare the agent's decisions with an exact-reference matching baseline. Record operator minutes per case, missing-evidence identifications and any incorrect release recommendations. That result is a better basis for pricing a per-issuance servicing pilot than applying a percentage to total TradFi AUM.

## Scaffold handoff · 4 December 2026

- Worktree: `Sohen` on `main` under `/Users/winverse/Documents/blockdev/Sohen`; public remote: https://github.com/winverse2755/Sohen. The signed-in account's profile name is "winverse"; the separate `winverse` GitHub login is another user.
- Scope completed: empty Foundry project, pinned `forge-std` submodule, pinned TypeScript/viem/Bloxchain packages with `bun.lock`, CI skeleton, secret-safe ignore rules, and empty directories for the planned components.
- Implementation status: no contracts, agent logic, operator UI, fixtures, signer setup, testnet transactions, or submission work has begun. The Day 1 and Day 2 completion boxes above remain open.
- Evidence: `bun install --frozen-lockfile`, `bun audit --audit-level=moderate`, and `git diff --check` succeeded. `forge fmt --check` and `forge build` exited successfully with no source files to process; these are setup checks, not behavior tests. An initial dependency audit found GHSA-37g9-w4hg-h9qr in the `ws` version brought by viem; the scaffold pins patched `ws` 8.23.1 via an override and the repeat audit found no vulnerabilities.
- Next action when authorized: begin Day 1 H1 by configuring two distinct Base Sepolia signers locally, confirming network reads, and checking the official Bloxchain deployment catalog before governed Account work. Never commit keys or claim a configured signer is funded without a balance read.
