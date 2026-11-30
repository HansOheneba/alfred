import type { ReactNode } from "react";

import { AlfredAvatar } from "@/app/components/alfred-avatar";
import "./auth-screen.css";

/** The frame around sign in: Alfred's name in the corner on the web, Alfred above the form, the form centred. */
export function AuthScreen({ children, verify = false }: { children: ReactNode; verify?: boolean }) {
  return (
    <main className={`auth-screen${verify ? " is-verify" : ""}`}>
      <p className="auth-logo">
        <AlfredAvatar sizeClass="auth-logo-mark" alt="" sizes="36px" loading="eager" />
        <span>Alfred</span>
      </p>
      <section className="auth-main">
        <div className="auth-column">
          {verify ? null : (
            <div className="auth-mark">
              <AlfredAvatar sizeClass="size-16" alt="" sizes="64px" loading="eager" />
            </div>
          )}
          {children}
        </div>
      </section>
    </main>
  );
}
