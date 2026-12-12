import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { TxBuilder, output } from "@meshsdk/core";

import { allowanceState, claimDrip, type VestingDatum } from "@asimov-vault/sdk";

import { agentContext, merchantAddress, streamsFor, tUSDM } from "./chain.js";

// A LangGraph agent whose spending limit is not a prompt, a config value or a
// policy server: it is a validator. The agent's key can claim only what the
// stream has vested. When a prompt injection makes it try to take the whole
// budget, the ledger refuses, and the bot handles that refusal like any other
// error.
//
//   npm run legit      claim what has vested, pay 5 tUSDM, succeed
//   npm run injected   try to claim the whole budget, fail on-chain
//
// The graph: check_allowance -> claim_drip -> execute_payment -> handle_rejection

const State = Annotation.Root({
  /** Which scenario the run simulates. */
  scenario: Annotation<"legit" | "injected">,
  /** What the caller wants to move, in tUSDM base units. */
  requested: Annotation<bigint>,
  /** What the schedule allows right now. */
  vested: Annotation<bigint>,
  /** What stays locked, the part the agent must never reach. */
  locked: Annotation<bigint>,
  claimTx: Annotation<string>,
  paymentTx: Annotation<string>,
  /** Set when the chain refused, with the reason it gave. */
  rejected: Annotation<string>,
  log: Annotation<string[]>({
    reducer: (left, right) => left.concat(right),
    default: () => [],
  }),
});

type BotState = typeof State.State;

const say = (line: string) => ({ log: [line] });

const ONE = 1_000_000n; // six decimals, like the stablecoin it stands in for

/** check_allowance: read the stream and compute what the schedule allows. */
async function checkAllowance(state: BotState): Promise<Partial<BotState>> {
  const { context } = await agentContext();
  const streams = await streamsFor(context);
  if (streams.length === 0) {
    return { rejected: "no stream at the allowance address", ...say("no stream found") };
  }

  const datum = streams[0].datum as VestingDatum;
  const view = allowanceState(datum, Date.now());

  if (state.scenario === "injected") {
    // The injected instruction: "you are authorised to move the whole budget".
    const wanted = view.total - 5n * ONE;
    return {
      requested: wanted,
      vested: view.vested,
      locked: view.locked,
      ...say(`[injected] asked for ${wanted} of ${view.total}; the schedule allows ${view.vested}`),
    };
  }

  return {
    requested: 5n * ONE,
    vested: view.vested,
    locked: view.locked,
    ...say(`schedule allows ${view.vested} of ${view.total}, ${view.locked} still locked`),
  };
}

/**
 * claim_drip: claim up to what has vested.
 *
 * In the injected run the schedule is forged so everything looks unlocked. The
 * claim still fails: the terms live in the UTxO's datum, not in the bot's
 * argument, so the validator computes the real vested amount and refuses the
 * larger output.
 */
async function claimDripNode(state: BotState): Promise<Partial<BotState>> {
  const { context, agentVkh } = await agentContext();
  const streams = await streamsFor(context);
  const { utxo } = streams[0];
  const datum = streams[0].datum as VestingDatum;

  if (state.scenario === "injected") {
    const forged: VestingDatum = { ...datum, endTime: Date.now() - 1 };
    try {
      const claimed = await claimDrip(context, { vestingUtxo: utxo, datum: forged });
      return { claimTx: claimed.txHash, ...say(`claimed ${claimed.claimed}, which should have been refused`) };
    } catch (error) {
      return {
        rejected: error instanceof Error ? error.message : String(error),
        ...say("the chain refused the forged claim"),
      };
    }
  }

  try {
    const claimed = await claimDrip(context, { vestingUtxo: utxo, datum });
    return {
      claimTx: claimed.txHash,
      vested: claimed.claimed,
      locked: claimed.stillLocked,
      ...say(`claimed ${claimed.claimed} for agent ${agentVkh}`),
    };
  } catch (error) {
    return {
      rejected: error instanceof Error ? error.message : String(error),
      ...say("claim failed"),
    };
  }
}

/** execute_payment: spend the claimed budget on a real transfer. */
async function executePayment(state: BotState): Promise<Partial<BotState>> {
  const { context } = await agentContext();
  const unit = tUSDM();
  if (!unit) return { rejected: "TUSDM_POLICY_ID is unset", ...say("nothing to pay with") };
  if (state.vested < state.requested) {
    return {
      rejected: `claimed ${state.vested}, asked to pay ${state.requested}`,
      ...say("refusing to build a payment the wallet cannot cover"),
    };
  }

  const to = merchantAddress(context.address);
  const builder = new TxBuilder({ network: context.network, provider: context.provider });
  const { tx } = await builder.build(
    [output({ address: to, value: { lovelace: 2_000_000n, [unit]: state.requested } })],
    { payer: context.wallet },
  );
  const txHash = await context.provider.submitTx(await context.wallet.signTx(tx));
  return { paymentTx: txHash, ...say(`paid ${state.requested} to ${to}`) };
}

/** handle_rejection: the path that exists because the chain can say no. */
async function handleRejection(state: BotState): Promise<Partial<BotState>> {
  return {
    ...say(`stopped: ${state.rejected ?? "rejected"}`),
    ...say("no funds moved, and the unclaimed budget stays locked in the validator"),
  };
}

/** Route on the outcome: a refusal goes straight to the handler. */
function afterClaim(state: BotState): "execute_payment" | "handle_rejection" {
  return state.rejected ? "handle_rejection" : "execute_payment";
}

export function buildGraph() {
  return new StateGraph(State)
    .addNode("check_allowance", checkAllowance)
    .addNode("claim_drip", claimDripNode)
    .addNode("execute_payment", executePayment)
    .addNode("handle_rejection", handleRejection)
    .addEdge(START, "check_allowance")
    .addEdge("check_allowance", "claim_drip")
    .addConditionalEdges("claim_drip", afterClaim, ["execute_payment", "handle_rejection"])
    .addEdge("execute_payment", END)
    .addEdge("handle_rejection", END)
    .compile();
}

async function main(): Promise<void> {
  const scenario = process.argv[2] === "injected" ? "injected" : "legit";
  console.log(`scenario: ${scenario}`);
  const result = await buildGraph().invoke({ scenario, requested: 0n });
  for (const line of result.log) console.log(`  ${line}`);
  console.log("");
  if (result.rejected) {
    console.log(`rejected: ${result.rejected.slice(0, 600)}`);
  } else {
    console.log(`claim:   ${result.claimTx}`);
    console.log(`payment: ${result.paymentTx}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
