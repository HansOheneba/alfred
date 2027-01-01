import type { CSSProperties } from "react";

import { AlfredAvatar } from "@/app/components/alfred-avatar";
import { HeroChat } from "./hero-chat";
import { HERO_CHAT_SCRIPT } from "./hero-chat-script";
import { AlfredBubble, CategoryBadge, Logo, PaymentRow, SiteIcon, WhereItWent, YouBubble, type MonthSlice, type SiteIconName } from "./parts";
import { MemberActions } from "./member-actions";
import { WaitlistForm } from "./waitlist-form";
import { openSignUpOn } from "@/lib/auth/open-sign-up";
import { APP_URL } from "@/lib/config";
import "./beta.css";



const CITIES = [
  { city: "London", currency: "GBP", tone: "eating", typed: "Oat latte 3.40", amount: "−GBP 3.40", name: "Oat latte", category: "Eating out" },
  { city: "Lagos", currency: "NGN", tone: "transport", typed: "Bus to work 700", amount: "−NGN 700.00", name: "Bus to work", category: "Transport" },
  { city: "Nairobi", currency: "KES", tone: "rent", typed: "December rent 45,000", amount: "−KES 45,000.00", name: "December rent", category: "Rent" },
  { city: "Madrid", currency: "EUR", tone: "groceries", typed: "Market run 23.80", amount: "−EUR 23.80", name: "Market run", category: "Groceries" },
] as const;

const EUR_MONTH: MonthSlice[] = [
  { label: "Rent", amount: "EUR 950.00", share: 950, tone: "rent" },
  { label: "Groceries", amount: "EUR 310.00", share: 310, tone: "groceries" },
  { label: "Utilities", amount: "EUR 120.00", share: 120, tone: "utilities" },
  { label: "Everything else", amount: "EUR 415.00", share: 415, tone: "other" },
];

const TRUST: { icon: SiteIconName; tone: string; title: string; body: string }[] = [
  { icon: "lock", tone: "rent", title: "Private by default", body: "What you log is only visible to you. Delete all of it from Settings whenever you like." },
  { icon: "bank", tone: "data", title: "No bank login", body: "Alfred never asks for your bank details or connects to your accounts. You choose what to share." },
  { icon: "globe", tone: "groceries", title: "Your currency", body: "Pick your currency when you sign up. Every amount, budget and summary uses it, wherever you live." },
];

const BETA_FAQ = [
  { q: "Who can use Alfred?", a: "Anyone can join the waitlist. We let people in a small batch at a time so we can listen closely to everyone using Alfred." },
  { q: "When will I get my invite?", a: "Invites go out in small groups, in the order people joined. When it’s your turn, we’ll email you a link to make your account." },
];

const OPEN_FAQ = [{ q: "Who can use Alfred?", a: "Anyone. Create an account with your email and start telling Alfred what you spend." }];

const FAQ = [
  { q: "Do I need to connect my bank?", a: "No. Alfred never asks for your bank login. You tell it what you spent or got paid, and that’s all it knows." },
  { q: "Which currencies does Alfred work in?", a: "The one you use. Pick it when you sign up, and every amount, budget and summary is shown in it, whether that’s cedis, naira, pounds, shillings, euros or dollars." },
  { q: "Can I delete my data?", a: "Yes. You can delete everything you’ve logged from Settings at any time, and it’s gone for good." },
];

function OpenAlfred() {
  return <a className="beta-button" href={`${APP_URL}/`}>Open Alfred</a>;
}

function CreateAccount({ id }: { id?: string }) {
  return <a id={id} className="beta-button beta-button-large" href={`${APP_URL}/signup`}>Create account</a>;
}

export function BetaSite({ member, open = openSignUpOn() }: { member: boolean; open?: boolean }) {
  return (
    <div className="beta">
      <script dangerouslySetInnerHTML={{ __html: HERO_CHAT_SCRIPT }} />

      <header className="beta-nav beta-wrap">
        <a href="#top" aria-label="Alfred"><Logo /></a>
        {member ? <OpenAlfred /> : <a className="beta-button" href={open ? `${APP_URL}/signup` : "#join"}>{open ? "Create account" : "Join the waitlist"}</a>}
      </header>

      <main id="top">
        <section className="beta-hero beta-wrap" aria-labelledby="hero-title">
          <div className="beta-hero-copy">
            <h1 id="hero-title" className="beta-hero-title">
              Text what<br /> you spent. <span>See where<br /> it went.</span>
            </h1>
            <p className="beta-lead">Type a payment the way you’d text a friend. Alfred logs it, sorts it and adds it to your month, in your own currency. No bank login.</p>
            {member ? <MemberActions id="join" /> : open ? <CreateAccount id="join" /> : <WaitlistForm id="join" />}
          </div>
          <HeroChat />
        </section>

        <section className="beta-section beta-currency beta-wrap" aria-labelledby="currency-title">
          <div className="beta-currency-head">
            <h2 id="currency-title" className="beta-h2">Your money,<br />wherever you are</h2>
            <p className="beta-lead">Set your currency once. Every message, budget and summary stays in it, whether that’s pounds, naira, shillings or euros.</p>
          </div>
          <ul className="beta-cities">
            {CITIES.map((item) => (
              <li key={item.city} className="beta-city" style={{ background: `var(--cat-${item.tone}-bg)` }}>
                <p className="beta-city-name">{item.city}<span>{item.currency}</span></p>
                <YouBubble>{item.typed}</YouBubble>
                <div className="beta-city-logged">
                  <p className="beta-city-amount tabular-nums">{item.amount}</p>
                  <p className="beta-city-meta"><CategoryBadge category={item.category} size={28} />{item.name} · {item.category}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="beta-section beta-how beta-wrap" aria-labelledby="how-title">
          <h2 id="how-title" className="beta-h2">From one message<br />to a clear month</h2>
          <ol className="beta-steps">
            <li>
              <div className="beta-step-visual"><YouBubble>Saturday shop 31.40</YouBubble></div>
              <h3>Tell Alfred</h3>
              <p>Type what you paid the way you’d text a friend. No forms, no categories to pick.</p>
            </li>
            <li>
              <div className="beta-step-visual"><div className="beta-card"><PaymentRow name="Saturday shop" category="Groceries" meta="Groceries · Today" amount="−EUR 31.40" /></div></div>
              <h3>Alfred logs it</h3>
              <p>Amount, category and date are saved in your own currency, ready to check or change.</p>
            </li>
            <li>
              <div className="beta-step-visual"><WhereItWent slices={EUR_MONTH} /></div>
              <h3>See where it went</h3>
              <p>Your month sorts itself into a clear picture of what came in and where it went.</p>
            </li>
          </ol>
        </section>

        <section className="beta-section beta-features beta-wrap" aria-labelledby="features-title">
          <h2 id="features-title" className="beta-h2">Made for how you already<br />talk about money</h2>
          <div className="beta-bento">
            <article className="beta-tile beta-tile-chat">
              <h3>Log a payment in one message</h3>
              <p>Lunch, rent, a bus fare, money from a side job. Write it however you like and Alfred files it in the right place.</p>
              <div className="beta-tile-chat-thread">
                <YouBubble>Taxi home 4,500</YouBubble>
                <AlfredBubble>Logged NGN 4,500.00 under Transport.</AlfredBubble>
                <YouBubble>Bought fabric at the market, 12,000</YouBubble>
                <AlfredBubble>Logged NGN 12,000.00. I made a new category for it: Sewing.</AlfredBubble>
                <div className="beta-card is-quiet"><PaymentRow name="Fabric" category="Sewing" meta="Sewing · Today" amount="−NGN 12,000.00" /></div>
                <YouBubble>Got paid 450,000 from work</YouBubble>
                <AlfredBubble>NGN 450,000.00 added as money in.</AlfredBubble>
              </div>
            </article>
            <div className="beta-bento-side">
              <article className="beta-tile beta-tile-budgets">
                <h3>Budgets that start from your real spending</h3>
                <p>After a few weeks, Alfred suggests a limit for each category from what you actually spend. Keep it, change it or skip it.</p>
                <div className="beta-tile-stack">
                  <AlfredBubble>You spend about USD 420 a month on groceries. Want a USD 450 budget?</AlfredBubble>
                  <div className="beta-chips" aria-hidden="true">
                    <span className="beta-chip is-selected"><svg viewBox="0 0 256 256" fill="currentColor"><path d="M205.66,85.66l-96,96a8,8,0,0,1-11.32,0l-40-40a8,8,0,0,1,11.32-11.32L104,164.69l90.34-90.35a8,8,0,0,1,11.32,11.32Z" /></svg>Set it</span>
                    <span className="beta-chip">Change the amount</span>
                  </div>
                  <div className="beta-card beta-budget">
                    <p className="beta-budget-top"><span>Groceries</span><span className="tabular-nums">USD 85 left</span></p>
                    <span className="beta-budget-bar" aria-hidden="true"><span style={{ width: `${(365 / 450) * 100}%` }} /></span>
                    <p className="beta-budget-sub tabular-nums">USD 365 of 450</p>
                  </div>
                </div>
              </article>
              <article className="beta-tile beta-tile-checkins">
                <h3>Check-ins that help you keep up</h3>
                <p>Choose when Alfred checks in. If you haven’t logged yet, the reminder keeps coming back until you do.</p>
                <div className="beta-reminder" aria-hidden="true">
                  <p className="beta-reminder-head"><AlfredAvatar sizeClass="size-[22px]" sizes="44px" /><b>Alfred</b><span>now</span></p>
                  <p className="beta-reminder-title">Still nothing logged today</p>
                  <p className="beta-reminder-body">What did you spend today?</p>
                  <p className="beta-reminder-reply"><span>Type what you spent</span><span className="beta-reminder-send"><SiteIcon name="send" size={18} /></span></p>
                  <p className="beta-reminder-actions"><span>Nothing today</span><span>Snooze 15 min</span></p>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="beta-trust beta-wrap" aria-labelledby="trust-title">
          <div className="beta-trust-panel">
            <h2 id="trust-title" className="beta-h2">Your money stays yours</h2>
            <ul className="beta-trust-items">
              {TRUST.map((item) => (
                <li key={item.title}>
                  <span className="beta-trust-icon" style={{ color: `var(--cat-${item.tone})` } as CSSProperties}><SiteIcon name={item.icon} /></span>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="beta-faq beta-wrap" aria-labelledby="faq-title">
          <h2 id="faq-title" className="beta-h2">Questions</h2>
          <div className="beta-faq-list">
            {[...(open ? OPEN_FAQ : BETA_FAQ), ...FAQ].map((item, index) => (
              <details key={item.q} open={index === 0}>
                <summary>
                  {item.q}
                  <svg className="beta-faq-chevron" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 9.8 12.8 17.3a1.1 1.1 0 0 1-1.6 0L3.7 9.8a1.13 1.13 0 0 1 1.6-1.6l6.7 6.7 6.7-6.7a1.13 1.13 0 0 1 1.6 1.6Z" /></svg>
                </summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="beta-footer beta-wrap">
        <div className="beta-band">
          <div className="beta-band-copy">
            {member ? (
              <>
                <h2 className="beta-h2">You’re in</h2>
                <MemberActions />
              </>
            ) : open ? (
              <>
                <h2 className="beta-h2">Start today</h2>
                <CreateAccount />
              </>
            ) : (
              <>
                <h2 className="beta-h2">Get your invite</h2>
                <p className="beta-lead">Join the waitlist and we’ll email you when it’s your turn.</p>
                <WaitlistForm />
              </>
            )}
          </div>
          <AlfredAvatar sizeClass="beta-band-avatar" sizes="(max-width: 760px) 200px, 340px" />
        </div>
        <div className="beta-bottom">
          <p className="beta-bottom-brand"><Logo /><span>© 2026 Alfred</span></p>
          <nav className="beta-bottom-links" aria-label="Legal">
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
            <a href="/support">Support</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
