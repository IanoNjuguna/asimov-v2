"use client";

import { ENV_LINES, network } from "@/lib/config";
import { Button, Mono } from "./ui";

/**
 * What the dashboard shows when it has no way to read the chain.
 *
 * It reads nothing and prints nothing: no sample balance, no placeholder stream.
 * A number that is not on chain is worse than an empty screen, because a judge
 * cannot tell the two apart.
 */
export function SetupPanel() {
  return (
    <div className="min-h-screen">
      <header className="border-b border-rule">
        <div className="mx-auto flex h-14 max-w-shell items-center justify-between px-5 lg:px-8">
          <div className="flex items-baseline gap-3">
            <span className="font-mono text-[11px] uppercase tracking-[0.3em] text-paper">
              Asimov Vault
            </span>
            <span className="hidden h-3 w-px bg-rule2 sm:block" aria-hidden />
            <span className="hidden text-[12px] text-faint sm:block">
              A treasury that pays an agent on a schedule
            </span>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
            setup required
          </span>
        </div>
      </header>

      <div className="mx-auto max-w-shell px-5 py-10 lg:px-8 lg:py-14">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-16">
        <div>
          <div className="font-mono text-micro uppercase text-accent">Setup</div>
          <h1 className="mt-3 text-[26px] leading-[1.2] tracking-[-0.01em] text-paper sm:text-[32px]">
            No chain connection is configured.
          </h1>
          <p className="mt-4 max-w-[58ch] text-[14px] leading-[1.6] text-mute">
            This build has no read provider, so it will not print a balance it cannot check. Add
            one variable under <Mono className="text-paper">apps/web/.env.local</Mono>, restart the
            dev server, and reload. Every value below is inlined into the browser bundle when the
            app builds, so a restart is the whole install.
          </p>
          <p className="mt-3 max-w-[58ch] text-[14px] leading-[1.6] text-mute">
            The repository root keeps <Mono className="text-paper">CARDANO_NETWORK</Mono> and{" "}
            <Mono className="text-paper">INDEXER_URL</Mono> in <Mono className="text-paper">.env</Mono>.
            The provider keys are listed, empty, in{" "}
            <Mono className="text-paper">.env.example</Mono>.
          </p>
          <div className="mt-6 flex items-center gap-3">
            <Button variant="primary" onClick={() => window.location.reload()}>
              Check again
            </Button>
            <span className="font-mono text-micro uppercase text-faint">
              reading {network}
            </span>
          </div>
        </div>

        <div className="border border-rule bg-ink-900">
          <div className="border-b border-rule px-4 py-2 font-mono text-micro uppercase text-faint">
            apps/web/.env.local
          </div>
          <div className="divide-y divide-rule">
            {ENV_LINES.map((line) => (
              <div key={line.name} className="px-4 py-3">
                <div className="font-mono text-[12px] text-paper">
                  {line.name}=<span className="text-accent">{line.value}</span>
                </div>
                <div className="mt-1 text-[12px] leading-[1.45] text-faint">{line.note}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

        <div className="mt-12 border-t border-rule pt-4">
          <p className="max-w-[80ch] text-[12px] leading-[1.5] text-faint">
            A local devnet is the shortest path: start it with{" "}
            <Mono className="text-mute">just -f devnet/Justfile dev</Mono> in the repository root,
            set <Mono className="text-mute">NEXT_PUBLIC_INDEXER_URL=http://localhost:8080/api/v1/</Mono>,
            then create a treasury from the console.
          </p>
        </div>
      </div>
    </div>
  );
}
