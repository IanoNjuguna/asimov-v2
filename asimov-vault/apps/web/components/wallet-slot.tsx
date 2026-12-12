"use client";

import { short } from "@/lib/format";
import type { Connection, WalletOption } from "@/lib/wallet";
import { Dot } from "./ui";

/**
 * One role, one wallet.
 *
 * The dashboard keeps two: the owner signs treasury transactions, the agent
 * signs its own claims. They are separate slots because the chain checks them
 * separately, the agent is a beneficiary and never a member.
 */
export function WalletSlot({
  role,
  hint,
  connection,
  wallets,
  busy,
  onConnect,
  onDisconnect,
}: {
  role: string;
  hint: string;
  connection: Connection | null;
  wallets: WalletOption[];
  busy: boolean;
  onConnect: (id: string) => void;
  onDisconnect: () => void;
}) {
  return (
    <div className="border-t border-rule pt-3">
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-micro uppercase text-faint">{role}</span>
        {connection ? (
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-accentlite">
            <Dot state="ok" /> connected
          </span>
        ) : null}
      </div>

      {connection ? (
        <div className="mt-1.5">
          <div className="font-mono text-[12px] text-paper" title={connection.address}>
            {short(connection.address, 12, 8)}
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-[10px] text-faint">{connection.name}</span>
            <button
              type="button"
              onClick={onDisconnect}
              className="font-mono text-[10px] uppercase tracking-[0.12em] text-faint hover:text-paper"
            >
              forget
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-1.5 space-y-1">
          <p className="text-[11px] leading-4 text-faint">{hint}</p>
          {wallets.length === 0 ? (
            <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-faint">
              no CIP-30 wallet in this browser ·{" "}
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
          ) : (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {wallets.map((wallet) => (
                <button
                  key={wallet.id}
                  type="button"
                  disabled={busy}
                  onClick={() => onConnect(wallet.id)}
                  className="border border-rule2 px-2 py-[3px] font-mono text-[10px] uppercase tracking-[0.1em] text-mute transition-colors hover:border-accentdim hover:text-accentlitelite disabled:opacity-40"
                >
                  {wallet.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
