import Link from "next/link";

import { AppShell } from "@/app/components/app-shell";
import { Icon } from "@/app/onboarding/parts";
import "./not-found.css";

export default function NotFound() {
  return (
    <AppShell current="missing" name="">
      <section className="alfred-missing" aria-labelledby="alfred-missing-title">
        <span className="alfred-missing-mark" aria-hidden="true"><Icon name="magnifying-glass" /></span>
        <h1 id="alfred-missing-title">This page doesn’t exist</h1>
        <Link href="/dashboard" className="alfred-missing-home">Go home</Link>
      </section>
    </AppShell>
  );
}
