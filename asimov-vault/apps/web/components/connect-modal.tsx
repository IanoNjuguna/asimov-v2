"use client";

import { useEffect, useRef } from "react";

import { Button, Mono, Note } from "./ui";
import { short } from "@/lib/format";
import type { Connection, WalletOption } from "@/lib/wallet";

/**
 * The connect dialog every web3 app has: one list of wallets the browser
 * exposes, one row each, no other choices to make.
 *
 * It is a native <dialog>, so Escape, the focus trap and the inert background
 * come from the platform instead of being rebuilt here.
 */
export function ConnectModal({
  open,
  wallets,
  connection,
  busy,
  error,
  onClose,
  onPick,
  onDisconnect,
}: {
  open: boolean;
  wallets: WalletOption[];
  connection: Connection | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onPick: (id: string) => void;
  onDisconnect: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // The dialog closes itself on Escape; keep React's state in step with it.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const onCancel = (event: Event) => {
      event.preventDefault();
      onClose();
    };
    dialog.addEventListener("cancel", onCancel);
    return () => dialog.removeEventListener("cancel", onCancel);
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="connect-title"
      className="w-[min(420px,calc(100vw-2rem))] rounded-md border border-rule2 bg-ink-900 p-0 text-paper backdrop:bg-ink-950/70 backdrop:backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="flex items-baseline justify-between border-b border-rule px-4 py-3">
        <h2 id="connect-title" className="text-[15px] font-medium text-paper">
          {connection ? "Owner wallet" : "Connect a wallet"}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-mr-1 px-1 py-1 text-[13px] text-faint transition-colors hover:text-paper"
        >
          Close
        </button>
      </div>

      <div className="px-4 py-4">
        {connection ? (
          <div className="space-y-3">
            <div>
              <div className="text-[12px] text-faint">{connection.name}</div>
              <Mono className="mt-1 block text-[12px] break-all text-paper">
                {connection.address}
              </Mono>
            </div>
            <p className="text-[13px] leading-[1.55] text-mute">
              This key signs every treasury transaction. The agent never gets it, and it is never a
              member of the wallet.
            </p>
            <Button className="w-full" onClick={onDisconnect}>
              Forget this wallet
            </Button>
          </div>
        ) : wallets.length === 0 ? (
          <div className="space-y-3">
            <p className="text-[13px] leading-[1.55] text-mute">
              No Cardano wallet answered in this browser. Install one, then reload this page.
            </p>
            <div className="flex gap-2">
              <a
                href="https://www.lace.io"
                target="_blank"
                rel="noreferrer"
                className="flex-1 rounded-sm border border-rule2 px-3 py-2 text-center text-[13px] text-paper transition-colors hover:border-accentdim"
              >
                Lace
              </a>
              <a
                href="https://eternl.io"
                target="_blank"
                rel="noreferrer"
                className="flex-1 rounded-sm border border-rule2 px-3 py-2 text-center text-[13px] text-paper transition-colors hover:border-accentdim"
              >
                Eternl
              </a>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-rule">
            {wallets.map((wallet) => (
              <button
                key={wallet.id}
                type="button"
                disabled={busy}
                onClick={() => onPick(wallet.id)}
                className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:text-accentlite disabled:opacity-40"
              >
                <span className="text-[14px] text-paper">{wallet.name}</span>
                <span className="text-[12px] text-faint">
                  {busy ? "Waiting for the wallet" : "Connect"}
                </span>
              </button>
            ))}
          </div>
        )}

        {error ? (
          <div className="mt-3">
            <Note tone="accent">{error}</Note>
          </div>
        ) : null}

        {connection ? null : (
          <p className="mt-4 border-t border-rule pt-3 text-[12px] leading-[1.5] text-faint">
            The agent is a key, not a wallet. Generate one on the Keys page.
          </p>
        )}
      </div>
    </dialog>
  );
}

/** The header control: one button before, one address chip after. */
export function WalletButton({
  connection,
  onClick,
}: {
  connection: Connection | null;
  onClick: () => void;
}) {
  if (!connection) {
    return (
      <Button variant="primary" onClick={onClick}>
        Connect wallet
      </Button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2 rounded-sm border border-rule2 px-2.5 py-1.5 text-[12px] text-mute transition-colors hover:border-accentdim hover:text-paper"
    >
      <span className="size-1.5 rounded-full bg-accentlite" aria-hidden />
      <Mono>{short(connection.address, 8, 6)}</Mono>
    </button>
  );
}
