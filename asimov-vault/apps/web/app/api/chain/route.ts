import { NextResponse } from "next/server";

import { createProvider, readStreams, readTreasury } from "@/lib/chain";
import { network, providerSetting } from "@/lib/config";

/**
 * What this build can read, and what it sees.
 *
 *   GET /api/chain                 streams at the allowance script, plus the provider
 *   GET /api/chain?vault=<bech32>  the same, plus that treasury
 *
 * It exists so a deployment can be checked with curl instead of a browser, and
 * so "the dashboard is blank" can be answered with data rather than a guess.
 * Reads only: no key is involved and nothing is signed.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const setting = providerSetting();
  const vault = new URL(request.url).searchParams.get("vault");

  if (setting.kind === "none") {
    return NextResponse.json(
      {
        network,
        provider: null,
        reason: "no provider is configured for this build",
        hint: "set NEXT_PUBLIC_INDEXER_URL, NEXT_PUBLIC_BLOCKFROST_PROJECT_ID or NEXT_PUBLIC_DEMETER_KEY",
      },
      { status: 200 },
    );
  }

  try {
    const provider = createProvider();

    // One block first: a wrong key answers address queries with an empty list,
    // which would read as "nothing is locked" rather than "your key is wrong".
    try {
      await provider.fetchLatestBlock?.();
    } catch (error) {
      return NextResponse.json(
        {
          network,
          provider: setting.kind,
          error: error instanceof Error ? error.message.slice(0, 300) : String(error),
          hint: `the provider refused this build's key. Check that it is a ${network} project.`,
        },
        { status: 502 },
      );
    }

    const mine = (new URL(request.url).searchParams.get("mine") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const streams = await readStreams(provider, { mine });
    const treasury = vault ? await readTreasury(provider, vault) : null;

    return NextResponse.json({
      network,
      provider: setting.kind,
      treasury: treasury
        ? {
            address: treasury.address,
            balance: treasury.balance.toString(),
            open: treasury.open,
            utxos: treasury.utxoCount,
          }
        : null,
      streams: {
        address: streams.address,
        decoded: streams.streams.length,
        unreadable: streams.unreadable,
        foreign: streams.foreign,
        items: streams.streams.map((stream) => ({
          tx: `${stream.utxo.input.txHash}#${stream.utxo.input.outputIndex}`,
          asset: stream.datum.vesting[0]?.policyId
            ? `${stream.datum.vesting[0].policyId}${stream.datum.vesting[0].assetName}`
            : "lovelace",
          total: (stream.datum.vesting[0]?.total ?? 0n).toString(),
          startTime: stream.datum.startTime,
          endTime: stream.datum.endTime,
          recoveryTime: stream.datum.recoveryTime,
          beneficiary: stream.datum.beneficiary,
        })),
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        network,
        provider: setting.kind,
        error: error instanceof Error ? error.message : String(error),
      },
      { status: 502 },
    );
  }
}
