# Asimov Vault

A non-custodial treasury with a rate-limited allowance for AI agents, on Cardano.
Submission for the AlwaysTrue.io Cardano DevX Hackathon, December 2026.

A human or a DAO puts funds in a master vault. An AI agent gets no membership,
no admin key and no wallet access: it holds one credential that can claim a
budget which unlocks continuously over time, and it can never reach the
unallocated treasury. A corporate expense card, enforced by a ledger instead of a
policy document.

Built entirely from [input-output-hk/contracts-library](https://github.com/input-output-hk/contracts-library):
the treasury is the upstream **Smart Wallet**, the rate limit is the upstream
**Linear Vesting**. v1 writes no validator of its own.

## Team

| | |
|---|---|
| Iano Njuguna | solo build, [@IanoNjuguna](https://github.com/IanoNjuguna) |
| Contact | open a GitHub issue on this repo |

## The claim, precisely

| | v1 (this repo) |
|---|---|
| Agent's reach | the vested part of its own stream, nothing else |
| Treasury funds | reachable only by the owner's M-of-N floor |
| If the agent key leaks | the unclaimed vested balance, and that is all |
| Freeze | stops new allocations and new streams; it does not pull back a running stream, because the vesting datum is immutable and `recovery_time > end_time` |
| Owner recovery | whatever the agent never claimed, after `recovery_time` |
| Audited? | no. Both contracts are catalogued "In progress" upstream |

Everything the agent cannot do is a property of the contracts, verified by the
tests in this repo, not a promise in a README.

## Architecture

```
asimov-vault/
├── contracts/            pinned contracts-library blueprint (plutus.json) + the pin record
├── on-chain/             reproduces blueprint/plutus.json from that pin (Aiken configured for v2)
├── off-chain/            MeshJS builders: vault.ts (treasury), allowance.ts (stream), demo.ts
├── packages/sdk/         @asimov-vault/sdk: createVault, createAllowanceStream, claimDrip,
│                         freezeFutureDrips, reclaimUnclaimed, mintMockTUSDM
├── apps/web/             Next.js dashboard: connect, configure, monitor, freeze
├── examples/langgraph-bot/  LangGraph.js agent that gets refused on-chain
├── devnet/               Yaci DevKit, publishes INDEXER_URL into .env
├── infra/                Ogmios + Kupo (optional, unprovisioned)
├── blueprint/            CIP-57 blueprint the whole project reads
├── spec/                 asimov-vault.md, the statement of intent
└── Justfile
```

## Commands

Everything runs through `just`. These are the targets, exactly:

```bash
just build                    # pin the blueprint, install dependencies, compile every package
just test                     # unit tests, the blueprint drift check, and the Yaci end-to-end flow
just frontend                 # landing at / and the console at /app, on :3000
just mint-tusdm 1000          # mint 1000 mock tUSDM and print its policy id
just deploy-preprod           # deploy to Preprod and write DEPLOYMENT.md

just -f devnet/Justfile dev   # a persistent local chain; Ctrl-C to stop
just -f packages/sdk/Justfile status      # the vault, its balance and its streams
just -f packages/sdk/Justfile vault       # create and fund the treasury, generate an agent key
just -f packages/sdk/Justfile stream 10 3 # allocate 10 tUSDM/day for 3 days
just -f packages/sdk/Justfile claim       # the agent claims what has vested
just -f packages/sdk/Justfile freeze      # close the treasury, return the unallocated balance
just -f packages/sdk/Justfile recover     # the owner recovers the unclaimed remainder
just -f examples/langgraph-bot/Justfile legit     # the bot spends within its allowance
just -f examples/langgraph-bot/Justfile injected  # the bot tries to overspend and is refused
```

New to the project: `just build && just test`, then `just frontend`.

## Deployment (Preprod)

Placeholders, filled in by the commands beside them once a Preprod provider key
is configured in `.env.local`. None of these are live yet: the repo is verified
on a Yaci devnet, and Preprod addresses are the next step, not the current state.

Run `just deploy-preprod` to fill all of this in one go: it creates the treasury,
funds it, mints tUSDM and writes `DEPLOYMENT.md` with every value below. It needs
`MNEMONIC` and a provider key in `.env.local`, and a funded owner address. It
refuses to run against a devnet.

| Value | Placeholder | Produced by |
|---|---|---|
| Network | preprod | `CARDANO_NETWORK` in `.env` |
| Smart Wallet script hash | `SMART_WALLET_SCRIPT_HASH_TODO` | `just -f packages/sdk/Justfile status` |
| Treasury (wallet) address | `VAULT_ADDRESS_TODO` | `just -f packages/sdk/Justfile vault` |
| Settings address | `SETTINGS_ADDRESS_TODO` | `just -f packages/sdk/Justfile vault` |
| Allowance (vesting) script hash | `LINEAR_VESTING_SCRIPT_HASH_TODO` | `just -f packages/sdk/Justfile status` |
| Allowance address | `ALLOWANCE_ADDRESS_TODO` | `just -f packages/sdk/Justfile status` |
| tUSDM policy id | `TUSDM_POLICY_ID_TODO` | `just mint-tusdm 1000` |
| tUSDM asset name | `745553444d` ("tUSDM") | fixed in `packages/sdk/src/index.ts` |

The script hashes are not deployment-specific: they come from the pinned
blueprint, so they are the same for every deployment of this version. The pinned
`linear_vesting` hash is `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1`
and the (parameterised) `smart_wallet` hash depends on the owner's admin key.

Environment keys live in `.env.example`: `BLOCKFROST_PROJECT_ID` or `DEMETER_KEY`,
`MNEMONIC`, `AGENT_VKH`, `TUSDM_POLICY_ID`, `CARDANO_NETWORK`.

## What the contracts enforce

- **Smart Wallet** spends need the M-of-N floor, read from a Settings UTxO given
  as a reference input, plus every delegated spender script in the wallet datum.
  The floor is not baked into the script, so the owner set can change without a
  redeploy.
- **Linear Vesting** releases `floor(total * (now - start) / (end - start))`
  between two times, to one beneficiary, with an immutable datum. The locker can
  only take back the remainder after `recovery_time`.

The trust topology: the owner is the wallet `admin` and the sole member (1-of-1
for the demo, M-of-N supported by the same validator). The agent is the vesting
beneficiary and nothing else.

## Funding a stream takes two transactions

The wallet's payout output carries no datum, so a budget cannot be paid straight
into the vesting script. The owner spends the budget out of the treasury to an
address they control, then locks it into the stream. Both steps are signed by the
owner; the agent is not involved until it claims.

## The demo bot

`examples/langgraph-bot` is a LangGraph.js state machine:
`check_allowance -> claim_drip -> execute_payment -> handle_rejection`.

- `legit` claims what has vested and pays 5 tUSDM: two transactions, both accepted.
- `injected` forges the schedule so the whole budget looks unlocked. The claim is
  refused by the validator, because the terms live in the UTxO's datum and not in
  the bot's argument. No funds move.

## Verify it yourself

```bash
just build && just test
just -f packages/sdk/Justfile check      # tsc --noEmit
curl "localhost:3000/api/chain?vault=<treasury-address>"   # what the dashboard reads
```

`/api/chain` returns the treasury balance and every decoded allowance stream, so
a deployment can be checked without a browser.

What `just test` covers: allowance schedule math, the vault's trust topology,
a blueprint drift check (the pinned blueprint must derive the same vesting
address as the installed SDK), and an end-to-end run on the Yaci devnet that
creates a treasury, funds it, opens a stream, and has the agent claim exactly
what vested.

## Networks

`CARDANO_NETWORK` in [`.env`](.env) selects the network; the project ships set to
`preprod`.

A provider key wins over the local devnet. The devnet writes `INDEXER_URL` into
`.env` every time it starts, so if that line decided the chain, a Blockfrost key
would never be used. Precedence is `USE_DEVNET=1` (force the devnet), then
`BLOCKFROST_PROJECT_ID`, then `DEMETER_KEY`, then `INDEXER_URL` alone.

## Scope

Not in v1, and stated plainly rather than hidden: a destination allowlist and a
rolling per-transaction cap (the v2 product: a delegated spender script on the
treasury), any mid-stream clawback, mainnet deployment, and agent key management.
Upstream already ships `lovelace_spending_period_limit` and
`full_recipient_allow_list` withdrawal scripts, so v2 may need no custom Aiken
either. See [`spec/asimov-vault.md`](spec/asimov-vault.md) §6.
