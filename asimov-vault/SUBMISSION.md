# Submission checklist and demo script

For the AlwaysTrue.io Cardano DevX Hackathon, deadline 13 December 2026, 18:00 UTC.

## What to submit

| Item | Where |
|---|---|
| Repository | this repo, `main` after the hackathon PR merges |
| Video | 90 seconds, recorded from the commands below |
| Written description | `README.md` (overview, team, commands, deployment) + this file |
| Live demo | `just frontend` against a Preprod deployment, or a devnet if no key |

## Before recording

```bash
just build && just test          # must be green
just -f devnet/Justfile dev      # leave running in one terminal
just -f packages/sdk/Justfile status   # if this shows an old vault, the chain was
                                       # restarted: run `vault` and `stream` again
```

If a Preprod key is configured, replace the devnet with:

```bash
just deploy-preprod              # writes DEPLOYMENT.md
just frontend                    # dashboard against Preprod
```

## The 90 seconds

**0:00 to 0:12, the problem.** Say it plainly: an agent with a key is an agent
with your money. Prompt injection is not a hypothetical, and a spending limit in a
prompt is a suggestion. Open on the landing page at `/`, whose headline is the
whole claim, then click through to the console at `/app` and show the roles panel:
owner wallet, agent wallet, and the line that the agent is never a member.

**0:12 to 0:30, the treasury.** `just -f packages/sdk/Justfile vault`. Point at
the two addresses it prints: the smart wallet (funds behind a 1-of-1 floor) and
the settings UTxO that holds the floor. Mention that the floor is a parameter of
a settings UTxO, so the owner set changes without a redeploy.

**0:30 to 0:50, the allowance.** `just -f packages/sdk/Justfile stream 10 3`.
Ten tUSDM a day for three days, beneficiary is the agent's key. Note the two
transactions: the treasury pays the budget out, then it is locked, because the
wallet's payout output carries no datum.

**0:50 to 1:05, the claim.** `just -f packages/sdk/Justfile claim`. The agent
takes about a third, because a third of the schedule has elapsed. Then `status`:
30 tUSDM total, ~10 vested, ~20 still locked. Say the sentence that matters: the
locked part is not reachable by the agent, and that is the validator, not a policy.

**1:05 to 1:20, the attack.** `just -f examples/langgraph-bot/Justfile injected`.
The bot forges its schedule so the whole budget looks unlocked, asks for 25 of 30,
and the chain refuses. The screen shows `linear_vesting`, script `22de5b9b...`,
`Spend[0] failed`. Say why: the terms live in the UTxO datum, so the caller
cannot rewrite them.

**1:20 to 1:30, the honest limits.** Freeze closes the treasury and returns the
unallocated balance; it does not claw back a running stream, because
`recovery_time > end_time` is enforced on-chain. v1 writes no validator of its
own: both contracts are upstream, catalogued "In progress", not audited.

## What the judges should be able to check without you

```bash
just test                                                     # 24 unit + devnet e2e
curl "localhost:3000/api/chain?vault=<address>"                # what the page reads
npx vitest run --root off-chain                                # schedule math + drift
```

## Claims to keep exact

- The treasury is the upstream Smart Wallet; the allowance is the upstream Linear
  Vesting. No custom Aiken in v1.
- The agent is never a wallet member. It holds the vesting beneficiary key only.
- Freeze is closure plus immutability, not clawback.
- Both contracts are "In progress" upstream. Do not call them audited.
- Everything demonstrated on Preprod must be a transaction you can link to.

## Known limits, stated before anyone asks

- Funding a stream takes two transactions, both owner-signed.
- A devnet restart is a new chain: the local state file outlives it, so re-run
  `vault` and `stream`.
- The dashboard stores the vault's two seed UTxOs in the browser, because a smart
  wallet cannot be re-derived from its address alone. They are public, already
  spent, and sign nothing.
