import Link from "next/link";

import { Mono, Note, SectionHead, Tag } from "@/components/ui";
import { network } from "@/lib/config";

export const metadata = {
  title: "Trust model · Asimov Vault",
};

export default function TrustPage() {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-rule bg-ink-950/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-shell items-center justify-between px-5 lg:px-8">
          <div className="flex items-baseline gap-3">
            <Link href="/" className="font-mono text-[11px] uppercase tracking-[0.3em] text-paper">
              Asimov Vault
            </Link>
            <span className="hidden h-3 w-px bg-rule2 sm:block" aria-hidden />
            <span className="hidden text-[12px] text-faint sm:block">Trust model</span>
          </div>
          <Link
            href="/app"
            className="font-mono text-[10px] uppercase tracking-[0.14em] text-mute transition-colors hover:text-paper"
          >
            Back to console
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-shell px-5 lg:px-8">
        <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[236px_minmax(0,1fr)]">
          <aside className="lg:border-r lg:border-rule lg:pr-7">
            <div className="py-7 lg:sticky lg:top-14">
              <div className="font-mono text-micro uppercase text-accentlite">Contents</div>
              <ul className="mt-2 space-y-1 font-mono text-[11px] uppercase tracking-[0.1em] text-faint">
                <li>01 Who can do what</li>
                <li>02 The schedule</li>
                <li>03 Freeze</li>
                <li>04 Recovery window</li>
                <li>05 What v1 is not</li>
              </ul>
              <p className="mt-6 border-t border-rule pt-3 text-[11px] leading-[1.5] text-faint">
                Reading {network}. Both contracts in this build come from the pinned
                contracts-library blueprint, not from code written for the demo.
              </p>
            </div>
          </aside>

          <main className="min-w-0 py-7">
            <div className="max-w-[76ch]">
              <div className="font-mono text-micro uppercase text-accentlite">Trust model</div>
              <h1 className="mt-2 text-[28px] leading-[1.15] tracking-[-0.015em] text-paper sm:text-[34px]">
                The agent can spend what time has unlocked. It cannot spend anything else.
              </h1>
              <p className="mt-4 text-[14px] leading-[1.65] text-mute">
                Three keys do three different jobs, and none of them is on a server. The owner holds
                the treasury, the agent holds a schedule, and the validator on chain decides what the
                schedule pays out. This page states what each one can do, including the parts that are
                weaker than a pitch would suggest.
              </p>
            </div>

            {/* 01 */}
            <section className="mt-10">
              <SectionHead index="01" title="Who can do what" />
              <div className="grid grid-cols-1 border-b border-rule md:grid-cols-[160px_minmax(0,1fr)]">
                <div className="border-t border-rule py-3 md:pr-4">
                  <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-paper">Owner</div>
                  <div className="mt-1 font-mono text-micro uppercase text-faint">
                    human or DAO
                  </div>
                </div>
                <div className="border-t border-rule py-3 md:pl-6">
                  <p className="text-[13px] leading-[1.55] text-mute">
                    Holds the Smart Wallet admin key and is the only member of the wallet, 1 of 1 on
                    this build. Signs every treasury spend, opens streams, freezes the treasury, and
                    recovers a stream's unclaimed remainder once that stream's recovery time has
                    passed. Cannot take money out of a running stream early: the datum is immutable
                    and the validator pays only on its schedule.
                  </p>
                </div>

                <div className="border-t border-rule py-3 md:pr-4">
                  <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-paper">Agent</div>
                  <div className="mt-1 font-mono text-micro uppercase text-faint">
                    automated spender
                  </div>
                </div>
                <div className="border-t border-rule py-3 md:pl-6">
                  <p className="text-[13px] leading-[1.55] text-mute">
                    Holds one key, the beneficiary credential of a linear vesting stream. Claims what
                    has vested by now and spends it wherever it likes. It is never a wallet member:
                    it cannot sign a treasury spend, cannot add itself to the member set, cannot raise
                    its own rate, and cannot claim a lovelace more than the clock has unlocked.
                  </p>
                </div>

                <div className="border-t border-rule py-3 md:pr-4">
                  <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-paper">This app</div>
                  <div className="mt-1 font-mono text-micro uppercase text-faint">
                    browser only
                  </div>
                </div>
                <div className="border-t border-rule py-3 md:pl-6">
                  <p className="text-[13px] leading-[1.55] text-mute">
                    Holds no key and runs no backend. It reads the chain through a public provider,
                    asks your wallet to sign, and keeps the two spent seeds in this browser's storage
                    so it can rebuild the treasury address. Those seeds are public and already spent.
                  </p>
                </div>
              </div>
            </section>

            {/* 02 */}
            <section className="mt-10">
              <SectionHead index="02" title="The schedule" />
              <p className="max-w-[76ch] text-[13px] leading-[1.6] text-mute">
                A stream is linear with no cliff. Between start time and end time the vested quantity
                grows with the fraction of the window that has elapsed, so the agent's reach is bounded
                by the clock rather than by anyone's judgement about the agent. Everything is settled
                on chain in milliseconds, and the total, the start and the end are in the datum: the
                agent cannot restate them, and neither can this page.
              </p>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  { k: "Claim", v: "The beneficiary withdraws the vested portion, at any time, as often as it likes." },
                  { k: "Cancel", v: "The locker recovers the remainder, only at or after recovery time." },
                  { k: "Nothing else", v: "There is no pause, no top up, and no amend. A new stream is a new UTxO." },
                ].map((item) => (
                  <div key={item.k} className="border-t border-rule pt-2">
                    <div className="font-mono text-micro uppercase text-accentlite">{item.k}</div>
                    <p className="mt-1 text-[12px] leading-[1.5] text-mute">{item.v}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* 03 */}
            <section className="mt-10">
              <SectionHead index="03" title="Freeze" aside={<Tag tone="muted">irreversible</Tag>} />
              <p className="max-w-[76ch] text-[13px] leading-[1.6] text-mute">
                Freezing closes the treasury: the wallet NFT is burned, the unallocated balance goes
                back to the owner, and nothing new can be funded from it. A running stream is left
                exactly as it was, with its immutable time lock, so the owner can only recover what the
                agent never claimed, and only after that stream's recovery time. There is no instant
                clawback in this version, and the button does not pretend there is one.
              </p>
              <div className="mt-4">
                <Note tone="accent">
                  Freeze caps the blast radius. It does not undo a stream.
                </Note>
              </div>
            </section>

            {/* 04 */}
            <section className="mt-10">
              <SectionHead index="04" title="Recovery window" />
              <p className="max-w-[76ch] text-[13px] leading-[1.6] text-mute">
                Recovery time sits strictly after the stream's end time, and the validator enforces
                that ordering when the stream is created. Before it, a recovery transaction is refused
                on chain. After it, the owner can take whatever the agent left unclaimed. The default
                grace period in the SDK is seven days, and this console shows the exact recovery time
                of every stream it lists.
              </p>
            </section>

            {/* 05 */}
            <section className="mt-10 pb-12">
              <SectionHead index="05" title="What v1 is not" />
              <div className="space-y-3">
                {[
                  {
                    k: "Not audited",
                    v: "Both contracts are the library's own smart wallet and linear vesting, catalogued in progress upstream. Nothing here has been audited, and the copy should not imply it has.",
                  },
                  {
                    k: "No spend level cap",
                    v: "The agent claims to its own key and then spends freely. A rolling cap and a destination allowlist exist as delegated scripts in the pinned blueprint, and wiring them into the wallet is the next version, not this one.",
                  },
                  {
                    k: "One vault per policy",
                    v: "The library's spender scripts are parameterised by wallet credential, so one deployed policy instance serves one treasury until that changes upstream.",
                  },
                  {
                    k: "Test funds only",
                    v: "tUSDM is a placeholder minted by a one-signature native script on a testnet. It is not USDM and it is worth nothing.",
                  },
                ].map((item) => (
                  <div key={item.k} className="grid grid-cols-1 gap-1 border-t border-rule pt-2.5 md:grid-cols-[180px_minmax(0,1fr)] md:gap-4">
                    <div className="font-mono text-micro uppercase text-faint">{item.k}</div>
                    <p className="text-[13px] leading-[1.55] text-mute">{item.v}</p>
                  </div>
                ))}
              </div>
            </section>
          </main>
        </div>
      </div>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-shell flex-col gap-1 px-5 py-5 font-mono text-[10px] uppercase tracking-[0.12em] text-faint sm:flex-row sm:items-center sm:justify-between lg:px-8">
          <span>
            contracts: <Mono className="text-mute">contracts-library</Mono> smart wallet + linear vesting
          </span>
          <span>{network} · keys stay in your wallet</span>
        </div>
      </footer>
    </div>
  );
}
