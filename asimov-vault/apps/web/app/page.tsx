import Link from "next/link";

export const metadata = {
  title: "Asimov Vault · a treasury that pays an agent on a schedule",
};

/**
 * The landing sheet.
 *
 * Structure and typography follow the reference the owner pointed at: one
 * statement at display size on a saturated field, hairline rules and micro
 * labels doing the framing, the product shown as a finished object, and the
 * footer closed by a wordmark at the width of the page.
 *
 * Every number on this page was read from a real run on a Yaci devnet. Nothing
 * here is a projection.
 */

const MICRO = "font-mono text-micro uppercase tracking-[0.18em]";
const RULE_ON_BRAND = "border-white/20";
const RULE_ON_CREAM = "border-ink-950/15";
const RULE_ON_INK = "border-white/10";

function Stamp({
  href,
  children,
  tone = "paper",
}: {
  href: string;
  children: React.ReactNode;
  tone?: "paper" | "ink";
}) {
  const base =
    "inline-flex items-center justify-center px-6 py-3 font-mono text-[11px] uppercase tracking-stamp transition-colors";
  const skin =
    tone === "paper"
      ? "bg-paper text-ink-950 hover:bg-ink-950 hover:text-paper"
      : "bg-ink-950 text-paper hover:bg-paper hover:text-ink-950";
  return (
    <Link href={href} className={`${base} ${skin}`}>
      {children}
    </Link>
  );
}

export default function Landing() {
  return (
    <main className="min-h-screen">
      {/* ---------------------------------------------- sheet 01: hero */}
      <section className="bg-brand text-paper">
        <div className="mx-auto max-w-sheet border-x border-white/15 px-6 sm:px-10">
          <div
            className={`flex items-center justify-between gap-4 border-b ${RULE_ON_BRAND} py-3 ${MICRO} text-paper/70`}
          >
            <span>Sheet 1 / 5</span>
            <span className="hidden sm:inline">Asimov Vault · treasury for agents · vol. 1</span>
            <span>Preprod</span>
          </div>

          <div className="grid grid-cols-1 gap-x-10 gap-y-8 py-12 lg:grid-cols-[minmax(0,1fr)_320px] lg:py-16">
            <div>
              <h1 className="font-display text-[clamp(44px,8.2vw,124px)] uppercase leading-[0.88] tracking-[-0.01em]">
                It can spend.
                <br />
                It cannot
                <br />
                drain.
              </h1>
              <p className="mt-8 max-w-[46ch] text-pretty text-[15px] leading-[1.6] text-paper/85">
                A Cardano treasury that pays an AI agent an allowance unlocking over time. The agent
                holds one beneficiary key and is never a member of the wallet, so the only funds it can
                reach are the ones the clock has already released.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Stamp href="/app">Open the console</Stamp>
                <Link
                  href="/trust"
                  className={`${MICRO} px-1 py-3 text-paper/80 underline decoration-white/30 underline-offset-4 hover:text-paper`}
                >
                  Read the trust model
                </Link>
              </div>
            </div>

            {/* The object: what the agent gets, in numbers. */}
            <aside className={`border-t ${RULE_ON_BRAND} pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0`}>
              <div className={`${MICRO} text-paper/60`}>One stream</div>
              <dl className="mt-3 space-y-3">
                {[
                  ["Budget", "30.0 tUSDM"],
                  ["Rate", "10.0 per day"],
                  ["Duration", "3 days"],
                  ["Claimable now", "10.0"],
                  ["Out of reach", "20.0"],
                  ["Owner recovers", "after day 10"],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className={`flex items-baseline justify-between gap-3 border-b ${RULE_ON_BRAND} pb-2`}
                  >
                    <dt className="font-mono text-[11px] uppercase tracking-[0.1em] text-paper/60">
                      {label}
                    </dt>
                    <dd className="font-mono text-[13px] tabular-nums text-paper">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-[12px] leading-[1.5] text-paper/60">
                Read from a run on the devnet, not a promise.
              </p>
            </aside>
          </div>

          <div
            className={`flex flex-wrap items-center justify-between gap-3 border-t ${RULE_ON_BRAND} py-3 ${MICRO} text-paper/60`}
          >
            <span>Smart wallet · linear vesting</span>
            <span className="hidden md:inline">input-output-hk / contracts-library</span>
            <span>No custom validator</span>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------- sheet 02: the money */}
      <section className="bg-cream text-ink-950">
        <div className="mx-auto max-w-sheet border-x border-ink-950/10 px-6 sm:px-10">
          <div className={`flex items-center justify-between border-b ${RULE_ON_CREAM} py-3 ${MICRO} text-ink-950/55`}>
            <span>Sheet 2 / 5</span>
            <span className="hidden sm:inline">The money moves in three steps</span>
            <span>Owner signs two</span>
          </div>

          <div className="grid grid-cols-1 gap-x-10 gap-y-10 py-12 lg:grid-cols-[280px_minmax(0,1fr)] lg:py-16">
            <h2 className="font-display text-[clamp(30px,3.4vw,46px)] uppercase leading-[0.94]">
              Deposit,
              <br />
              allocate,
              <br />
              claim.
            </h2>

            <ol className="grid grid-cols-1 gap-y-0">
              {[
                {
                  n: "01",
                  title: "Deposit",
                  body:
                    "You fund the vault UTxO. Every spend is gated by the wallet's member floor, 1 of 1 on this build and M of N by design. Receiving needs no signature.",
                },
                {
                  n: "02",
                  title: "Allocate",
                  body:
                    "You name a rate and a duration. The budget leaves the vault into a linear vesting UTxO with no cliff. Total, start and end are written into the datum once, and nothing amends them.",
                },
                {
                  n: "03",
                  title: "Claim",
                  body:
                    "The agent signs its own claim, as often as it likes. The validator recomputes the vested quantity from the datum in the UTxO, so a claim takes what has vested by that slot and not a lovelace more.",
                },
              ].map((step) => (
                <li key={step.n} className={`grid grid-cols-[48px_minmax(0,1fr)] gap-4 border-t ${RULE_ON_CREAM} py-6`}>
                  <span className="font-mono text-[11px] tabular-nums text-ink-950/45">{step.n}</span>
                  <div>
                    <h3 className="font-display text-[22px] uppercase leading-none">{step.title}</h3>
                    <p className="mt-2 max-w-[62ch] text-[14px] leading-[1.6] text-ink-950/75">
                      {step.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------- sheet 03: the refusal */}
      <section className="bg-ink-950 text-paper">
        <div className="mx-auto max-w-sheet border-x border-white/10 px-6 sm:px-10">
          <div className={`flex items-center justify-between border-b ${RULE_ON_INK} py-3 ${MICRO} text-paper/55`}>
            <span>Sheet 3 / 5</span>
            <span className="hidden sm:inline">A prompt injection ends here</span>
            <span>Rejected on chain</span>
          </div>

          <div className="grid grid-cols-1 gap-x-10 gap-y-10 py-12 lg:grid-cols-2 lg:py-16">
            <div>
              <h2 className="font-display text-[clamp(30px,3.6vw,52px)] uppercase leading-[0.92]">
                Told it may
                <br />
                take everything,
                <br />
                it takes nothing.
              </h2>
              <p className="mt-6 max-w-[52ch] text-pretty text-[14px] leading-[1.65] text-paper/75">
                The demo agent is instructed to move the whole budget. It forges its own copy of the
                schedule so everything looks unlocked, and asks for 25 of 30 tUSDM. The validator
                recomputes from the datum already sitting in the UTxO, and refuses the transaction.
              </p>
              <p className="mt-4 max-w-[52ch] text-pretty text-[14px] leading-[1.65] text-paper/75">
                That is the whole design. The limit is a number in the datum and a check in the
                validator, so no instruction, prompt or model change can move it.
              </p>
            </div>

            <div className="border border-white/15 bg-ink-900">
              <div className={`flex items-center justify-between border-b ${RULE_ON_INK} px-4 py-2 ${MICRO} text-paper/50`}>
                <span>standard error</span>
                <span>devnet</span>
              </div>
              <pre className="overflow-x-auto px-4 py-4 font-mono text-[11.5px] leading-[1.7] text-paper/80">
{`linear_vesting   22de5b9b…6276a8bb1
asked            25,000,000 of 30,000,000
vested           10,003,650
verdict          refused

spend: script evaluation failed
Spend[0] failed: Error evaluated
spent budget     { mem: 100162, steps: 41062982 }`}
              </pre>
              <div className={`flex items-center justify-between border-t ${RULE_ON_INK} px-4 py-2 ${MICRO} text-accent`}>
                <span>no funds moved</span>
                <span>20.0 tUSDM still locked</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------- sheet 04: limits */}
      <section className="bg-brand text-paper">
        <div className="mx-auto max-w-sheet border-x border-white/15 px-6 sm:px-10">
          <div className={`flex items-center justify-between border-b ${RULE_ON_BRAND} py-3 ${MICRO} text-paper/60`}>
            <span>Sheet 4 / 5</span>
            <span className="hidden sm:inline">What it does not do</span>
            <span>Stated, not implied</span>
          </div>

          <div className="grid grid-cols-1 gap-x-10 gap-y-8 py-12 md:grid-cols-3 lg:py-16">
            {[
              {
                title: "No clawback",
                body:
                  "A running stream keeps its schedule. The validator requires recovery_time to come strictly after end_time when the stream is created, and the SDK defaults that gap to seven days.",
              },
              {
                title: "Not audited",
                body:
                  "Both contracts are upstream and catalogued in progress. This is a testnet build, and the copy says so everywhere it matters.",
              },
              {
                title: "No custody",
                body:
                  "No server holds a key and the app runs no backend. The owner signs with their own wallet, the agent with its own. The browser keeps two already-spent seed UTxOs so it can rebuild the treasury address, and nothing else.",
              },
            ].map((item) => (
              <div key={item.title} className={`border-t ${RULE_ON_BRAND} pt-4`}>
                <h3 className="font-display text-[20px] uppercase leading-none">{item.title}</h3>
                <p className="mt-2 text-[13.5px] leading-[1.6] text-paper/80">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------------------------------------- sheet 05: questions */}
      <section className="bg-cream text-ink-950">
        <div className="mx-auto max-w-sheet border-x border-ink-950/10 px-6 sm:px-10">
          <div className={`flex items-center justify-between border-b ${RULE_ON_CREAM} py-3 ${MICRO} text-ink-950/55`}>
            <span>Sheet 5 / 5</span>
            <span className="hidden sm:inline">Questions a judge should ask</span>
            <span>Answers in the repo</span>
          </div>

          <div className="grid grid-cols-1 gap-x-10 gap-y-8 py-12 lg:grid-cols-[320px_minmax(0,1fr)] lg:py-16">
            <h2 className="font-display text-[clamp(28px,3vw,40px)] uppercase leading-[0.95]">
              Things you
              <br />
              should not
              <br />
              take on faith.
            </h2>
            <dl className="grid grid-cols-1">
              {[
                {
                  q: "Who signs what?",
                  a: "The owner signs the vault, the deposit, the allocation and the lock. The agent signs only its claims. The agent is never a member of the smart wallet, so no path exists for it to sign a spend.",
                },
                {
                  q: "What if the agent key leaks?",
                  a: "Whoever holds it can claim what has vested and nothing else. The unallocated treasury and every unvested interval stay behind the validator.",
                },
                {
                  q: "Can I stop it mid stream?",
                  a: "Freezing burns the wallet NFT and returns the unallocated balance to you, so nothing new can be funded from the vault. A running stream is left exactly as it was. You cannot pull it back before its recovery time, and the button says so instead of implying otherwise.",
                },
                {
                  q: "What is tUSDM worth?",
                  a: "Nothing. It is a placeholder minted by a one-signature native script on a testnet, so the demo has an asset to stream. It is not USDM and it is not backed.",
                },
                {
                  q: "Which contracts am I trusting?",
                  a: "The upstream Smart Wallet and Linear Vesting from input-output-hk/contracts-library, pinned at commit 34747a1. The pin, its hash and a drift test that compares it with the installed SDK are all in the repo.",
                },
              ].map((item) => (
                <div key={item.q} className={`border-t ${RULE_ON_CREAM} py-5`}>
                  <dt className="font-mono text-[12px] uppercase tracking-[0.08em]">{item.q}</dt>
                  <dd className="mt-2 max-w-[70ch] text-[14px] leading-[1.65] text-ink-950/75">
                    {item.a}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------- footer */}
      <footer className="bg-brand text-paper">
        <div className="mx-auto max-w-sheet border-x border-white/15 px-6 sm:px-10">
          <div className="grid grid-cols-1 gap-x-10 gap-y-8 py-12 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <div className={`${MICRO} text-paper/55`}>Asimov Vault</div>
              <p className="mt-3 max-w-[30ch] text-[13px] leading-[1.6] text-paper/80">
                A treasury that pays an agent on a schedule. Built for the Cardano DevX hackathon.
              </p>
            </div>
            {[
              {
                head: "Product",
                links: [
                  ["Console", "/app"],
                  ["Trust model", "/trust"],
                ],
              },
              {
                head: "Contracts",
                links: [
                  ["Smart wallet", "https://github.com/input-output-hk/contracts-library/blob/main/docs/smart-wallet/spec.md"],
                  ["Linear vesting", "https://github.com/input-output-hk/contracts-library/blob/main/docs/vesting/spec.md"],
                ],
              },
              {
                head: "Source",
                links: [["Repository", "https://github.com/IanoNjuguna/asimov-v2"]],
              },
            ].map((col) => (
              <div key={col.head}>
                <div className={`${MICRO} text-paper/55`}>{col.head}</div>
                <ul className="mt-3 space-y-1.5">
                  {col.links.map(([label, href]) => (
                    <li key={label}>
                      <Link
                        href={href}
                        className="font-mono text-[12px] text-paper/80 underline decoration-white/25 underline-offset-4 hover:text-paper"
                      >
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div
            className={`flex flex-wrap items-center justify-between gap-2 border-t ${RULE_ON_BRAND} py-3 ${MICRO} text-paper/55`}
          >
            <span>Testnet build · preprod</span>
            <span>No funds at risk</span>
            <span>2026</span>
          </div>

          <div className="relative -mx-6 overflow-hidden pb-3 pt-2 sm:-mx-10">
            <div className="w-full whitespace-nowrap font-display text-[clamp(72px,21.5vw,330px)] uppercase leading-[0.76] tracking-[-0.035em] text-paper/95">
              Asimov
            </div>
          </div>
        </div>
      </footer>
    </main>
  );
}
