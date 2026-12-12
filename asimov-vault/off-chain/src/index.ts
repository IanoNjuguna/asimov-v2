// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { GiftCardContract, getGiftCardValidators } from "asimov-vault-off-chain";
//
// Node-only helpers (reading the blueprint from disk, building a wallet from
// environment variables) live behind the "asimov-vault-off-chain/node"
// subpath so they never reach a browser bundle.
export * from "./allowance.js";
export * from "./vault.js";
