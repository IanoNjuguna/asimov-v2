# Asimov Vault

A non-custodial treasury with a rate-limited allowance for AI agents, on Cardano.

A human or a DAO puts funds in a master vault. An AI agent gets no membership,
no admin key and no wallet access: it holds one credential that can claim a
budget which unlocks continuously over time, and it can never reach the
unallocated treasury. Think corporate expense card, enforced by a ledger instead
of a policy document.

Built entirely from [input-output-hk/contracts-library](https://github.com/input-output-hk/contracts-library):
the treasury is the upstream **Smart Wallet**, the rate limit is the upstream
**Linear Vesting**. v1 writes no validator of its own.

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
├── contracts/       pinned contracts-library blueprint (plutus.json) + the pin record
├── on-chain/        reproduces blueprint/plutus.json from that pin (Aiken configured for v2)
├── off-chain/       MeshJS builders: vault.ts (treasury), allowance.ts (stream), demo.ts
├── devnet/          Yaci DevKit, publishes INDEXER_URL into .env
├── infra/           Ogmios + Kupo (optional, unprovisioned)
├── blueprint/       CIP-57 blueprint the whole project reads
├── spec/            asimov-vault.md, the statement of intent
└── Justfile
```

## Quick start

```bash
just build                                    # pin the blueprint, install, compile
just test                                     # 24 unit tests + a devnet round trip
just -f devnet/Justfile dev                   # a persistent local chain (Ctrl-C to stop)
just -f off-chain/Justfile demo               # the whole flow, on that chain
```

The demo runs, in order: create the treasury (settings UTxO + wallet NFT), fund
it with 100 tADA, allocate a 3-day budget, open a 10 tADA/day stream to a fresh
agent key, and have the agent claim what has vested. Every transaction hash is
printed.

`off-chain/.env.local` needs `MNEMONIC` (see `off-chain/.env.example`). On a
local devnet the faucet funds the wallets, so the mnemonic can be anything.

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
address they control, then locks it into the stream. Both steps are signed by
the owner; the agent is not involved until it claims.

## Verify it yourself

```bash
just -f off-chain/Justfile check                               # tsc --noEmit
npx vitest run --root off-chain                                # unit + drift tests
```

`off-chain/src/blueprint.test.ts` derives the vesting address from the pinned
blueprint and compares it with the one the installed SDK derives. If the pin and
the package ever disagree, that test fails.

## Networks

`CARDANO_NETWORK` in [`.env`](.env) selects the network; the project is set to
`preview`. With `INDEXER_URL` published (a local devnet), that is used. Without
it, the off-chain code falls back to a Blockfrost-compatible endpoint named by
`DEMETER_API_KEY`.

## Scope

Not in v1, and stated plainly rather than hidden: a destination allowlist and a
rolling per-transaction cap (the v2 product: a delegated spender script on the
treasury), any mid-stream clawback, mainnet deployment, and agent key management.
See [`spec/asimov-vault.md`](spec/asimov-vault.md) §6.
