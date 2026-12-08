import type { Metadata } from "next";

import { ShortcutTile } from "@/app/onboarding/balance-texts";
import { SHORTCUT_FILE } from "@/lib/onboarding/balance-texts";
import "@/app/onboarding/onboarding.css";

export const metadata: Metadata = { title: "Add Send to Alfred" };

/**
 * Alfred on the Home Screen opens this page in Safari: opening the shortcut file there would swap Alfred for
 * the file with no way back. Safari keeps this page while Shortcuts adds the file, and Alfred stays on Step 2.
 * No sign-in: the file is the same for everyone, and Alfred already copied the person's key.
 */
export default function AddShortcutPage() {
  return (
    <div className="alfred-onboarding">
      <div className="stage">
        <section className="screen bt on" aria-label="Add Send to Alfred">
          <div className="pad-top" />
          <div className="scroll">
            <h2>Add Send to Alfred</h2>
            <ShortcutTile />
          </div>
          <div className="actions">
            <a className="btn primary" href={SHORTCUT_FILE}>Add the shortcut</a>
          </div>
        </section>
      </div>
    </div>
  );
}
