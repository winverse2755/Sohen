# Minimum CLI demo · From approved cash exception to tokenized-note payout

**Build window** Sunday 6 December 2026. Budget at most eight focused build hours, including a 30-minute sponsor feasibility gate, and reserve two hours for recording, feedback form and submission. The recorded event deadline is 6:00 p.m. Lagos time (17:00 UTC). Recalculate the budget at the actual start; these allocations are estimates, not evidence that the build will finish. Stop feature work at 4:00 p.m. Lagos time to preserve the submission reserve. The listed cuts are already reflected in the minimum scope and cannot be counted again to recover overruns; if the remaining time is shorter than the build estimate, explicitly report schedule risk or a partial result. The former two-day schedule is superseded. [ETHGlobal submission guide](https://ethglobal.com/events/agenticmarkets/info/details)

**Current status** Implementation authorized by the user on 6 December. Minimum CLI flow is implemented and runtime verified on local Anvil using actual published Bloxchain contracts. Base Sepolia settlement and a live model call remain blocked by missing local signer/provider configuration. No deployment, submission or runtime success is implied by the earlier scaffold evidence.

**Outcome** A paying agent can take one resolved cash discrepancy from its reconciliation system to the correct coupon on a tokenized corporate note, then see proof of settlement in the original case. The commercial hypothesis is that an operator currently re-enters or manually verifies these details across systems. The demo tests the handoff with a simulated case system and a live testnet settlement.

## 1. Product decision

| Workflow | What the agent could decide | Two-day assessment |
|---|---|---|
| Issuance | Match an incoming subscription to an approved investor and prepare the correct mint. | Feasible. The most important upstream facts, investor status and cleared funds, would be fixtures. A clean subscription mostly demonstrates a form and a mint. |
| Post-issuance servicing | Resolve whether a remittance funds this coupon, gather evidence, propose payment or route a discrepancy to the operator. | Best choice. Same balances, different supporting evidence, different outcomes. The entitlement calculation and authority can be checked independently. |
| Investor exit | Compare issuer redemption with a firm bid under the investor's size, price and timing constraints. | Valuable later. Without a participating issuer or market maker, both competing terms would be simulated, weakening the main claim. |

**Existing system worth using.** Hedera Asset Tokenization Studio already supports bond issuance, holder snapshots and coupons. Its Mass Payout tooling addresses distribution. For an institution using that stack, first explore an integration that carries approved exceptions into settlement and returns the receipts. Recreating the issuance platform adds little to this experiment. The event build below uses a minimal note on Base Sepolia to match ParticleCS's supported deployment and keep the test to one chain. Securitize is the real-world operating model. This prototype has no connection to its investor records or products. [Hedera ATS bond workflow](https://docs.tokenization-studio.hedera.com/ats/user-guides/creating-bond/) · [ATS and Mass Payout](https://docs.tokenization-studio.hedera.com/) · [Securitize's platform scope](https://investors.securitize.io/news/news-details/2024/Securitize-Launches-New-Fund-Administration-Services-and-Surges-Past-1B-in-On-chain-Issuances-10-31-2024/default.aspx)

## 2. Minimum complete CLI demo

One local JSON-backed case adapter, one fictional note, one coupon, one frozen register, one payout vault, one mock USD token and one Bloxchain governed Account. Represent the note terms and immutable 60/40 holder register directly in the vault; a separate transferable note token is outside this minimum. The 100 units represent $100,000 face value. The single $20-per-unit coupon pays $1,200 and $800 in integer token units from a $2,000 vault.

### Retain, ranked by importance

| Rank | Required element | Minimum form and purpose |
|---|---|---|
| 1 | Approved-case handoff | Successive states of one case: wrong-period notice, corrected but unsigned notice, then reviewer-approved resolution. Corrected evidence alone must not authorize payment. |
| 2 | Separate approval | Distinct agent and operator signers. Agent requests only the fixed payout; operator reviews and approves the exact request. Capture mined sponsor-enforced agent self-approval rejection while it is pending. |
| 3 | Atomic, exact settlement | Only the governed Account can call the vault. Pay both frozen holders and consume case, cash receipt and coupon together; any failure reverts the entire settlement. |
| 4 | Signed payment identity | EIP-712 reviewer signature binds case ID, resolution version, unique cash receipt reference, coupon ID, token, amount, frozen register hash and expiry, with chain and vault in the domain. |
| 5 | Receipt recovery | Skip one receipt write-back after a confirmed payout. A rerun verifies the existing settlement event, restores the case receipt and sends no new payout. |
| 6 | Small real agent | One model with bounded read tools for case evidence/resolution, note/register/vault state and settlement lookup; typed hold, clarify or request output with validated references. Deterministic code builds fixed calldata. |
| 7 | Reproducible evidence | One seed command, separate role-specific CLI commands, concise setup documentation and explorer links. Documents are fixtures; live claims require transaction and balance evidence. |

The same human may act as reviewer and operator using the operator signer; those are separate signing steps. The agent signer has neither review nor approval authority, arbitrary transfer permission nor administration permission. Documents stay in the adapter; identifiers and hashes go on-chain. One resolution version is supported; amendment and revocation administration are deferred and this limitation must be stated.

### Concrete execution and recovery boundaries

- Preferred sponsor path to validate: agent calls `executeWithTimeLock` to create a pending request; operator signs approval of that existing record; an authorized submitter calls `approveTimeLockExecutionWithMetaTx`. Installed contracts 2.0.0 and the published [EngineBlox source](https://github.com/PracticalParticle/Bloxchain-Protocol/blob/main/contracts/core/lib/EngineBlox.sol) explicitly permit signed approval without waiting for `releaseTime`. Direct `approveTimeLockExecution` still waits. This is a protocol-supported approval path; deployment compatibility remains unverified.
- Grant the agent only `EXECUTE_TIME_DELAY_REQUEST` for the fixed vault selector and its request handler. Operator grants use `SIGN_META_APPROVE` (bitmap 16) in OWNER_ROLE and `EXECUTE_META_APPROVE` (bitmap 128) in BROADCASTER_ROLE for the payout selector; built-in grants cover the existing-request approval handler. Never combine these actions into bitmap 144 in one role: runtime configuration rejects it with `ConflictingMetaTxPermissions`. One operator wallet holding both roles signed and submitted successfully locally; hosted compatibility remains unverified. Neither approval action is granted to the agent. Do not substitute the one-shot request-and-approve path, which removes the separate pending request. Read back function registration, target allowlist and handler/action grants after configuration.
- Account initialization also needs a distinct controlled recovery address. Keep it outside the agent's control; record whether setup needs additional funded submitters. The reviewer signature over the business resolution and the operator's sponsor approval signature are different signatures and must not be interchanged.
- Use a standard six-decimal mock USD token: coupon total 2,000,000,000 base units, holder amounts 1,200,000,000 and 800,000,000. Fix recipient addresses, note terms, token, reviewer and register hash at initialization. Validate the signed coupon, amount, token and register against stored terms, not merely against the recovered signer. Define one canonical case/reference encoding shared by fixtures, signatures and events.
- Run one CLI process at a time with a per-case lock and atomic JSON replacement. Before requesting, reconcile the case against settlement events and any existing pending request. Persist request transaction hash and sponsor request ID; recover them from account events if a process dies before writing them. A pending or uncertain broadcast is resumed/reconciled, never blindly resubmitted. Failed or cancelled sponsor records require an explicit operator retry decision.
- A successful outer receipt is insufficient: require the sponsor's inner record to be `COMPLETED`, a matching vault settlement event and exact holder balance changes. Configuration batches also require inner-success checks and permission read-back. See the [official SDK walkthrough](https://docs.bloxchain.app/get-started/sdk-first-governed-action).
- Receipt recovery queries the configured chain and vault from its deployment block, checks the canonical block/receipt and a documented confirmation threshold, then writes the event's case/resolution/cash reference, coupon, token, recipients, amounts and transaction hash. RPC errors or uncertain chain state keep the case unresolved. This demo's confirmation policy must not be described as irreversible finality.
- Fix the real model/provider and confirm credentials locally during setup. Bound tool calls and reject invalid output; model unavailability holds the case. Require an explicit HTTPS `MODEL_BASE_URL` and a matching provider key; no provider is selected by default. Case documents are untrusted evidence and cannot change permissions, tools or payout fields.

### Recorded demonstration

1. Display the funded vault and wrong-period notice. Agent holds and identifies the discrepancy; no payout request exists.
2. Display the corrected notice without a reviewer signature. Agent still holds.
3. Sign the resolution as the demo reviewer. Agent checks its evidence and current settlement state, then requests the fixed payout.
4. Attempt approval with the agent signer and retain the mined rejection. Show the separate operator approving that same valid request and the successful payout.
5. Deliberately omit receipt write-back. Rerun the job, restore the case receipt from verified settlement evidence and show unchanged holder balances and one successful payout.

## 3. Sponsor feasibility gate · first 30 minutes

**Purpose:** establish whether the complete governed path can finish within the remaining window before spending the build on business logic. Current sponsor documentation reviewed during scoping describes a one-to-ninety-day BasicAccount timelock; this is a scheduling risk, not proof that every required action must wait a day. Source review has identified existing-request meta-approval as the candidate immediate path described above. Verify its signer/submitter roles and exact operation semantics against the selected published packages and supported deployment. [Official Bloxchain documentation](https://github.com/PracticalParticle/Bloxchain-Protocol#quick-start) · [Deployment catalog](https://github.com/PracticalParticle/Bloxchain-Protocol/blob/main/official-deployed-addresses.json)

- [ ] Identify the official supported Account/factory and Base Sepolia deployment, record package versions, and check both signer addresses, network and available test funds without exposing keys.
- [ ] Map account creation, role configuration, target/function registration, request, approval and execution; record permissions, any wait per step and the earliest possible settlement time.
- [ ] Validate existing-request meta-approval on the selected deployment, including operator signing/submission, custom function registration and configuration without a day-long wait. Identify a documented, supported way to complete the required workflow within the build window. Do not assume a configurable short delay exists or replace the sponsor's role checks with custom approval logic.
- [ ] Establish how the agent self-approval attempt will be broadcast and mined despite expected revert simulation, and how the resulting receipt will demonstrate sponsor enforcement.
- [ ] Record the gate decision here with sources and the remaining time budget. Gate status: **LOCAL RUNTIME PASS — published Account cloned, grants read back, agent meta-approval mined as reverted, operator meta-approval completed before releaseTime. BASE SEPOLIA GATE INCOMPLETE: public RPC returned chain 84532 and code at the catalog factory; funded signer configuration and hosted Account workflow are unverified.**

**Pass:** the documented path fits the available time, funded signer/network access is verified, and no essential permission or delay question remains unresolved. Actual allowed and rejected transaction evidence is still required during implementation.

**Fail or unresolved after 30 minutes:** mark the live sponsor route blocked. Continue only with an explicitly labelled local end-to-end prototype if implementation is subsequently authorized; preserve signed case handoff, separate approval, settlement and receipt recovery locally. A local prototype does not establish a live testnet deployment or satisfy the sponsor evidence requirement. Record the limitation and seek a scope decision before pursuing a different network or experimental Account. Do not weaken or modify protocol checks or substitute simulated receipts for live proof. The documented meta-approval path is permitted if the deployment supports it.

## 4. Execution budget, acceptance checks and cuts

### Build order and budget

| Stage | Maximum allocation | Exit evidence |
|---|---|---|
| Sponsor feasibility gate | 30 minutes | Explicit pass or blocked decision with timing and permissions documented. |
| Governed Account and role proof | 90 minutes | Allowed guarded action and mined sponsor role rejection; account ready for the fixed payout route. |
| Vault, signed resolution and focused failure tests | 2 hours | Exact payout and signature, authority, atomicity and reuse checks pass locally. |
| JSON adapter, deterministic builder and agent | 90 minutes | Same case holds before approval and produces a scoped request after approval. |
| Testnet settlement and receipt recovery | 90 minutes | Confirmed payout, restored receipt, reconciled balances and no duplicate request on retry. |
| Rehearsal and evidence documentation | 1 hour | Reproducible CLI flow, evidence links and fixture boundaries ready for recording. |
| Recording and submission reserve | 2 hours outside build budget | Roughly three-minute video, sponsor feedback form and dashboard confirmation. |

The build allocation totals eight hours; ten hours including the reserve. Start from the actual remaining time. If a stage overruns, keep the cuts below in force and report unfulfilled acceptance checks; never mark the demo complete by dropping the four core outcomes. Rehearse on fresh local instances and reserve one live instance for the recorded flow.

### Acceptance checks · local evidence, hosted checks pending

| ID | Check | Required evidence | Current status |
|---|---|---|---|
| A1 | Funded but unresolved wrong-period case holds. | CLI shows discrepancy and clarification; no governed payout request exists. | PASS locally with scripted decision; live model pending |
| A2 | Corrected but unsigned evidence still holds. | Same amounts and corrected period do not produce a request without valid reviewer approval. | PASS locally with scripted decision; live model pending |
| A3 | Approved handoff produces the exact request. | Valid EIP-712 resolution, matching references/register and unpaid status; fixed calldata has no model-selected amounts or destinations. Missing or invalid evidence references are rejected. | PASS deterministic/signature integration locally; live model pending |
| A4 | Signature scope is enforced by the vault. | Focused tests reject a wrong signer, expiry, changed signed field, wrong chain or vault domain. Cover every field in the resolution schema. | PASS Solidity tests, all signed fields and both domain boundaries |
| A5 | Separate authority is enforced on-chain. | Pending valid request, mined agent self-approval revert under sponsor checks, then separate operator approval and successful execution. Client-side rejection is insufficient. | PASS real local sponsor handler and mined rejection; testnet pending |
| A6 | Settlement is exact and atomic. | Holders gain exactly $1,200/$800 in base units. Insufficient funding or a failed token transfer leaves both balances and consumed identifiers unchanged. Direct vault calls are rejected. Through the governed Account, verify an inner `FAILED` payout is never reported as settled even if the outer receipt succeeds. | PASS vault and governed inner-FAILED integration |
| A7 | Case, cash receipt and coupon cannot pay twice. | Within this single vault, repeat settlement is rejected and all three consumed identifiers are asserted. Test the case/reference lookup checks independently where reachable; do not add extra coupons merely to isolate them. Cross-deployment cash-reference uniqueness is outside the demo. Agent retries reconcile both pending requests and settled payments before creating a request. | PASS single-vault repeat and consumed-ID checks |
| A8 | Receipt write-back recovers after failure. | Confirmed settlement followed by deliberately skipped write-back. Rerun verifies event emitter, chain, identifiers, amounts and successful receipt, restores the matching transaction hash and amounts, and broadcasts no new payout. An unrelated event cannot close the case. | PASS lost-write recovery and mismatched evidence rejection locally |
| A9 | Case and chain reconcile. | One settled case, one successful payout event, correct final balances and matching explorer transaction. A further rerun changes neither payment nor receipt. | PASS local exact balances and repeat no-broadcast checks; explorer evidence pending |
| A10 | A reviewer can reproduce and inspect the result. | Documented seed/replay and separate signer commands, setup, addresses, both sponsor outcome links, fixture boundaries and a complete recording. | PARTIAL: runnable CLI/replay and setup documented; live addresses/video/submission pending |
| A11 | Pending-request recovery and fail-closed agent behavior. | Rerun before operator approval and after a request broadcast whose local write was skipped: recover the same request ID without another request. Invalid model output, injected document instructions, missing evidence or RPC failure cannot trigger payment. | PASS lost-request recovery without model access, bounded tool/error fixtures; real provider pending |

### Ranked cuts · already applied to the minimum scope

| Cut order | Remove or defer | Preserve instead |
|---|---|---|
| 1 | Custom operator screen and browser wallet integration | CLI evidence, exact pending request, explicit operator-signed command, balances and explorer links. |
| 2 | Separate transferable note contract and issuance flow | Fixed fictional note terms and frozen holder register in the vault. Clearly label this limited representation. |
| 3 | Multiple independent cases, coupons and live rehearsals | Successive evidence states of one case and fresh local rehearsal instances. |
| 4 | Institutional APIs, document extraction and general reconciliation | Local JSON adapter and human-readable fictional notices. |
| 5 | Agent frameworks, background listeners and broad permissions | One bounded model/tool interaction, explicit CLI commands and bounded event lookup. |
| 6 | Amendment administration, revocation UI and wider servicing features | One resolution version, explicit expiry and documented demo limits. |

**Do not cut:** approved-case verification, separate operator authority, sponsor role enforcement for a sponsor-complete demo, deterministic payout construction, atomic settlement, case/cash-receipt/coupon reuse protection, receipt recovery, focused acceptance tests or evidence of the claimed outcomes. If these cannot be completed, describe the result as partial.

## 5. Event and prize requirements

- [ ] Select **Start Fresh / From Scratch** for a new build begun during the event. Use public libraries or starter kits. Keep incremental commits, acknowledge earlier KAVWA research, and keep prior project-specific code, designs and assets out of this submission. [Event rules](https://ethglobal.com/events/agenticmarkets/info/start) · [ETHGlobal rules on prior work](https://ethglobal.com/rules)
- [ ] Select **ParticleCS · Best Governed Agentic App with Bloxchain Protocol**. The pool is $1,750. Build with the latest public sponsor packages and official addresses on a supported network, deploy at least one governed Account, and show an allowed and a rejected action enforced on-chain. Submit a public repo with setup, architecture and explorer/transaction links, the 2–4 minute video, and the completed feedback form noted in the write-up. [Partner criteria and form link](https://ethglobal.com/events/agenticmarkets/prizes/particlecs) · [Network catalog](https://github.com/PracticalParticle/Bloxchain-Protocol/blob/main/official-deployed-addresses.json)
- [ ] Select **Finalist and Partner Prizes** if pursuing both. The judges assess technicality, originality, practicality, usability and wow factor. Show the same funded coupon first held, then safely settled when the documentary evidence changes. [Judging and submission guide](https://ethglobal.com/events/agenticmarkets/info/details)

**First commercial test.** Ask one paying agent for ten anonymized historical payment exceptions and a reviewer who knows the resolutions. Ask the operator to show the current transfer from approved case to payout, including any re-entry and the return of settlement receipts. Compare the prototype with that workflow and an exact-reference matching baseline. Record operator minutes per case, missing-evidence identifications and any incorrect release recommendations. That result is a better basis for pricing a per-issuance servicing pilot than applying a percentage to total TradFi AUM.

## Scaffold handoff · 4 December 2026

- Worktree: `Sohen` on `main` under `/Users/winverse/Documents/blockdev/Sohen`; public remote: https://github.com/winverse2755/Sohen. The signed-in account's profile name is "winverse"; the separate `winverse` GitHub login is another user.
- Scope completed: empty Foundry project, pinned `forge-std` submodule, pinned TypeScript/viem/Bloxchain packages with `bun.lock`, CI skeleton, secret-safe ignore rules, and empty directories for the planned components.
- Implementation status: no contracts, agent logic, operator UI, fixtures, signer setup, testnet transactions, or submission work has begun. The Day 1 and Day 2 completion boxes above remain open.
- Evidence: `bun install --frozen-lockfile`, `bun audit --audit-level=moderate`, and `git diff --check` succeeded. `forge fmt --check` and `forge build` exited successfully with no source files to process; these are setup checks, not behavior tests. An initial dependency audit found GHSA-37g9-w4hg-h9qr in the `ws` version brought by viem; the scaffold pins patched `ws` 8.23.1 via an override and the repeat audit found no vulnerabilities.
- Next action when authorized: begin Day 1 H1 by configuring two distinct Base Sepolia signers locally, confirming network reads, and checking the official Bloxchain deployment catalog before governed Account work. Never commit keys or claim a configured signer is funded without a balance read.

## Plan update · 5 December 2026

- Replaced the build checklist with the supplied revision, “Tokenized_Note_Two_Day_Build (1).md”; retained the scaffold handoff above as historical evidence.
- The revised scope adds an approved case resolution, an EIP-712 demo reviewer signature, one-time cash receipt use, settlement receipt write-back, and retry recovery from settlement events. The build window now covers Saturday and Sunday.
- This update changes only the plan. Implementation remains unstarted; the scaffold checks recorded above were not rerun and do not verify the new requirements.
- Verification: the revised checklist matches the supplied attachment verbatim, the historical handoff is preserved, and `git diff --check` passed. The update is local and uncommitted.
- Next action when implementation is authorized: resume at Day 1 H1, using the existing scaffold, and complete the signer/network setup, official sponsor package/deployment checks, and open/resolved case fixtures.

## Minimum CLI plan update · 6 December 2026

- Supersedes the sixteen-hour implementation schedule with the ranked minimum CLI scope above. Preserves approved-case handoff, separate approval, exact settlement and receipt recovery; adds a time-bounded sponsor feasibility decision and explicit acceptance evidence.
- Existing scaffold evidence and the 5 December handoff are retained verbatim as historical records. Current worktree: `Sohen`, branch `main`; scaffold commit `4303831`. The plan remains local and uncommitted.
- Implementation remains unstarted. No acceptance check or sponsor gate has run; no signer setup, transaction, deployment or submission was performed for this update.
- Documentation verification: preserved the historical handoff verbatim and passed `git diff --check`; only `PLAN.md` is modified. No implementation checks were needed or run.
- Next action, only when implementation is authorized: run the 30-minute sponsor feasibility gate and record its decision before proceeding with the minimum build.

## Feasibility review · 6 December 2026

- Reviewed the plan against installed Bloxchain contracts 2.0.0, SDK documentation and published EngineBlox source. Corrected the timelock assumption with a concrete existing-request meta-approval candidate; added explicit permission mapping, recovery address, inner-status validation, pending-request recovery, fixed units and model setup requirements.
- Scoped replay protection to this one vault and clarified that previously ranked cuts are already applied. Reserved a fixed recording/submission cutoff. The official ETHGlobal details and prize pages were inaccessible during this review, so their recorded deadline and prize criteria were not independently reconfirmed.
- Preserved historical scaffold and plan handoffs verbatim. The preceding minimum plan was committed and pushed as `cf20df2`; this review is a local documentation change. Implementation remains unstarted; source review does not establish a passing runtime feasibility gate.
- Documentation checks: historical handoffs preserved verbatim; `git diff --check` passed. No runtime or behavioral tests were run.
- Next action when authorized: validate the proposed sponsor path and required permissions on the chosen deployment before beginning the demo implementation.

## Implementation handoff · 6 December 2026

- User authorized implementation and required additions to the plan. Implemented fixed signed CouponVault and permissionless six-decimal MockUSD, schema-validated JSON case storage, process lock/atomic replacement, deterministic fixed calldata, real Bloxchain factory/roles/request/meta-approval, model read tools, CLI commands and one-command local replay. No UI is required by this scope.
- Added required tooling: pinned OpenZeppelin, Zod, Bun types, Biome and npm solc 0.8.35. A native compiler download failed checksum validation and was not used. The lockfile-pinned npm compiler runs through `script/solc.cjs`. Own contracts target Cancun; published sponsor artifacts target Osaka and local Anvil uses Osaka. A transitive `tmp` advisory introduced by solc was fixed with override 0.2.7; dependency audit is clear.
- Runtime gate exposed and fixed `ConflictingMetaTxPermissions`: signing and execution bits must be granted in separate roles. The same operator holds OWNER and BROADCASTER; the separate agent holds only payout-request rights. Local Account uses the unmodified published libraries and factory clone. No experimental Account or reduced timelock was used.
- Test evidence: 12 Solidity tests passed; own-contract Forge coverage is 100% lines/statements and 5/5 instrumented branches. Bun tests cover real Account payout/rejection, both missed write-backs, no repeat transactions, a caught inner payout failure, tool allowlist/invalid responses and signer/network configuration. Latest coverage run: 11 tests passed, 65 assertions; loaded TypeScript modules 96.52% lines and 98.33% functions. Bun does not report branch coverage here. Local chain startup failure paths and hosted sponsor provisioning remain incompletely covered; do not infer full per-file/branch gates from the aggregate. Mocked provider responses do not establish a live model result.
- TDD checkpoints on main: `5b3ff0f` records missing vault API compilation; `6db11f5` records the first 10 passing vault tests; `355d66b` records missing case API. The early missing-module checkpoints are not behavioral RED assertions. `5e00233` records an actual failing pending-recovery assertion (missing request ID); the same test passed after reconciliation moved before the model and into `recover`.
- Independent native Council code review found R1 (unselected default provider), R2 (pending recovery depended on model availability) and R3 (missing governed inner-failure evidence). Fixed all three and added regressions; the reviewer confirmed the remediations by source inspection without claiming to rerun tests.
- Runtime evidence remains in ignored `.sohen/replay-*` state directories. Local replay explicitly labels its scripted decisions and stops its own chain. Local hashes are not explorer receipts. README documents commands, key handling, fixture boundaries, one-hour approval expiry, three-confirmation testnet receipt policy and recovery limits.
- Live blockers: no RPC/signers/recipients/model credentials are configured in this checkout. Public Base Sepolia RPC chain/factory-code reads succeeded, but no testnet wallet was funded, Account deployed, payout sent, API credit spent, video recorded or submission made. Configure `.env` locally from `.env.example`; keep keys out of chat. Existing user input request for local setup remains unanswered.
- Scope limits: one case/resolution version/coupon/vault; one CLI process, bounded first 256 Account records, manual handling of unknown broadcasts and stale locks, no amendment/revocation administration, no cross-vault cash-reference registry, and no live institutional records. Permissionless mock cash and script fixtures have no monetary value. An uncertain outcome holds; it is not silently retried.
- Next action: after the human configures funded testnet signers and a chosen provider, run `bun run cli preflight`, then verify the real model hold/correction/request sequence and the hosted sponsor request/rejection/operator-settlement/recovery flow. Record hosted contract addresses, both explorer receipts and live model evidence before marking A1–A11 fully complete. The event submission remains separate work.

- Final local handoff checks: `bun run check` passed (strict Biome, TypeScript, Forge format, 12 Solidity tests and 11 Bun tests); `bun audit --audit-level=moderate` and `git diff --check` passed. After adding explicit permission read-back, reran the affected real-Account integration test and one-command replay successfully. Replayed receipt and role rejection are summarized in `docs/local-evidence.json`, explicitly local-only. Implementation checkpoint commit includes this handoff; no implementation commits have been pushed.

## Local transaction signing correction · 6 December 2026

- Confirmed the Base Sepolia signing risk: passing an address as viem's `account` overrides the configured private-key Account and delegates signing to RPC. Direct deployment, mock-token funding, agent requests, agent rejection transactions and typed-data signing now pass the full configured Account object. Network construction retains its inferred Account types instead of erasing them with generic WalletClient assertions. Address-only public-client simulation remains unchanged because it is a read, not a signing operation.
- Bloxchain SDK 2.0.2 factory/configuration/approval calls require an address in `from`. These now derive it from the configured wallet Account. Inspected the installed SDK: matching `from` values preserve that Account rather than overriding it; its meta-transaction signer also retains the full Account. No SDK patch or dependency update was needed. Reference: https://viem.sh/docs/clients/wallet#local-accounts-private-key-mnemonic-etc.
- Regression: `test/local-signing.test.ts` starts Anvil with zero accounts, creates fresh ephemeral private-key signers, funds balances without unlocking accounts, and exposes an RPC wrapper returning no accounts and refusing delegated transaction/typed-data signing. The complete real Bloxchain flow performs 15 locally signed raw transactions (13 operator, 2 agent), including deployments, factory clone, role/guard configuration, funding, request, mined role rejection and operator settlement. Recovered raw senders and exact holder receipts are asserted; no private keys are persisted or printed.
- RED checkpoint `e3905d6`: regression failed at deployment with unavailable `eth_sendTransaction`. GREEN evidence: the same regression passes after retaining Account objects. TypeScript and strict Biome passed; focused signing, existing CLI/recovery and network-configuration tests passed (3 tests, 58 assertions). Solidity and model-only tests were not rerun because their implementations did not change.
- Independent native Council signing review found no remaining signing override or regression gap. It inspected the source and test; test execution evidence belongs to the main session. The pre-existing README edit was preserved and excluded from the fix commit.
- This is local signing verification, not a live Base Sepolia deployment. No public-chain transaction or model call was sent. Next action remains configuring the live signers/provider and completing the hosted feasibility checks before claiming testnet success.
