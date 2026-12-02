"use client";

import { useState } from "react";

import { APP_URL } from "@/lib/config";
import { WaitlistForm } from "./waitlist-form";

/** For someone signed in: Open Alfred first, then the waitlist for another email if they ask for it. */
export function MemberActions({ id }: { id?: string }) {
  const [adding, setAdding] = useState(false);
  return (
    <div id={id} className="beta-member">
      <a className="beta-button beta-button-large" href={`${APP_URL}/`}>Open Alfred</a>
      {adding ? <WaitlistForm /> : (
        <button type="button" className="beta-text-button" onClick={() => setAdding(true)}>Add another email</button>
      )}
    </div>
  );
}
