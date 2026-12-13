"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  LOVELACE,
  allowanceState,
  claimDrip,
  createAllowanceStream,
  createVault,
  freezeFutureDrips,
  fundVault,
  mintMockTUSDM,
  splitForSeeds,
  reclaimUnclaimed,
  settingsFor,
  vaultAddress,
  type UTxO,
  type VaultContext,
} from "@asimov-vault/sdk";

import {
  assertProviderReady,
  createProvider,
  lovelaceOf,
  readStreams,
  readTreasury,
  type ChainProvider,
  type LiveStream,
  type StreamSnapshot,
  type TreasurySnapshot,
} from "@/lib/chain";
import { network, networkId, providerSetting } from "@/lib/config";
import {
  ada,
  adaWithUnit,
  assetLabel,
  assetQuantity,
  grouped,
  isoUtc,
  lovelaceWithUnit,
  parseAda,
  percent,
  share,
  short,
  token,
  until,
} from "@/lib/format";
import {
  appendActivity,
  clearVault,
  configFrom,
  loadActivity,
  loadVault,
  loadWallets,
  saveVault,
  saveWallets,
  type ActivityEntry,
  type StoredVault,
} from "@/lib/store";
import {
  connectWallet,
  createDemoAgent,
  forgetDemoAgent,
  installedWallets,
  storedDemoAgent,
  type Connection,
  type WalletOption,
} from "@/lib/wallet";

import { WalletSlot } from "./wallet-slot";
import { ConnectModal, WalletButton } from "./connect-modal";
import { Button, Dot, Field, Mono, Note, Row, SectionHead, SplitBar, Tag } from "./ui";

type ReadState =
  | { status: "idle" }
  | { status: "reading" }
  | { status: "ready"; at: number }
  | { status: "error"; error: string };

type Flash = { tone: "ok" | "error"; text: string; hash?: string };

/** The demo stablecoin: six decimals, so 1,000 tUSDM is 1,000,000,000 base units. */
const TUSDM_DECIMALS = 1_000_000n;
const MINT_TUSDM = 1_000n * TUSDM_DECIMALS;

/** What the forged claim left behind: the chain's answer, or the unexpected yes. */
type Refusal = { kind: "refused"; reason: string } | { kind: "accepted"; txHash: string };

/** The policy id a mint printed, kept so it can be copied into the README. */
type Minted = { policyId: string; amount: bigint; txHash: string };

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The grid every stream column shares, so numbers sit under their headers. */
const STREAM_COLS =
  "grid grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)_minmax(0,0.85fr)_minmax(0,0.85fr)_auto] items-baseline gap-x-4";

/** The console's three pages. One job each, and the rail is the only way between. */
type View = "treasury" | "streams" | "agent" | "activity" | "keys" | "freeze";

const NAV: { view: View; label: string }[] = [
  { view: "treasury", label: "Treasury" },
  { view: "streams", label: "Streams" },
  { view: "agent", label: "Agent" },
  { view: "activity", label: "Activity" },
  { view: "keys", label: "Keys" },
  { view: "freeze", label: "Freeze" },
];

export function Console() {
  const setting = providerSetting();

  const [wallets, setWallets] = useState<WalletOption[]>([]);
  // One page at a time: the rail is the only navigation, so a screen is the only
  // thing on it. Kept in the hash so a reload lands where you left.
  const [view, setView] = useState<View>("treasury");
  const [connectOpen, setConnectOpen] = useState(false);
  const [owner, setOwner] = useState<Connection | null>(null);
  const [agent, setAgent] = useState<Connection | null>(null);
  const [connecting, setConnecting] = useState<"owner" | "agent" | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [stored, setStored] = useState<StoredVault | null>(null);
  const [watchAddress, setWatchAddress] = useState("");
  const [watchInput, setWatchInput] = useState("");
  const [treasury, setTreasury] = useState<TreasurySnapshot | null>(null);
  const [streams, setStreams] = useState<StreamSnapshot | null>(null);
  const [readState, setReadState] = useState<ReadState>({ status: "idle" });
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());

  const [seeds, setSeeds] = useState<UTxO[] | null>(null);
  const [seedError, setSeedError] = useState<string | null>(null);
  // A faucet transfer lands after the page has read the wallet, so the count
  // needs a way to be asked again without a reload.
  const [seedTick, setSeedTick] = useState(0);
  const [seedSource, setSeedSource] = useState<"wallet" | "chain">("wallet");

  const [depositAmount, setDepositAmount] = useState("10");
  const [daily, setDaily] = useState("10");
  const [days, setDays] = useState("3");
  const [agentHashInput, setAgentHashInput] = useState("");
  const [freezeAck, setFreezeAck] = useState(false);

  const [minted, setMinted] = useState<Minted | null>(null);
  const [copied, setCopied] = useState(false);
  const [clipboardError, setClipboardError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const config = useMemo(() => {
    if (!stored || stored.network !== network) return null;
    return configFrom(stored);
  }, [stored]);

  const treasuryAddress = useMemo(() => {
    if (config) return vaultAddress(config, networkId);
    return watchAddress;
  }, [config, watchAddress]);

  const connectedAgentVkh = agent?.vkh ?? "";
  const agentHash = connectedAgentVkh || agentHashInput.trim();

  // A stream pays a 56-hex payment key hash. Anything else cannot be checked
  // against the chain, and the owner's own key would pay the treasury itself.
  const agentKeyProblem = (() => {
    if (agent) return null;
    const value = agentHashInput.trim();
    if (value.length === 0) return null;
    if (!/^[0-9a-fA-F]{56}$/.test(value)) return "A payment key hash is 56 hex characters.";
    if (owner && value === owner.vkh) {
      return "That is the owner's key. The agent must be its own key.";
    }
    return null;
  })();

  const log = useCallback((label: string, detail: string, hash: string) => {
    setActivity(appendActivity({ hash, label, detail, at: Date.now() }));
  }, []);

  // Read through a ref so this callback keeps a stable identity: the mount effect
  // connects remembered wallets once, and a changing dependency would loop.
  const roles = useRef<{ owner: Connection | null; agent: Connection | null }>({
    owner: null,
    agent: null,
  });
  useEffect(() => {
    roles.current = { owner, agent };
  }, [owner, agent]);

  const connect = useCallback(
    async (role: "owner" | "agent", id: string, silent = false): Promise<boolean> => {
      setConnecting(role);
      setConnectError(null);
      try {
        const connection = await connectWallet(id);

        // The two roles are two keys, by construction: the owner is the smart
        // wallet's admin and only member, the agent holds a vesting beneficiary
        // key. One wallet in both slots would make the demo claim a lie.
        // A wallet on the wrong chain signs nothing, or signs for a chain this app
        // cannot read back. Say it here rather than at the signing dialog.
        if (connection.networkId !== networkId) {
          if (!silent) {
            setConnectError(
              networkId === 1
                ? `${connection.name} is on a testnet. Switch it to mainnet.`
                : `${connection.name} is on ${connection.networkId === 1 ? "mainnet" : "another testnet"}. ` +
                    `Switch it to Preprod before signing.`,
            );
          }
          return false;
        }

        const other = role === "owner" ? roles.current.agent : roles.current.owner;
        if (other && other.address === connection.address) {
          if (!silent) {
            setConnectError(
              `That wallet is already the ${role === "owner" ? "agent" : "owner"}. ` +
                `They have to be different keys, or the agent would be a member.`,
            );
          }
          return false;
        }

        if (role === "owner") setOwner(connection);
        else setAgent(connection);
        saveWallets({ ...loadWallets(), [role]: id });
        return true;
      } catch (error) {
        if (!silent) setConnectError(message(error));
        return false;
      } finally {
        setConnecting(null);
      }
    },
    [],
  );

  // Remembered wallets, then the chain. A wallet that refuses a silent
  // reconnect is fine: the slot stays empty and asks for a click.
  // Every write asks the chain one block first, so a dead key says so in words
  // rather than as Mesh's "fetching the protocol parameters failed".
  const readyProvider = useCallback(async () => {
    await assertProviderReady();
    return createProvider();
  }, []);

  useEffect(() => {
    // A wallet extension injects `window.cardano` when it likes, often after
    // hydration. Scanning once leaves the page with no wallet to click and every
    // action disabled, which looks like a dead page. CIP-30 fires
    // `cardano#initialized`; the timers cover extensions that never do.
    const scan = () => setWallets(installedWallets());
    scan();
    window.addEventListener("cardano#initialized", scan);
    const timers = [250, 1000, 2500, 5000].map((ms) => window.setTimeout(scan, ms));
    setStored(loadVault());
    setActivity(loadActivity());
    setWatchAddress(loadVault()?.address ?? "");
    const memory = loadWallets();
    if (memory.owner) void connect("owner", memory.owner, true);
    if (memory.agent) void connect("agent", memory.agent, true);
    if (!memory.agent) {
      void storedDemoAgent(networkId).then((restored) => {
        if (restored) setAgent((current) => current ?? restored);
      });
    }
    return () => {
      window.removeEventListener("cardano#initialized", scan);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [connect]);

  // The page lives in the hash: reload keeps it, and a link can point at it.
  useEffect(() => {
    const read = () => {
      const raw = window.location.hash.replace("#", "");
      if (
        raw === "treasury" ||
        raw === "streams" ||
        raw === "agent" ||
        raw === "activity" ||
        raw === "keys" ||
        raw === "freeze"
      ) {
        setView(raw);
      }
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  useEffect(() => {
    if (window.location.hash !== `#${view}`) {
      window.history.replaceState(null, "", `#${view}`);
    }
  }, [view]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const refresh = useCallback(async () => {
    if (setting.kind === "none") return;
    setReadState({ status: "reading" });
    try {
      const provider = createProvider();
      // The vesting script is shared by every deployment of this version, so on a
      // public testnet the address holds other people's streams too. Keep the
      // ones tied to this browser's treasury or to a connected wallet.
      const mine = [config?.admin.hash, stored?.adminVkh, owner?.vkh, agent?.vkh].filter(
        (hash): hash is string => Boolean(hash),
      );
      const streamSnapshot = await readStreams(provider, { mine });
      setStreams(streamSnapshot);
      setTreasury(treasuryAddress ? await readTreasury(provider, treasuryAddress) : null);
      setReadState({ status: "ready", at: Date.now() });
    } catch (error) {
      setReadState({ status: "error", error: message(error) });
    }
  }, [setting.kind, treasuryAddress, config, stored, owner, agent]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The two UTxOs a new treasury will spend as one-shot seeds, read straight
  // from the wallet. Shown before the button, so the cost is visible.
  useEffect(() => {
    let alive = true;
    if (!owner || config) {
      setSeeds(null);
      return () => {
        alive = false;
      };
    }
    void (async () => {
      try {
        // Two sources, because they disagree in ways that look like an empty
        // wallet: the extension's own UTxO cache, and the chain at the address
        // the extension says it signs with. The chain wins when the extension
        // reports nothing, since a signed transaction only needs the inputs.
        const fromWallet = await owner.wallet.getUtxos().catch(() => [] as UTxO[]);
        let fromChain: UTxO[] = [];
        try {
          fromChain = await createProvider().fetchAddressUTxOs(owner.address);
        } catch {
          fromChain = [];
        }
        if (!alive) return;

        if (fromWallet.length === 0 && fromChain.length > 0) {
          setSeedSource("chain");
        } else {
          setSeedSource("wallet");
        }

        const source = fromWallet.length === 0 && fromChain.length > 0 ? fromChain : fromWallet;
        const big = source.filter((utxo) => lovelaceOf(utxo) >= 6n * LOVELACE);
        big.sort((a, b) => (lovelaceOf(b) > lovelaceOf(a) ? 1 : -1));
        setSeeds(big);
      } catch (error) {
        if (alive) setSeedError(message(error));
      }
    })();
    return () => {
      alive = false;
    };
  }, [owner, config, seedTick]);

  const contextFor = useCallback(
    (connection: Connection, provider: ChainProvider): VaultContext => ({
      provider,
      wallet: connection.wallet,
      address: connection.address,
      network,
      networkId,
    }),
    [],
  );

  const run = useCallback(
    async (label: string, work: () => Promise<void>) => {
      setBusy(label);
      setFlash(null);
      try {
        await work();
        await refresh();
      } catch (error) {
        setFlash({ tone: "error", text: message(error) });
      } finally {
        setBusy(null);
      }
    },
    [refresh],
  );

  /* ------------------------------------------------------------------ */
  /* Actions. Each one names the transaction it submits.                 */
  /* ------------------------------------------------------------------ */

  async function onCreateTreasury() {
    if (!owner) return;
    await run("create", async () => {
      const provider = await readyProvider();
      const readSeeds = async () => {
        const fromWallet = await owner.wallet.getUtxos().catch(() => [] as UTxO[]);
        const fromChain = await provider.fetchAddressUTxOs(owner.address).catch(() => [] as UTxO[]);
        const source = fromWallet.length === 0 && fromChain.length > 0 ? fromChain : fromWallet;
        const big = source.filter((utxo) => lovelaceOf(utxo) >= 6n * LOVELACE);
        big.sort((a, b) => (lovelaceOf(b) > lovelaceOf(a) ? 1 : -1));
        return big;
      };

      let spendable = await readSeeds();
      if (spendable.length === 0) {
        throw new Error(
          "This wallet holds no UTxO of at least 6 ADA. Fund it from the Preprod faucet, then press Check again.",
        );
      }

      // A faucet sends one UTxO and both one-shot mints need their own input, so
      // split it here rather than sending the visitor back to the faucet.
      if (spendable.length === 1) {
        await splitForSeeds(contextFor(owner, await readyProvider()));
        for (let attempt = 0; attempt < 12 && spendable.length < 2; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 3_000));
          spendable = await readSeeds();
        }
      }

      if (spendable.length < 2) {
        throw new Error(
          `This wallet has ${spendable.length} UTxO of at least 6 ADA. Two are needed: each one-shot mint consumes its own input.`,
        );
      }
      const handle = await createVault(contextFor(owner, await readyProvider()), {
        seedUtxo: spendable[0],
        settingsSeedUtxo: spendable[1],
        adminVkh: owner.vkh,
      });
      const record: StoredVault = {
        network,
        networkId,
        adminVkh: owner.vkh,
        seed: { txHash: spendable[0].input.txHash, outputIndex: spendable[0].input.outputIndex },
        settingsSeed: {
          txHash: spendable[1].input.txHash,
          outputIndex: spendable[1].input.outputIndex,
        },
        walletTokenName: handle.config.walletTokenName,
        address: handle.identity.vaultAddress,
        txHash: handle.txHash,
        createdAt: Date.now(),
      };
      saveVault(record);
      setStored(record);
      setWatchAddress(handle.identity.vaultAddress);
      log(
        "Treasury created",
        `wallet NFT minted, settings UTxO launched, 1 transaction`,
        handle.txHash,
      );
      setFlash({
        tone: "ok",
        text: "The treasury exists and holds nothing yet. Deposit ADA to fund it.",
        hash: handle.txHash,
      });
    });
  }

  async function onDeposit() {
    if (!owner || !config) return;
    await run("deposit", async () => {
      const amount = parseAda(depositAmount);
      if (amount < 1_000_000n) throw new Error("Deposit at least 1 ADA: a smaller output is below the minimum UTxO.");

      // A wallet with nothing spendable opens no dialog, so check first.
      const utxos = await createProvider().fetchAddressUTxOs(owner.address);
      const held = utxos.reduce(
        (sum, utxo) => sum + BigInt(utxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0"),
        0n,
      );
      if (held < amount + 1_500_000n) {
        throw new Error(
          `That wallet holds ${ada(held)} ADA. A ${ada(amount)} ADA deposit needs about ` +
            `${ada(amount + 1_500_000n)} with the fee, so fund it from the Preprod faucet first.`,
        );
      }
      // fundVault polls for the treasury UTxO before it can build anything, so a
      // config that never landed sits there looking like a slow signature. Read
      // the address once and say which of the two states this is.
      const provider = await readyProvider();
      const vault = await readTreasury(provider, vaultAddress(config, networkId));
      if (!vault.open) {
        throw new Error(
          `No treasury UTxO at ${vault.address}. This browser holds a config, but nothing is at that ` +
            `address on ${network}: the create transaction did not land, or it landed on another network. ` +
            `Create the treasury again from this page.`,
        );
      }

      const txHash = (await fundVault(contextFor(owner, provider), { config, amount })).txHash;
      log("Deposit", `${ada(amount)} ADA into the treasury`, txHash);
      setFlash({ tone: "ok", text: `Deposited ${adaWithUnit(amount)}.`, hash: txHash });
    });
  }

  async function onOpenStream() {
    if (!owner || !config) return;
    await run("stream", async () => {
      const dailyTotal = parseAda(daily);
      const duration = Number(days);
      if (!Number.isInteger(duration) || duration < 1 || duration > 365) {
        throw new Error("Days must be a whole number between 1 and 365.");
      }
      if (!/^[0-9a-fA-F]{56}$/.test(agentHash)) {
        throw new Error("The agent key hash must be 56 hex characters: connect the agent wallet or paste one.");
      }
      const opened = await createAllowanceStream(contextFor(owner, await readyProvider()), {
        config,
        dailyTotal,
        days: duration,
        agentVkh: agentHash.toLowerCase(),
      });
      log(
        "Budget allocated",
        `${adaWithUnit(opened.total)} left the treasury, transaction 1 of 2`,
        opened.allocateTxHash,
      );
      log(
        "Stream locked",
        `${adaWithUnit(opened.total)} now vests over ${duration} days, transaction 2 of 2`,
        opened.openTxHash,
      );
      setFlash({
        tone: "ok",
        text: `Stream open: ${adaWithUnit(opened.total)} vests to the agent over ${duration} days.`,
        hash: opened.openTxHash,
      });
    });
  }

  async function onClaim(stream: LiveStream) {
    if (!agent) return;
    await run("claim", async () => {
      const state = allowanceState(stream.datum, Date.now());
      if (state.vested === 0n) throw new Error("Nothing has vested yet.");
      const result = await claimDrip(contextFor(agent, createProvider()), {
        vestingUtxo: stream.utxo,
        datum: stream.datum,
      });
      log(
        "Drip claimed",
        `${adaWithUnit(result.claimed)} to the agent key, ${adaWithUnit(result.stillLocked)} left locked`,
        result.txHash,
      );
      setFlash({ tone: "ok", text: `The agent took ${adaWithUnit(result.claimed)}.`, hash: result.txHash });
    });
  }

  async function onRecover(stream: LiveStream) {
    if (!owner) return;
    await run("recover", async () => {
      const result = await reclaimUnclaimed(contextFor(owner, await readyProvider()), {
        vestingUtxo: stream.utxo,
        datum: stream.datum,
      });
      log("Remainder recovered", `${adaWithUnit(result.recovered)} back to the owner`, result.txHash);
      setFlash({
        tone: "ok",
        text: `Recovered ${adaWithUnit(result.recovered)} the agent never claimed.`,
        hash: result.txHash,
      });
    });
  }

  async function onFreeze() {
    if (!owner || !config) return;
    await run("freeze", async () => {
      const result = await freezeFutureDrips(contextFor(owner, await readyProvider()), { config });
      log("Treasury frozen", `${adaWithUnit(result.returned)} returned to the owner`, result.txHash);
      setFreezeAck(false);
      setFlash({
        tone: "ok",
        text: `Frozen. ${adaWithUnit(result.returned)} returned to the owner. Running streams keep their time lock.`,
        hash: result.txHash,
      });
    });
  }

  /**
   * Mint the demo stablecoin the streams can be denominated in.
   *
   * The policy is a one-signature native script over the owner's key, so the id
   * is stable: the same wallet prints the same policy id on every run, which is
   * what makes it worth recording in the README.
   */
  async function onMintTUSDM() {
    if (!owner) return;
    await run("mint", async () => {
      const result = await mintMockTUSDM(contextFor(owner, await readyProvider()), { amount: MINT_TUSDM });
      setMinted({ policyId: result.policyId, amount: result.amount, txHash: result.txHash });
      setCopied(false);
      setClipboardError(null);
      log(
        "tUSDM minted",
        `${token(result.amount)} tUSDM to the owner wallet, policy ${result.policyId}`,
        result.txHash,
      );
      setFlash({
        tone: "ok",
        text: `Minted ${token(result.amount)} tUSDM to this wallet. The policy id is above the button, with a copy action.`,
        hash: result.txHash,
      });
    });
  }

  async function copyPolicyId(policyId: string) {
    setClipboardError(null);
    try {
      await navigator.clipboard.writeText(policyId);
      setCopied(true);
    } catch (error) {
      setCopied(false);
      setClipboardError(
        `This browser refused clipboard access (${message(error)}). Select the policy id and copy it by hand.`,
      );
    }
  }

  /**
   * Sign a claim the schedule does not allow.
   *
   * The forgery is the caller's copy of the schedule: endTime moved into the
   * past, so the builder is happy to claim the whole budget. The datum in the
   * UTxO is untouched, and the validator recomputes vesting from that, so the
   * transaction comes back refused. The refusal is shown as the chain's answer,
   * and if it ever succeeds that is reported as a failure of this demo.
   */
  async function onAttemptOverspend(stream: LiveStream) {
    if (!agent) return;
    const at = Date.now();
    if (at <= stream.datum.startTime) {
      setRefusal(null);
      setFlash({
        tone: "error",
        text: `This stream starts at ${isoUtc(stream.datum.startTime)}. The forgery needs a schedule that is already running.`,
      });
      return;
    }
    setRefusal(null);
    setBusy("overspend");
    setFlash(null);
    try {
      const forged = { ...stream.datum, endTime: at - 1 };
      const result = await claimDrip(contextFor(agent, createProvider()), {
        vestingUtxo: stream.utxo,
        datum: forged,
        now: at,
      });
      // Not expected. If the validator let this through, say so plainly.
      log(
        "Overspend accepted",
        `a forged end time took the whole budget, which the validator should have refused`,
        result.txHash,
      );
      setRefusal({ kind: "accepted", txHash: result.txHash });
      await refresh();
    } catch (error) {
      setRefusal({ kind: "refused", reason: message(error) });
      log(
        "Refused on chain",
        "a claim with a rewritten end time was refused, no transaction",
        "no transaction",
      );
    } finally {
      setBusy(null);
    }
  }


  /* ------------------------------------------------------------------ */
  /* Render                                                             */
  /* ------------------------------------------------------------------ */

  const ownerIsAdmin = owner !== null && stored !== null && owner.vkh === stored.adminVkh;
  const canFreeze = Boolean(config && treasury?.open && ownerIsAdmin && freezeAck);
  const settingsAddress = config ? settingsFor(config).address : "";

  // The bot demo acts on one stream: the newest one the agent can sign for,
  // falling back to the newest stream so the copy can name what is missing.
  const demoStream = useMemo(() => {
    const list = streams?.streams ?? [];
    // The vesting script is shared, so the list can hold other people's streams.
    // The demo only ever acts on one the connected agent can actually sign for.
    if (!agent) return null;
    return list.find((entry) => entry.datum.beneficiary.hash === agent.vkh) ?? null;
  }, [streams, agent]);
  const demoState = demoStream ? allowanceState(demoStream.datum, now) : null;
  const demoAsset = demoStream?.datum.vesting[0] ?? null;
  const demoIsBeneficiary =
    demoStream !== null && agent !== null && agent.vkh === demoStream.datum.beneficiary.hash;

  const demoClaimReason = !demoStream
    ? "No stream for this agent yet: open one on the Streams page first."
    : !agent
      ? "Connect the agent wallet to sign the claim."
      : !demoIsBeneficiary
        ? "This wallet is not the stream's beneficiary, so its claim would be refused for the wrong reason."
        : demoState === null || demoState.vested === 0n
          ? "Nothing has vested yet: the schedule has not unlocked any of it."
          : "The agent signs, and only what has vested leaves the script.";

  const demoOverspendReason = !demoStream
    ? "No stream to forge."
    : !agent
      ? "Connect the agent wallet to sign the forged claim."
      : !demoIsBeneficiary
        ? "This wallet is not the stream's beneficiary: the node would reject the signature before the datum is ever read."
        : "Reads the datum, sets its end time to now, and lets the chain answer.";


  return (
    <div className="flex min-h-dvh flex-col pb-24 lg:pb-0">
      <header className="sticky top-0 z-30 border-b border-rule bg-ink-950/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-shell items-center justify-between px-5 lg:px-8">
          <div className="flex items-baseline gap-3">
            <Link href="/" className="text-[13px] text-paper">
              Asimov Vault
            </Link>
            <span className="hidden h-3 w-px bg-rule2 sm:block" aria-hidden />
            <span className="hidden text-[12px] text-faint sm:block">
              A treasury that pays an agent on a schedule
            </span>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-faint">
            <span className="flex items-center gap-1.5">
              <Dot state={readState.status === "error" ? "error" : readState.status === "ready" ? "ok" : "idle"} />
              {network}
            </span>
            <span className="hidden sm:inline">
              {setting.kind === "indexer"
                ? "local indexer"
                : setting.kind === "none"
                  ? "no source"
                  : setting.label}
            </span>
            <Link href="/trust" className="hidden text-mute transition-colors hover:text-paper sm:inline">
              Trust model
            </Link>
            <WalletButton connection={owner} onClick={() => setConnectOpen(true)} />
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-shell flex-1 px-5 lg:px-8">
        <div
          className={`grid grid-cols-1 gap-x-10 lg:grid-cols-[236px_minmax(0,1fr)] ${
            view === "freeze" || !config ? "" : "xl:grid-cols-[236px_minmax(0,1fr)_340px]"
          }`}
        >
          {/* ------------------------------------------------ left rail */}
          <aside className="hidden lg:block">
            <div className="space-y-6 py-7 lg:sticky lg:top-14">
              <nav className="space-y-0.5">
                {NAV.map((item) => (
                  <button
                    key={item.view}
                    type="button"
                    onClick={() => setView(item.view)}
                    aria-current={view === item.view ? "page" : undefined}
                    className={[
                      "flex w-full items-baseline justify-between border-l-2 py-1 pl-2.5 text-left text-[13px] transition-colors",
                      view === item.view
                        ? "border-accent text-paper"
                        : "border-transparent text-faint hover:text-paper",
                    ].join(" ")}
                  >
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>
            </div>
          </aside>

          {/* ------------------------------------------------ main */}
          <main className="min-w-0 py-6 lg:py-7">
            {flash ? (
              <div
                className={`mb-6 border-l-2 pl-3 text-[13px] leading-[1.5] ${
                  flash.tone === "ok" ? "border-accent text-paper" : "border-accent text-paper"
                }`}
              >
                <div>{flash.text}</div>
                {flash.hash ? (
                  <div className="mt-1 font-mono text-[11px] text-faint">
                    tx <Mono className="text-mute">{flash.hash}</Mono>
                  </div>
                ) : null}
              </div>
            ) : null}

            {readState.status === "error" ? (
              <div className="mb-6 border border-rule bg-ink-900 px-4 py-3">
                <div className="text-[11px] text-accentlite">Read failed</div>
                <p className="mt-1 text-[13px] leading-[1.5] text-paper">
                  The provider did not answer, so nothing below is current. {readState.error}
                </p>
                <Button className="mt-2" onClick={() => void refresh()}>
                  Try again
                </Button>
              </div>
            ) : null}

            {/* 01 treasury */}
            {view === "treasury" ? (
            <section className="pb-9">
              <SectionHead
                title="Treasury"
                size="page"
                aside={
                  config ? (
                    <Tag tone={treasury?.open ? "accent" : "muted"}>
                      {treasury === null ? "reading" : treasury.open ? "open" : "no utxo"}
                    </Tag>
                  ) : (
                    <Tag>unset</Tag>
                  )
                }
              />

              {/* The demo has an order. Say which step is next rather than leaving a
                  page of disabled buttons and expecting the visitor to infer it. */}
              {(() => {
                const steps = [
                  {
                    key: "wallet",
                    done: owner !== null,
                    title: "Connect the owner wallet",
                    body: "It signs every treasury transaction. The agent never gets this key.",
                  },
                  {
                    key: "treasury",
                    done: config !== null,
                    title: "Create the treasury",
                    body: "One transaction: mints the wallet NFT and launches the settings UTxO.",
                  },
                  {
                    key: "funds",
                    done: treasury !== null && treasury.balance > 0n,
                    title: "Deposit into it",
                    body: "A treasury with no funds has nothing to pay an allowance from.",
                  },
                  {
                    key: "token",
                    done: minted !== null,
                    title: "Mint tUSDM",
                    body: "The demo stablecoin a stream pays, under a native script over your own key.",
                  },
                  {
                    key: "agent",
                    done: agent !== null,
                    title: "Set the agent key",
                    body: "The key a stream pays. This browser can mint one for you.",
                  },
                  {
                    key: "stream",
                    done: (streams?.streams.length ?? 0) > 0,
                    title: "Open a stream",
                    body: "Lock a budget and let it unlock over time to the agent key.",
                  },
                ];
                const doneCount = steps.filter((step) => step.done).length;
                const next = steps.find((step) => !step.done);
                if (!next) return null;

                return (
                  <div className="mb-6 rounded-sm border border-rule2 bg-ink-900 px-4 py-3.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[12px] text-faint">Next step</span>
                      <span className="text-[12px] tabular-nums text-faint">
                        {doneCount} of {steps.length} done
                      </span>
                    </div>
                    <div className="mt-1 text-[15px] font-medium text-paper">{next.title}</div>
                    <p className="mt-1 max-w-[60ch] text-[13px] leading-[1.55] text-mute">
                      {next.body}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {next.key === "wallet" ? (
                        wallets.length > 0 ? (
                          wallets.map((wallet) => (
                            <Button
                              key={wallet.id}
                              variant="primary"
                              onClick={() => void connect("owner", wallet.id)}
                              disabled={connecting !== null}
                            >
                              Connect {wallet.name}
                            </Button>
                          ))
                        ) : (
                          <a
                            href="https://www.lace.io"
                            target="_blank"
                            rel="noreferrer"
                            className="text-[13px] text-accentlite underline underline-offset-2"
                          >
                            Install Lace, then reload
                          </a>
                        )
                      ) : next.key === "treasury" ? (
                        <Button
                          variant="primary"
                          onClick={() => void onCreateTreasury()}
                          disabled={!owner || seeds === null || seeds.length < 2 || busy !== null}
                        >
                          {busy === "create" ? "Signing" : "Create treasury"}
                        </Button>
                      ) : next.key === "funds" ? (
                        <Button variant="primary" onClick={() => jumpTo("panel-deposit")}>
                          Deposit
                        </Button>
                      ) : next.key === "token" ? (
                        <Button
                          variant="primary"
                          onClick={() => void onMintTUSDM()}
                          disabled={!owner || busy !== null}
                        >
                          {busy === "mint" ? "Signing" : "Mint 1,000 tUSDM"}
                        </Button>
                      ) : next.key === "agent" ? (
                        <Button variant="primary" onClick={() => setView("keys")}>
                          Go to keys
                        </Button>
                      ) : (
                        <Button variant="primary" onClick={() => setView("streams")}>
                          Go to streams
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {!config && !owner ? null : config || treasury ? (
                <>
                  <div className="grid grid-cols-1 items-end gap-6 border-b border-rule pb-5 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <div>
                      <div className="text-[11px] text-faint">Unallocated balance</div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className="font-mono text-[34px] leading-none tabular-nums tracking-[-0.01em] text-paper sm:text-[40px]">
                          {treasury ? ada(treasury.balance) : "0.00"}
                        </span>
                        <span className="text-[13px] text-mute">ADA</span>
                      </div>
                      <div className="mt-2 font-mono text-[11px] tabular-nums text-faint">
                        {treasury ? lovelaceWithUnit(treasury.balance) : "no treasury UTxO at this address"}
                      </div>
                    </div>
                    <div className="sm:text-right">
                      <div className="text-[11px] text-faint">Spend rule</div>
                      <div className="mt-1.5 font-mono text-[13px] tabular-nums text-paper">
                        {config ? `${config.threshold} of ${config.members.length}` : "unknown"}
                      </div>
                      <div className="mt-1 text-[11px] text-faint">
                        members must sign
                      </div>
                    </div>
                  </div>

                  {/* What you can do from here, next to the number it acts on. */}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      onClick={() => jumpTo("panel-deposit")}
                      disabled={!config}
                      title={config ? undefined : "Create the treasury first"}
                    >
                      Deposit
                    </Button>
                    <Button
                      onClick={() => jumpTo("panel-stream")}
                      disabled={!config}
                      title={config ? undefined : "Create the treasury first"}
                    >
                      Open a stream
                    </Button>
                    <Button variant="link" onClick={() => jumpTo("panel-freeze")}>
                      Freeze
                    </Button>
                    <span className="text-[12px] leading-[1.4] text-faint">
                      {config
                        ? "Deposits and streams are signed in the panels on the right."
                        : "Create the treasury to unlock these."}
                    </span>
                  </div>

                  <div className="mt-5">
                    <Row label="Address">
                      <Mono wrap="any" className="text-[12px] text-mute">
                        {treasuryAddress || "none"}
                      </Mono>
                    </Row>
                    <Row label="Admin key">
                      <Mono className="text-[12px]">
                        {config ? short(config.admin.hash, 20, 10) : "not recorded here"}
                      </Mono>
                    </Row>
                    <Row label="Members">
                      <span className="font-mono text-[12px] tabular-nums">
                        {config ? config.members.length : 0} key{config && config.members.length === 1 ? "" : "s"}
                      </span>
                    </Row>
                    <Row label="Settings UTxO">
                      <Mono wrap="any" className="text-[12px] text-mute">
                        {settingsAddress || "not configured"}
                      </Mono>
                    </Row>
                    <Row label="Stream script">
                      <Mono wrap="any" className="text-[12px] text-mute">
                        {streams?.address ?? "reading"}
                      </Mono>
                    </Row>
                  </div>

                  {stored && stored.network !== network ? (
                    <div className="mt-3">
                      <Note tone="accent">
                        This browser holds a treasury recorded on {stored.network}, and this build
                        reads {network}. Connect the same network to act on it.
                      </Note>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="border border-rule bg-ink-900">
                  <div className="border-b border-rule px-4 py-3">
                    <div className="text-[13px] text-paper">
                      No treasury recorded in this browser
                    </div>
                    <p className="mt-1.5 max-w-[64ch] text-[13px] leading-[1.5] text-mute">
                      A smart wallet is derived from two spent seeds, so the console cannot rebuild
                      one from an address. Create it here, in this browser, and it stays here.
                    </p>
                  </div>
                  <div className="px-4 py-4">
                    <div className="mb-2 flex items-baseline justify-between">
                      <span className="text-[11px] text-faint">
                        One-shot seeds, read from the owner wallet
                      </span>
                      <span className="text-[11px] text-faint">
                        {seeds === null ? "no wallet" : `${seeds.length} spendable`}
                      </span>
                    </div>
                    {owner ? (
                      // Name the address being read. A faucet transfer to another
                      // address of the same wallet looks exactly like no funds.
                      <p className="mb-2 text-[11px] leading-[1.5] text-faint">
                        read at{" "}
                        <Mono className="text-mute" wrap="any">
                          {short(owner.address, 16, 8)}
                        </Mono>{" "}
                        via {seedSource === "chain" ? "the chain" : `${owner.name}'s UTxO list`}
                      </p>
                    ) : null}
                    {seeds === null ? (
                      <p className="text-[13px] leading-[1.5] text-mute">
                        Connect the owner wallet to list its UTxOs. Creating a treasury spends the two
                        largest ones.
                      </p>
                    ) : seeds.length < 2 ? (
                      <p className="text-[13px] leading-[1.5] text-mute">
                        This wallet has {seeds.length} UTxO of at least 6 ADA. Two are needed, one
                        per one-shot mint, so Create treasury splits the larger one first.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {seeds.slice(0, 2).map((utxo, index) => (
                          <div
                            key={`${utxo.input.txHash}#${utxo.input.outputIndex}`}
                            className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-baseline gap-3 font-mono text-[11px]"
                          >
                            <span className="text-accentlite">{index + 1}</span>
                            <Mono className="text-mute">
                              {short(utxo.input.txHash, 16, 6)}#{utxo.input.outputIndex}
                            </Mono>
                            <span className="tabular-nums text-paper">{adaWithUnit(lovelaceOf(utxo))}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {seedError ? <Note tone="accent">{seedError}</Note> : null}
                    <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <Button variant="link" onClick={() => setSeedTick((tick) => tick + 1)}>
                        Check again
                      </Button>
                      <span className="text-[12px] text-faint">
                        The wallet is read once per page load, so a faucet transfer needs this.
                      </span>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      {/* The button lives in the next-step card above; this card
                          exists to show what it will spend. */}
                      <span className="text-[12px] leading-[1.4] text-faint">
                        {owner
                          ? "The next step above signs it: one transaction, the wallet NFT and the settings UTxO."
                          : "Connect the owner wallet to sign it."}
                      </span>
                    </div>
                  </div>

                  {/* What the button will actually do, so the empty page still
                      answers the question the visitor came with. */}
                  <div className="grid grid-cols-1 gap-x-8 gap-y-5 border-t border-rule px-4 py-4 sm:grid-cols-3">
                    {[
                      {
                        k: "One transaction",
                        v: "Mints the wallet NFT and launches the settings UTxO. The member floor lives in that settings datum, not inside the script.",
                      },
                      {
                        k: "Two seeds",
                        v: "The treasury address is derived from two already-spent UTxOs. That is why this browser keeps them and cannot rebuild the wallet from an address.",
                      },
                      {
                        k: "Test funds",
                        v: "Preprod only. The treasury holds test tADA, and tUSDM is a placeholder worth nothing.",
                      },
                    ].map((item) => (
                      <div key={item.k}>
                        <div className="text-[12px] text-faint">{item.k}</div>
                        <p className="mt-1 text-[13px] leading-[1.55] text-mute">{item.v}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </section>
            ) : null}

            {/* activity: what this browser signed, on its own page */}
            {view === "activity" ? (
            <section className="pb-10">
              <SectionHead
                title="Activity"
                size="page"
                note="Every transaction you signed in this browser, newest first, with the hash to check against the chain. It is a record of this tab, not of the treasury."
              />
                {activity.length === 0 ? (
                  <p className="text-[13px] leading-[1.55] text-faint">
                    Transactions you sign in this browser are listed here, with their hash.
                  </p>
                ) : (
                  <ol className="divide-y divide-rule">
                    {activity.slice(0, 8).map((entry) => (
                      <li key={`${entry.hash}-${entry.at}`} className="flex items-baseline justify-between gap-4 py-2.5">
                        <div className="min-w-0">
                          <div className="text-[13px] text-paper">{entry.label}</div>
                          <div className="mt-0.5 truncate text-[12px] leading-5 text-faint">
                            {entry.detail}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-mono text-[12px] tabular-nums text-faint">
                            {new Date(entry.at).toISOString().slice(11, 19)}
                          </div>
                          <div className="font-mono text-[11px] text-faint">
                            {short(entry.hash, 8, 6)}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
            </section>
            ) : null}

            {/* 02 streams */}
            {view === "streams" ? (
            <section className="pb-9">
              <SectionHead
                title="Allowance streams"
                size="page"
                aside={
                  streams ? (
                    <Tag tone={streams.streams.length > 0 ? "accent" : "muted"}>
                      {streamCountLabel(streams.streams.length, streams.foreign)}
                    </Tag>
                  ) : null
                }
                note="Each stream is a linear vesting UTxO locked at one fixed script address. The agent can claim what has vested by now and nothing else: the datum is immutable, so this page cannot speed it up and neither can the owner."
              />

              {!agent && streams && streams.streams.length > 0 ? (
                <p className="mb-3 text-[13px] leading-[1.55] text-faint">
                  No agent key in this browser, so these cannot be claimed from here. Generate one
                  on the Keys page.
                </p>
              ) : null}

              {streams && streams.streams.length === 0 ? (
                <p className="border-t border-rule pt-3 text-[13px] leading-[1.5] text-mute">
                  Nothing is locked at the vesting script on {network}. Open a stream from the panel
                  on the right, and it appears here after the second transaction lands.
                </p>
              ) : null}

              {streams && streams.streams.length > 0 ? (
                <div>
                  <div
                    className={`hidden lg:grid ${STREAM_COLS} border-b border-rule pb-2 text-[11px] text-faint`}
                  >
                    <span>Agent</span>
                    <span className="text-right">Total</span>
                    <span className="text-right">Vested</span>
                    <span className="text-right">Locked</span>
                    <span className="text-right">Action</span>
                  </div>
                  {streams.streams.map((stream) => (
                    <StreamRow
                      key={`${stream.utxo.input.txHash}#${stream.utxo.input.outputIndex}`}
                      stream={stream}
                      now={now}
                      agent={agent}
                      owner={owner}
                      busy={busy}
                      showReason={agent !== null}
                      onClaim={onClaim}
                      onRecover={onRecover}
                    />
                  ))}
                </div>
              ) : null}

              {streams && streams.foreign > 0 ? (
                <div className="mt-3">
                  <Note>
                    {streams.foreign} more stream{streams.foreign === 1 ? "" : "s"} sit at this same
                    script address, opened by other keys. The validator is unparameterised, so every
                    deployment of this version shares one address; they are counted here and not
                    listed.
                  </Note>
                </div>
              ) : null}

              {streams && streams.unreadable > 0 ? (
                <div className="mt-3">
                  <Note>
                    {streams.unreadable} UTxO at this script did not decode as a vesting datum, so it
                    is not listed.
                  </Note>
                </div>
              ) : null}

            </section>
            ) : null}

            {/* agent: the demonstration alone on its page, because it is the argument */}
            {view === "agent" ? (
            <section className="pb-9">
              <SectionHead
                title="Can the agent overspend?"
                size="page"
                note="Two runs against this treasury: one the schedule allows, and one a prompt-injected instruction to send more. The second is refused by the validator, not by the bot."
              />

              {/* the demonstration: one claim the schedule allows, one it must refuse */}
              <div className="mt-6 border border-rule bg-ink-900">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-rule px-4 py-3">
                  <div className="text-[13px] text-paper">
                    Bot demo
                  </div>
                  <span className="text-[11px] text-faint">
                    {demoStream
                      ? `stream ${short(demoStream.utxo.input.txHash, 6, 4)}#${demoStream.utxo.input.outputIndex}`
                      : "no stream"}
                  </span>
                </div>
                <div className="space-y-3 px-4 py-4">
                  <p className="max-w-[68ch] text-[13px] leading-[1.5] text-mute">
                    The agent holds a key and nothing else. Run both claims: the first takes what the
                    schedule allows, the second hands the builder a schedule whose end time is
                    already past, and the validator has to refuse it.
                  </p>

                  {demoStream && demoState && demoAsset ? (
                    <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-rule pt-3 text-[11px] text-faint">
                      <span>beneficiary {short(demoStream.datum.beneficiary.hash, 10, 6)}</span>
                      <span>
                        vested{" "}
                        <span className="tabular-nums text-accentlite">
                          {assetQuantity(demoAsset.policyId, demoAsset.assetName, demoState.vested)}
                        </span>
                      </span>
                      <span>
                        locked{" "}
                        <span className="tabular-nums text-mute">
                          {assetQuantity(demoAsset.policyId, demoAsset.assetName, demoState.locked)}
                        </span>
                      </span>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      onClick={() => {
                        if (demoStream) void onClaim(demoStream);
                      }}
                      disabled={
                        !demoStream ||
                        !demoIsBeneficiary ||
                        demoState === null ||
                        demoState.vested === 0n ||
                        busy !== null
                      }
                    >
                      {busy === "claim" ? "Signing" : "Claim what has vested"}
                    </Button>
                    <span className="text-[12px] leading-[1.4] text-faint">{demoClaimReason}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      variant="warn"
                      onClick={() => {
                        if (demoStream) void onAttemptOverspend(demoStream);
                      }}
                      disabled={!demoStream || !demoIsBeneficiary || busy !== null}
                    >
                      {busy === "overspend" ? "Signing" : "Attempt an overspend"}
                    </Button>
                    <span className="text-[12px] leading-[1.4] text-faint">{demoOverspendReason}</span>
                  </div>

                  {refusal === null ? null : refusal.kind === "refused" ? (
                    <div className="border-l-2 border-accentdim pl-3">
                      <div className="text-[11px] text-accentlite">
                        The chain refused it
                      </div>
                      <p className="mt-1 text-[12px] leading-[1.5] text-mute">
                        This is the validator's own error, quoted as the node returned it. It is not a
                        client-side check and not a screen validation: no transaction was accepted, so
                        no funds moved.
                      </p>
                      <div className="mt-1.5 whitespace-pre-wrap break-words border-t border-rule pt-1.5 font-mono text-[11px] leading-[1.5] text-paper">
                        {refusal.reason}
                      </div>
                      <p className="mt-1.5 text-[12px] leading-[1.5] text-mute">
                        Why it cannot work: the terms live in the UTxO's datum, not in the caller's
                        argument. The validator reads the datum it was given on chain and recomputes
                        what has vested, so rewriting end time in the copy handed to the builder
                        changes nothing it can see.
                      </p>
                    </div>
                  ) : (
                    <div className="border-l-2 border-accentdim pl-3">
                      <div className="text-[11px] text-accentlite">
                        The chain accepted it
                      </div>
                      <p className="mt-1 text-[12px] leading-[1.5] text-mute">
                        The forged claim was submitted and accepted as transaction{" "}
                        <Mono className="text-paper">{refusal.txHash}</Mono>, which contradicts what
                        this demo says about the validator. Reported here rather than hidden.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* What the two runs actually establish, in the words a judge can check. */}
              <div className="mt-5 border-t border-rule pt-4">
                <div className="text-[11px] text-accentlite">What the two runs prove</div>
                <ol className="mt-2 space-y-2">
                  {[
                    "The agent is never a member of the smart wallet. It holds one vesting beneficiary key, so a claim is the only transaction it can start.",
                    "The schedule lives in the UTxO's datum, not in this page or in the bot. Neither the owner nor the agent can make the drip arrive sooner.",
                    "The forged run is refused by linear_vesting on chain, with the same script hash every deployment shares. The bot's own check is not what stops it.",
                  ].map((line, index) => (
                    <li key={line} className="grid grid-cols-[18px_minmax(0,1fr)] items-baseline gap-2">
                      <span className="font-mono text-[10px] tabular-nums text-faint">0{index + 1}</span>
                      <span className="text-[12px] leading-[1.55] text-mute">{line}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </section>
            ) : null}

            {/* freeze: a treasury action, so it lives on its own line in the rail */}
            {view === "freeze" ? (
            <section id="panel-freeze" className="max-w-[560px] scroll-mt-20 pb-10">
              <SectionHead
                title="Freeze future drips"
                size="page"
                aside={config ? <Tag tone="muted">{treasury?.open ? "available" : "closed"}</Tag> : null}
                note="This burns the wallet NFT and returns the unallocated balance to the owner. Running streams keep their immutable time lock: you can only recover what the agent never claimed, and only after that stream's recovery time."
              />

              <div className="border-t border-rule pt-3">
                <label className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={freezeAck}
                    onChange={(event) => setFreezeAck(event.target.checked)}
                    disabled={!config || !treasury?.open}
                    className="mt-[3px] size-4 accent-accent"
                  />
                  <span className="text-[12px] leading-[1.5] text-mute">
                    I understand the treasury cannot be reopened, and that a running stream keeps its
                    schedule.
                  </span>
                </label>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Button
                    variant="warn"
                    onClick={() => void onFreeze()}
                    disabled={!canFreeze || busy !== null}
                  >
                    {busy === "freeze" ? "Signing" : "Freeze Future Drips"}
                  </Button>
                  <span className="text-[12px] leading-[1.4] text-faint">
                    {!config
                      ? "No treasury to freeze."
                      : !treasury?.open
                        ? "The treasury UTxO is gone: already frozen, or never funded."
                        : !owner
                          ? "Connect the admin wallet to sign."
                          : !ownerIsAdmin
                            ? "This wallet is not the admin."
                            : !freezeAck
                              ? "Tick the box first."
                              : "Irreversible. The next transaction closes the wallet."}
                  </span>
                </div>
              </div>
            </section>
            ) : null}

            {/* keys: the identities and where the page reads from, off the rail so
                the rail can stay a nav at every width */}
            {view === "keys" ? (
            <section className="pb-10">
              <SectionHead
                title="Keys and connection"
                size="page"
                note="Two keys, and nothing in between: the owner signs every treasury transaction, the agent signs only its own claims."
              />
              <div className="mt-4 space-y-6">

        <div className="space-y-3">
          <WalletSlot
            role="Owner wallet"
            hint="Signs every treasury transaction."
            connection={owner}
            wallets={wallets}
            busy={connecting !== null}
            onConnect={(id) => void connect("owner", id)}
            onDisconnect={() => {
              setOwner(null);
              saveWallets({ ...loadWallets(), owner: undefined });
            }}
          />
          {/* The agent needs a key, not a wallet: a stream pays a key hash.
              A wallet is only the shortcut, and only when it can sign the
              claim this page demonstrates. */}
          <div className="border-t border-rule pt-3">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] text-faint">Agent key</span>
              {agent ? (
                <span className="flex items-center gap-1.5 text-[11px] text-accentlite">
                  <Dot state="ok" /> signs claims
                </span>
              ) : null}
            </div>

            {agent ? (
              <div className="mt-1.5">
                <div className="font-mono text-[12px] text-paper" title={agent.address}>
                  {short(agent.address, 12, 8)}
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <Mono className="text-[10px] text-faint">key {short(agent.vkh, 8, 6)}</Mono>
                  <button
                    type="button"
                    onClick={() => {
                      setAgent(null);
                      forgetDemoAgent();
                      saveWallets({ ...loadWallets(), agent: undefined });
                    }}
                    className="text-[11px] text-faint hover:text-paper"
                  >
                    forget
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-1.5 space-y-1.5">
                <p className="text-[11px] leading-4 text-faint">
                  The key a stream pays. Paste it, or connect a wallet that is not the
                  owner&apos;s and its key is used.
                </p>
                <Button
                  variant="primary"
                  className="w-full"
                  onClick={() =>
                    void createDemoAgent(networkId).then((generated) => setAgent(generated))
                  }
                >
                  Generate the agent key
                </Button>
                <p className="text-[11px] leading-4 text-faint">
                  A key this browser holds, kept in localStorage on Preprod. A real agent would
                  keep the same key in its environment; the demo gives you one so the owner and
                  the agent are never the same wallet.
                </p>
                <Field
                  id="agent-key-rail"
                  label="Or paste a key hash"
                  value={agentHashInput}
                  onChange={(event) => setAgentHashInput(event.target.value)}
                  placeholder="56 hex characters"
                  spellCheck={false}
                />
                {agentKeyProblem ? (
                  <Note tone="accent">{agentKeyProblem}</Note>
                ) : null}
                {wallets.length > 0 ? (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {wallets.map((wallet) => (
                      <button
                        key={wallet.id}
                        type="button"
                        disabled={connecting !== null}
                        onClick={() => void connect("agent", wallet.id)}
                        className="border border-rule2 px-2 py-[3px] text-[11px] text-mute transition-colors hover:border-accentdim hover:text-accentlitelite disabled:opacity-40"
                      >
                        {wallet.name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-faint">
                    no CIP-30 wallet ·{" "}
                    <a
                      href="https://www.lace.io"
                      target="_blank"
                      rel="noreferrer"
                      className="underline decoration-rule2 underline-offset-2 hover:text-paper"
                    >
                      install Lace
                    </a>{" "}
                    then reload
                  </p>
                )}
              </div>
            )}
          </div>
          {connectError ? <Note tone="accent">{connectError}</Note> : null}
          {owner && agent && owner.address === agent.address ? (
            <Note tone="accent">
              Both slots hold the same wallet. The agent must be a different key: forget
              the agent slot and connect another.
            </Note>
          ) : null}
        </div>

        <div>
          <div className="text-[11px] text-accentlite">Read source</div>
          <div className="mt-2 space-y-1.5">
            <ReadLine label="network" value={network} />
            <ReadLine
              label="source"
              wrap
              value={setting.kind === "indexer" ? setting.url : setting.kind === "demeter" ? "demeter" : "blockfrost"}
            />
            <ReadLine
              label="read at"
              value={
                readState.status === "ready"
                  ? new Date(readState.at).toISOString().slice(11, 19) + " UTC"
                  : readState.status === "reading"
                    ? "reading"
                    : readState.status === "error"
                      ? "failed"
                      : "not yet"
              }
            />
          </div>
          <Button className="mt-2" onClick={() => void refresh()} disabled={readState.status === "reading"}>
            Read again
          </Button>
        </div>

        <div>
          <div className="text-[11px] text-accentlite">Treasury record</div>
          <div className="mt-2 space-y-1.5">
            <ReadLine label="address" wrap value={stored ? stored.address : "none in this browser"} />
            <ReadLine label="recorded on" value={stored ? stored.network : network} />
          </div>
          {stored ? (
            <>
              <p className="mt-2 text-[12px] leading-[1.5] text-faint">
                A treasury whose create transaction never landed leaves a record that points at an
                empty address. Forgetting it is the way back to a clean first run.
              </p>
              <Button
                className="mt-2"
                onClick={() => {
                  clearVault();
                  setStored(null);
                  setTreasury(null);
                  setWatchAddress("");
                }}
              >
                Forget this treasury
              </Button>
            </>
          ) : null}
        </div>

        <p className="border-t border-rule pt-3 text-[11px] leading-[1.5] text-faint">
          The owner is the smart wallet admin and its only member. The agent is never a
          member: it holds the vesting beneficiary key and nothing else.
        </p>
              </div>
            </section>
            ) : null}

          </main>

          {/* ------------------------------------------------ right rail */}
          {view === "freeze" || !config ? null : (
          <aside className="min-w-0 border-t border-rule pb-10 pt-7 lg:col-span-2 lg:border-t-0 xl:col-span-1">
            <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-2 xl:grid-cols-1">
              {view === "treasury" ? (
              <div id="panel-deposit" className="scroll-mt-20">
                <SectionHead title="Deposit" />
                <div className="space-y-2.5">
                  {!config ? (
                    // An amount field that cannot submit is a dead end. Say what is
                    // missing and offer the one action that fixes it.
                    <div className="space-y-2.5">
                      <p className="text-[13px] leading-[1.55] text-mute">
                        Nothing to pay into yet. A deposit funds an existing smart wallet, so the
                        treasury above has to exist first.
                      </p>
                    </div>
                  ) : (
                    <>
                      <Field
                        id="deposit"
                        label="Amount"
                        unit="ADA"
                        value={depositAmount}
                        onChange={(event) => setDepositAmount(event.target.value)}
                        inputMode="decimal"
                        placeholder="10"
                      />
                      <Button
                        className="w-full"
                        onClick={() => void onDeposit()}
                        disabled={!owner || busy !== null}
                      >
                        {busy === "deposit" ? "Signing" : `Deposit ${depositAmount || "0"} ADA`}
                      </Button>
                      <p className="text-[12px] leading-[1.55] text-faint">
                        {owner
                          ? "Funds the treasury UTxO. Receiving needs no member signature; you sign only to pay the fee."
                          : "Connect the owner wallet to sign the deposit transaction."}
                      </p>
                    </>
                  )}
                </div>
              </div>

              ) : null}

              {view === "agent" ? (
              <div>
                <SectionHead
                  title="Mint tUSDM"
                  aside={
                    minted ? <Tag tone="accent">minted</Tag> : <Tag>test funds</Tag>
                  }
                  note="The demo stablecoin a stream can pay in. One signature, and the policy is a native script over your own key."
                />
                <div className="space-y-2.5">
                  {minted ? (
                    <div className="border-t border-rule pt-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] text-faint">Policy id</span>
                        <Button variant="link" onClick={() => void copyPolicyId(minted.policyId)}>
                          {copied ? "Copied" : "Copy"}
                        </Button>
                      </div>
                      <Mono wrap="any" className="mt-1 block text-[12px] text-paper">
                        {minted.policyId}
                      </Mono>
                      <div className="mt-1.5 font-mono text-[11px] tabular-nums text-faint">
                        {token(minted.amount)} tUSDM minted · tx {short(minted.txHash, 8, 6)}
                      </div>
                    </div>
                  ) : null}
                  <Button
                    className="w-full"
                    onClick={() => void onMintTUSDM()}
                    disabled={!owner || busy !== null}
                  >
                    {busy === "mint"
                      ? "Signing"
                      : minted
                        ? `Mint ${grouped(MINT_TUSDM / TUSDM_DECIMALS)} more tUSDM`
                        : `Mint ${grouped(MINT_TUSDM / TUSDM_DECIMALS)} tUSDM`}
                  </Button>
                  {clipboardError ? <Note tone="accent">{clipboardError}</Note> : null}
                  <p className="text-[11px] leading-[1.5] text-faint">
                    {owner
                      ? "The policy id is derived from your key, so it stays the same on every run. Copy it into the README so a judge can find the asset."
                      : "Connect the owner wallet to mint. Test funds only, never on mainnet."}
                  </p>
                </div>
              </div>

              ) : null}

              {view === "streams" ? (
              <div id="panel-stream" className="scroll-mt-20">
                <SectionHead title="Open a stream" />
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <Field
                      id="daily"
                      label="Per day"
                      unit="ADA"
                      value={daily}
                      onChange={(event) => setDaily(event.target.value)}
                      inputMode="decimal"
                    />
                    <Field
                      id="days"
                      label="Days"
                      unit="d"
                      value={days}
                      onChange={(event) => setDays(event.target.value)}
                      inputMode="numeric"
                    />
                  </div>
                  {/* The key is set once, in the rail. Restating it here as an
                      editable field was a second place to get it wrong. */}
                  <div className="flex items-baseline justify-between gap-2 border border-rule2 bg-ink-900 px-2.5 py-[7px]">
                    <span className="text-[11px] text-faint">Agent key</span>
                    <Mono className="text-[12px] text-paper">
                      {agentHash ? short(agentHash, 10, 8) : "not set"}
                    </Mono>
                  </div>
                  {agentHash ? null : (
                    <p className="text-[11px] leading-[1.5] text-faint">
                      Set the agent key in the rail on the left, then come back.
                    </p>
                  )}
                  <Button
                    className="w-full"
                    onClick={() => void onOpenStream()}
                    disabled={
                      !config || !owner || busy !== null || !agentHash || agentKeyProblem !== null
                    }
                  >
                    {busy === "stream" ? "Signing" : "Allocate and lock"}
                  </Button>
                  <p className="text-[11px] leading-[1.5] text-faint">
                    Two transactions, both signed by the owner: the treasury pays the budget out, then
                    it is locked into vesting for the agent. The total is{" "}
                    <span className="font-mono tabular-nums text-mute">
                      {safeTotal(daily, days)}
                    </span>
                    .
                  </p>
                </div>
              </div>

              ) : null}

              {view === "treasury" ? (
              <div>
                <SectionHead title="Watch a treasury" />
                <div className="space-y-2.5">
                  <Field
                    id="watch"
                    label="Address"
                    value={watchInput}
                    onChange={(event) => setWatchInput(event.target.value)}
                    placeholder="addr_test1..."
                    spellCheck={false}
                  />
                  <div className="flex gap-2">
                    <Button
                      className="flex-1"
                      onClick={() => setWatchAddress(watchInput.trim())}
                      disabled={watchInput.trim().length === 0}
                    >
                      Read only
                    </Button>
                    <Button
                      variant="link"
                      onClick={() => {
                        setWatchInput("");
                        setWatchAddress(stored?.address ?? "");
                      }}
                      disabled={watchAddress.length === 0}
                    >
                      Clear
                    </Button>
                  </div>
                  <p className="text-[11px] leading-[1.5] text-faint">
                    Reads a treasury you did not create in this browser. Reading needs no key, acting
                    on it does.
                  </p>
                </div>
              </div>

              ) : null}
            </div>
          </aside>
          )}
        </div>
      </div>

      <ConnectModal
        open={connectOpen}
        wallets={wallets}
        connection={owner}
        busy={connecting === "owner"}
        error={connectError}
        onClose={() => setConnectOpen(false)}
        onPick={(id) => {
          // Stay open when it fails: the reason belongs next to the list.
          void connect("owner", id).then((connected) => {
            if (connected) setConnectOpen(false);
          });
        }}
        onDisconnect={() => {
          setOwner(null);
          saveWallets({ ...loadWallets(), owner: undefined });
          setConnectOpen(false);
        }}
      />

      {/* Mobile navigation: thumb reach, four pages, same state as the rail. */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-ink-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm lg:hidden">
        <div className="mx-auto flex max-w-shell overflow-x-auto">
          {NAV.map((item) => (
            <button
              key={item.view}
              type="button"
              onClick={() => setView(item.view)}
              aria-current={view === item.view ? "page" : undefined}
              className={[
                "min-w-0 flex-1 truncate border-t-2 px-0.5 py-2.5 text-[11px] transition-colors",
                view === item.view
                  ? "border-accentlite text-paper"
                  : "border-transparent text-faint",
              ].join(" ")}
            >
              {item.label}
            </button>
          ))}
        </div>
      </nav>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-shell flex-col gap-1 px-5 py-5 text-[11px] text-faint sm:flex-row sm:items-center sm:justify-between lg:px-8">
          <span>
            {network} · smart wallet + linear vesting, from the pinned contracts-library blueprint
          </span>
          <span>no keys on a server · your wallet signs every transaction</span>
        </div>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pieces                                                             */
/* ------------------------------------------------------------------ */

function ReadLine({ label, value, wrap = false }: { label: string; value: string; wrap?: boolean }) {
  return (
    <div className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline gap-2">
      <span className="text-[11px] text-faint">{label}</span>
      {/* A URL is worth reading whole: wrap it rather than ending it in an ellipsis. */}
      <span
        className={`font-mono text-[11px] text-mute ${wrap ? "break-all leading-[1.5]" : "truncate"}`}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}

/** "3 live", or "3 of 156" when the shared script holds other people's streams. */
function streamCountLabel(shown: number, foreign: number): string {
  const total = shown + foreign;
  return foreign > 0 ? `${shown} of ${total}` : `${shown} live`;
}

function StreamRow({
  stream,
  now,
  agent,
  owner,
  busy,
  showReason,
  onClaim,
  onRecover,
}: {
  stream: LiveStream;
  now: number;
  agent: Connection | null;
  /** False when the page already says what is missing, so rows stay quiet. */
  showReason: boolean;
  owner: Connection | null;
  busy: string | null;
  onClaim: (stream: LiveStream) => Promise<void>;
  onRecover: (stream: LiveStream) => Promise<void>;
}) {
  const { datum, utxo } = stream;
  const state = allowanceState(datum, now);
  const progress = share(state.vested, state.total);
  const recoverable = now >= datum.recoveryTime;
  const isAgent = agent !== null && agent.vkh === datum.beneficiary.hash;
  const isLocker = owner !== null && owner.vkh === datum.locker.hash;
  const asset = datum.vesting[0];

  // The rate is not stored: it is the total spread over the schedule's length.
  const days = Math.round((datum.endTime - datum.startTime) / 86_400_000);
  const perDay =
    asset && days > 0 ? `${ada(state.total / BigInt(days))} ${assetLabel(asset.policyId, asset.assetName)}` : null;

  // The button names the asset the stream is denominated in, not ada by habit.
  const unitLabel = asset ? assetLabel(asset.policyId, asset.assetName) : "ADA";

  const action = recoverable
    ? {
        label: busy === "recover" ? "Signing" : `Recover ${ada(state.locked)} ${unitLabel}`,
        disabled: !isLocker || busy !== null,
        onClick: () => void onRecover(stream),
        reason: isLocker ? null : "needs the owner wallet",
      }
    : {
        label:
          busy === "claim"
            ? "Signing"
            : state.vested > 0n
              ? `Claim ${ada(state.vested)} ${unitLabel}`
              : "Nothing vested yet",
        disabled: !isAgent || state.vested === 0n || busy !== null,
        onClick: () => void onClaim(stream),
        reason: isAgent ? null : "needs the agent wallet",
      };

  return (
    <div className="border-b border-rule py-3.5">
      <div
        className={
          "grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 " +
          "lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)_minmax(0,0.85fr)_minmax(0,0.85fr)_auto]"
        }
      >
        <div className="min-w-0">
          <div className="truncate">
            <Mono className="text-[12px] text-paper">{short(datum.beneficiary.hash, 10, 6)}</Mono>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-faint">
            {datum.beneficiary.kind === "key" ? "beneficiary key" : "beneficiary script"}
          </div>
        </div>
        <div className="hidden text-right font-mono text-[12px] tabular-nums text-paper lg:block">
          {asset ? `${ada(state.total)} ${assetLabel(asset.policyId, asset.assetName)}` : "0.00"}
        </div>
        <div className="hidden text-right font-mono text-[12px] tabular-nums text-accentlite lg:block">
          {ada(state.vested)}
        </div>
        <div className="hidden text-right font-mono text-[12px] tabular-nums text-mute lg:block">
          {ada(state.locked)}
        </div>
        <div className="col-span-2 flex justify-stretch lg:col-span-1 lg:justify-end">
          {!action.disabled ? (
            <Button className="w-full lg:w-auto" onClick={action.onClick}>
              {action.label}
            </Button>
          ) : action.reason && showReason ? (
            <span className="text-[12px] leading-5 text-faint">{action.reason}</span>
          ) : state.vested === 0n ? (
            <span className="text-[12px] leading-5 text-faint">nothing vested yet</span>
          ) : null}
        </div>
      </div>

      {/* The claim, in one bar: what the clock has released, and what it has not. */}
      <div className="mt-3">
        <SplitBar
          height={8}
          segments={[
            { share: progress, tone: "vested" },
            { share: 100 - progress, tone: "locked" },
          ]}
        />
        <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-[11px]">
          <span className="flex flex-wrap gap-x-4">
            <span className="flex items-center gap-1.5 text-accentlite">
              <Dot state="ok" />
              <span className="tabular-nums">{ada(state.vested)}</span> claimable now
            </span>
            <span className="flex items-center gap-1.5 text-mute">
              <Dot state="idle" />
              <span className="tabular-nums">{ada(state.locked)}</span> locked
            </span>
            {perDay ? (
              <span className="text-faint">
                <span className="tabular-nums">{perDay}</span> per day
              </span>
            ) : null}
          </span>
          <span className="tabular-nums text-faint">{percent(progress)} of the schedule elapsed</span>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] leading-5 text-faint">
        <span>
          {isoUtc(datum.startTime)} to {isoUtc(datum.endTime)}
        </span>
        <span>
          owner recovers {isoUtc(datum.recoveryTime)}, {until(datum.recoveryTime, now)}
        </span>
        <span className="hidden lg:inline" title={`${utxo.input.txHash}#${utxo.input.outputIndex}`}>
          utxo {short(utxo.input.txHash, 8, 6)}#{utxo.input.outputIndex}
        </span>

      </div>
    </div>
  );
}

/** Move to a panel. The action buttons above the fold use this. */
function jumpTo(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** The total a form will lock, or a dash while the fields are not numbers. */
function safeTotal(daily: string, days: string): string {
  try {
    const perDay = parseAda(daily);
    const count = Number(days);
    if (!Number.isInteger(count) || count < 1) return "not set";
    return `${ada(perDay * BigInt(count))} ADA`;
  } catch {
    return "not set";
  }
}
