# Asimov Vault — protocol specification

A non-custodial treasury with a rate-limited allowance for an AI agent, on
Cardano. Two upstream validators, no custom Aiken.

This is the statement of intent the code and the demo are reviewed against. If
the code and this document disagree, that is a bug in one of them: flag it, do
not pick a winner silently.

## 1. Actors

| Actor | Credential | Powers | Cannot |
|---|---|---|---|
| **Owner** (human or DAO) | key: Smart Wallet `admin` parameter and the wallet's M-of-N member set; also the vesting `locker` | create the treasury, fund it, allocate a budget, open a stream, close the treasury, recover an unclaimed remainder after `recovery_time` | touch funds already vested to the agent, or cancel a stream before `recovery_time` |
| **Agent** (AI, or the program running it) | key: the vesting `beneficiary` | claim whatever has vested, spend it | sign a treasury spend, change a permission, close the treasury, claim faster than the schedule |
| **Consumer** | none | reads the settings UTxO and the wallet UTxO as reference inputs | nothing |

The agent is never a Smart Wallet member and never holds the admin credential.
That separation is the whole security claim: a stolen agent key is worth at most
the unclaimed vested balance.

## 2. Assets

Late in the demo: ada (`lovelace`). The intended production asset is a
stablecoin on Preprod (a minted tUSDM placeholder for the hackathon; real USDM
is mainnet only and out of scope for v1).

Amounts are base units on-chain. Times are POSIX milliseconds.

## 3. Validators (upstream, pinned)

### 3.1 Smart Wallet — the treasury

State: one UTxO at the wallet script address, carrying the wallet NFT and an
inline datum `{ spenders: [(scriptHash, data)], depositors: [(scriptHash, data)] }`.

- `Mint` creates the wallet. Both the settings UTxO and the wallet are one-shot
  mints, seeded by their own UTxO, so they are unique.
- `Deposit` adds funds; every script in `depositors` must approve (empty map =
  open deposits).
- `Spend` requires the M-of-N floor, read from the settings UTxO given as a
  reference input, **and** every script in `spenders`. The continuation must
  keep the NFT, and may only lose value.
- `UpdatePermissions` and `Close` are admin-only.

The floor lives in the settings UTxO, not in the script, so the owner set can
change without redeploying. In v1 the member set is the owner alone (1-of-1);
the same validator supports M-of-N.

### 3.2 Linear Vesting — the allowance

State: one UTxO at the vesting script address with an inline, immutable datum
`{ beneficiary, locker, vesting: [(policy, name, total)], startTime, endTime, recoveryTime }`,
with `recoveryTime > endTime` enforced.

```
vested(T, start, end, now) = 0                                  if now <= start
                             T                                  if now >= end
                             floor(T * (now - start) / (end - start))   otherwise
```

- `Claim` (beneficiary) withdraws up to the vested amount; the rest returns to
  the script in a continuation with the same datum. The claimed value lands in
  the payer's change.
- `Cancel` (locker) recovers the remainder, only at or after `recoveryTime`.

`now` is the lower bound of the transaction's validity range. Nothing shortens a
schedule, and there is no mid-stream clawback: that is a property of the
contract, not a missing feature.

## 4. Transactions in the v1 flow

1. **Create treasury.** One transaction: launch the settings UTxO whose datum
   carries `{ members, threshold }`, and mint the wallet NFT. Two one-shot mints,
   two seed UTxOs.
2. **Fund treasury.** `Deposit` from the owner's wallet into the wallet UTxO.
3. **Allocate.** `Spend` from the treasury to an address the owner controls. The
   wallet's payout output carries no datum, so the budget cannot be paid
   straight into the vesting script.
4. **Open stream.** `Lock` the allocation into a vesting UTxO with the schedule
   and the agent as beneficiary.
5. **Claim.** The agent takes what has vested. Repeat at any cadence; the
   schedule is the limit, not the number of claims.
6. **Recover.** After `recoveryTime`, the owner cancels whatever the agent never
   claimed.

Freeze, in v1, means steps 3 and 4 stop: no new allocation, no new stream. It
does not reach into a running stream. Unallocated treasury funds are untouched by
the agent at all times.

## 5. Invariants

| # | Invariant | Enforced by |
|---|---|---|
| I1 | The agent can never spend from the treasury | no member credential, no admin credential |
| I2 | The agent can never claim more than the vested amount | `linear_vesting` claim math |
| I3 | A running stream's terms never change | immutable vesting datum |
| I4 | The owner can recover unclaimed funds after the stream ends | `Cancel` at `recoveryTime` |
| I5 | Treasury funds stay under the owner's floor | `smart_wallet` spend |
| I6 | The wallet NFT is unique per deployment | one-shot mint over the seed UTxO |

## 6. Out of scope for v1, and why

- **Destination allowlist and a rolling per-transaction cap.** These are the real
  product: a delegated `spenders` script on the treasury. Upstream already ships
  `lovelace_spending_period_limit` and `full_recipient_allow_list` withdrawal
  scripts, so v2 may also need no custom Aiken. v1 does not wire them.
- **Mid-stream clawback.** Impossible without forking `linear_vesting`; not worth
  an unaudited fork.
- **Mainnet.** Preprod and a devnet only.
- **Key management for the agent.** Out of scope, and deliberately not solved by
  us: the agent runs with its own key on its own machine.
