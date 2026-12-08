"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";

import { NeedsLabel } from "@/app/components/needs-label";
import { Spinner } from "@/app/components/status";
import { buttonClassName } from "@/app/components/button-styles";
import { Button, Card, ConfirmDialog, EmptyState, Field, inputClass, sendJson } from "@/app/components/ui";
import { formatAmount } from "@/lib/finance/money";
import type { LedgerBank } from "@/lib/web/ledger";
import { accountsAreaOn } from "@/lib/web/accounts-area";
import { SHORTCUT_FILE, shortcutFileHref } from "@/lib/onboarding/balance-texts";
import { onHomeScreen } from "@/app/onboarding/balance-texts";

const noSubscribe = () => () => {};

function relativeTime(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="mb-1 text-xs text-muted">{label}</p>
      <div className="flex items-stretch gap-2">
        <code className="min-w-0 flex-1 break-all rounded-xl border border-line-strong bg-bg px-3 py-2 font-mono text-xs leading-5 text-ink">{value}</code>
        <Button
          size="sm"
          className="alfred-button--compact h-auto self-stretch"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              setCopied(false);
            }
          }}
          aria-label={`Copy ${label.toLowerCase()}`}
        >
          {copied ? "Copied ✓" : "Copy"}
        </Button>
      </div>
    </div>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-medium text-accent">{n}</span>
      <div className="min-w-0 flex-1 leading-6">{children}</div>
    </li>
  );
}

const em = "text-ink";

/** Settings → Bank messages: forwarding key, iPhone Shortcut guide, own account names, balances and held payments. */
export function BankSection({ bank, currency }: { bank: LedgerBank; currency: string }) {
  const router = useRouter();
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "https://alfred.designtechie.com");
  const endpoint = `${origin}/api/ingest/sms`;
  const [token, setToken] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"reset" | "off" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [names, setNames] = useState(bank.accountNames.join("\n"));
  const [namesState, setNamesState] = useState<"idle" | "saving" | "saved" | { error: string }>("idle");

  async function createKey() {
    setBusy(true);
    setError("");
    try {
      const result = await sendJson<{ token: string }>("/api/bank/token", "POST", {});
      setToken(result.token);
      setConfirm(null);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "A key could not be created.");
    } finally {
      setBusy(false);
    }
  }

  /** A new key, handed straight to the shortcut by opening the Link to my account address. */
  async function linkShortcut() {
    setBusy(true);
    setError("");
    try {
      const result = await sendJson<{ link: string }>("/api/bank/token", "POST", {});
      setToken(null);
      window.location.href = result.link;
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Alfred couldn't link your shortcut. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setError("");
    try {
      await sendJson("/api/bank/token", "DELETE", {});
      setToken(null);
      setConfirm(null);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Forwarding could not be turned off.");
    } finally {
      setBusy(false);
    }
  }

  async function saveNames() {
    setNamesState("saving");
    try {
      const result = await sendJson<{ accountNames: string[] }>("/api/bank/names", "POST", { accountNames: names });
      setNames(result.accountNames.join("\n"));
      setNamesState("saved");
      router.refresh();
    } catch (failure) {
      setNamesState({ error: failure instanceof Error ? failure.message : "Those names could not be saved." });
    }
  }

  const connected = bank.connected || token !== null;
  const namesDirty = names.trim() !== bank.accountNames.join("\n").trim();

  return (
    <div className="flex flex-col gap-5">
      <Card title="Bank messages">
        <p className="text-sm leading-6 text-muted">
          Send selected bank and mobile-money alerts to Alfred. Alfred records the ones that look clear, asks about the rest, and can mention new incoming alerts in chat.
        </p>

        {connected ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full bg-success/10 px-3 py-1 text-xs font-medium text-success">
              <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
              Forwarding key ready
              {bank.lastUsedAt ? <span className="font-normal text-muted">· key used {relativeTime(bank.lastUsedAt)}</span> : <span className="font-normal text-muted">· not used yet</span>}
            </span>
            {bank.lastEmptyAt && bank.lastUsedAt && Date.parse(bank.lastEmptyAt) >= Date.parse(bank.lastUsedAt) - 10_000 ? (
              <p className="w-full text-xs leading-5 text-muted">
                Your iPhone ran the automation {relativeTime(bank.lastEmptyAt)} but sent no text. In the automation, tap <span className="font-medium text-ink">Run Shortcut</span> and set its{" "}
                <span className="font-medium text-ink">Input</span> to <span className="font-medium text-ink">Shortcut Input</span>.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          {connected ? (
            <>
              <Button onClick={() => setConfirm("reset")} disabled={busy}>
                Reset key
              </Button>
              <Button variant="ghost" onClick={() => setConfirm("off")} disabled={busy}>
                Turn off
              </Button>
            </>
          ) : (
            <Button variant="primary" className="alfred-button--mobileFull" onClick={() => void createKey()} disabled={busy} aria-busy={busy}>
              {busy ? <Spinner /> : null}
              Create forwarding key
            </Button>
          )}
        </div>
        {error ? (
          <p className="mt-3 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}

        {token ? (
          <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-accent/30 bg-accent-soft p-4">
            <p className="text-sm font-medium text-ink">Your forwarding key</p>
            <p className="text-xs leading-5 text-muted">Copy it into your Shortcut now. You won&apos;t see this key again; if you lose it, reset it here.</p>
            <CopyRow label="Key" value={token} />
            <CopyRow label="Endpoint URL" value={endpoint} />
          </div>
        ) : connected ? (
          <div className="mt-5">
            <CopyRow label="Endpoint URL" value={endpoint} />
          </div>
        ) : null}
      </Card>

      <Card title="Optional iPhone forwarding">
        <p className="mb-4 text-sm leading-6 text-muted">
          iPhone automation needs a separate review of its sender and message filters. This page does not configure those controls, and a currency word alone does not identify a bank alert.
        </p>
        <ol className="flex flex-col gap-3 text-sm text-muted">
          <Step n={1}>
            After approving iPhone forwarding, you can add the <span className={em}>Send to Alfred</span> shortcut, then tap <span className={em}>Link to my account</span>.
            <div className="mt-2 flex flex-wrap gap-2">
              <a href={SHORTCUT_FILE} onClick={(event) => { event.preventDefault(); window.location.assign(shortcutFileHref(window.location.origin, { userAgent: navigator.userAgent, standalone: onHomeScreen() })); }} className={buttonClassName({ size: "sm" })}>
                Add the shortcut
              </a>
              <Button size="sm" variant="primary" onClick={() => void linkShortcut()} disabled={busy} aria-busy={busy}>
                Link to my account
              </Button>
            </div>
          </Step>
          <Step n={2}>
            Restrict the automation to the exact verified provider senders you choose. Do not use <span className={em}>Sender: Anyone</span>. If Shortcuts cannot select an exact provider label, leave that automation off.
          </Step>
          <Step n={3}>
            Verify that OTP, PIN, password, passcode and verification-code texts are excluded before <span className={em}>Run Shortcut</span>. Do not enable forwarding until the sender and credential filters have been checked.
          </Step>
          <Step n={4}>
            For the reviewed automation, set the <span className={em}>Send to Alfred</span> shortcut’s input to <span className={em}>Shortcut Input</span>. Only naturally arriving, approved provider alerts should be used to verify delivery in Alfred.
          </Step>
        </ol>
        <p className="mt-4 rounded-xl bg-surface-2 p-3 text-xs leading-5 text-muted">
          Alfred receives whatever a Shortcut forwards. A misconfigured automation can disclose personal texts or codes; the website cannot enforce its local sender filter. Keep it off until reviewed. You can reset or turn off the forwarding key at any time.
        </p>
      </Card>

      <Card title="Names on my accounts">
        <Field label="One name per line" hint="Money moving between these names counts as a transfer, not income or spending.">
          <textarea
            className={`${inputClass} h-auto min-h-24 py-2 leading-6`}
            value={names}
            maxLength={600}
            placeholder="Enter the name shown on your account"
            onChange={(event) => {
              setNames(event.target.value);
              setNamesState("idle");
            }}
          />
        </Field>
        <div className="alfred-buttonGroup--mobileStack mt-4 flex items-center justify-end gap-3">
          <p className="mr-auto text-sm" role="status" aria-live="polite">
            {typeof namesState === "object" ? (
              <span className="text-danger">{namesState.error}</span>
            ) : namesState === "saved" && !namesDirty ? (
              <span className="text-success">Saved ✓</span>
            ) : null}
          </p>
          <Button variant="primary" className="alfred-button--mobileFull" onClick={() => void saveNames()} disabled={namesState === "saving" || !namesDirty} aria-busy={namesState === "saving"}>
            {namesState === "saving" ? <Spinner /> : null}
            Save names
          </Button>
        </div>
      </Card>

      {bank.balances.length > 0 ? (
        <Card title="Balances">
          <ul className="grid gap-3 sm:grid-cols-2">
            {bank.balances.map((item) => (
              <li key={item.source} className="rounded-xl border border-line bg-bg p-3">
                <p className="text-xs text-muted">{item.label}</p>
                <p className="mt-1 font-display text-xl font-medium tabular-nums">{formatAmount(item.balance, currency)}</p>
                <p className="mt-1 text-xs text-faint">As of {shortDate(item.at)}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-faint">From your bank&apos;s last message — not live.</p>
        </Card>
      ) : null}

      <Card
        title={`Needs a label${bank.needsLabel.length ? ` (${bank.needsLabel.length})` : ""}`}
        action={
          bank.needsLabel.length > 1 && accountsAreaOn() ? (
            <Link href="/review" className={buttonClassName({ variant: "ghost", size: "sm" })}>
              Label several at once →
            </Link>
          ) : undefined
        }
      >
        {bank.needsLabel.length > 0 ? (
          <NeedsLabel items={bank.needsLabel} />
        ) : (
          <EmptyState>Nothing waiting. Payments Alfred recognises are filed straight away.</EmptyState>
        )}
      </Card>

      <Card title="How Alfred handles these">
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm leading-6 text-muted">
          <li>Recognized alert templates use Alfred&apos;s own rules. Unfamiliar alerts from selected providers, including Absa, may be processed by its AI provider and may need your review.</li>
          <li>When a bank sends several texts for one payment (a debit, a transfer, a fee), it&apos;s counted once.</li>
          <li>A card payment on hold counts straight away. If the same amount leaves later, Alfred asks whether it&apos;s the same payment.</li>
          <li>Fees are logged automatically under Fees.</li>
          <li>Loan deposits are borrowed money, so they&apos;re not counted as income.</li>
          <li>Transfers between your own accounts aren&apos;t counted as income or spending.</li>
          <li>Unknown payees get a Telegram question (held from 10pm to 7am), and Alfred remembers your answer next time.</li>
          <li>If you already told Alfred about a payment, the bank message is linked to it instead of counted twice.</li>
        </ul>
      </Card>

      <ConfirmDialog
        open={confirm === "reset"}
        title="Reset your forwarding key?"
        body="Your current Shortcut will stop working until you link it again."
        confirmLabel="Reset key"
        busy={busy}
        onConfirm={() => void createKey()}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "off"}
        title="Turn off bank messages?"
        body="Alfred will stop accepting forwarded texts. Payments already filed stay in your books."
        confirmLabel="Turn off"
        danger
        busy={busy}
        onConfirm={() => void turnOff()}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}
