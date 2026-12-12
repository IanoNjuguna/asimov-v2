# contracts — the pinned upstream validators

Asimov Vault does not ship a validator of its own in v1. `plutus.json` here is
the compiled blueprint of [input-output-hk/contracts-library](https://github.com/input-output-hk/contracts-library),
copied verbatim.

| | |
|---|---|
| Source | `input-output-hk/contracts-library` @ `34747a1` (`onchain/plutus.json`) |
| Compiler | Aiken `v1.1.24+bacbeb3` |
| Validators | 90 (the full library) |
| Off-chain builders | `@contracts-library/meshjs@0.2.0` |
| sha256 of this file | `6dd65c5e3650b91c90ca339be6f231f9188507fab058307b1610665f74844f4c` |

The two validators that matter, and what they are for:

- `smart_wallet/smart_wallet` — the treasury. A wallet UTxO identified by an NFT,
  with an M-of-N signature floor read from a Settings UTxO, plus delegated
  withdraw-0 scripts that run on every spend.
- `linear_vesting/linear_vesting` — the agent allowance. A budget unlocked
  linearly between two times, claimed by one beneficiary, recoverable by the
  locker only after `recovery_time`.

Both are catalogued **In progress** upstream, not audited. Say exactly that in
any pitch or README; do not call them audited.

## Why pin the blueprint at all

The off-chain package bundles its own compiled scripts, so the app does not need
this file to build a transaction. It is pinned for two reasons:

1. `blueprint/plutus.json` is the seam the rest of the project reads, and the
   devnet tests report what is deployed.
2. `off-chain/src/blueprint.test.ts` derives the vesting address from this file
   and compares it with the address the SDK derives. If the pin and the
   installed builders ever disagree, that test fails instead of funds being
   locked at an address the app cannot find.

## Moving the pin

1. Pick a release of `@contracts-library/meshjs` (`npm view @contracts-library/meshjs versions`).
2. Copy `onchain/plutus.json` from the same commit as that release.
3. Update the table above (commit, compiler, hash).
4. `sha256sum contracts/plutus.json` and update the hash.
5. `just build && just test` — the drift test in `off-chain/src/blueprint.test.ts`
   must pass, otherwise the pin and the package are from different releases.

Script hashes can change in any `0.x` release, so a pin move is a migration, not
a bump: anything already deployed keeps the old hashes.
