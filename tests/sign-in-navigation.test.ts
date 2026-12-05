import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthForm } from "@/app/auth-form";

/**
 * Drives the real sign-in form without a browser. React's hooks are answered by
 * the screen below, and the router behaves like Next's: a push made inside a
 * transition keeps that transition pending until the next page lands.
 */
type Hooks = {
  state<T>(initial: T | (() => T)): [T, (next: T | ((value: T) => T)) => void];
  ref<T>(initial: T): { current: T };
  transition(): [boolean, (callback: () => void) => void];
};
const runtime = vi.hoisted(() => ({ current: null as Hooks | null, navigate: () => {} }));
vi.mock("react", async (load) => {
  const react = await load<typeof import("react")>();
  const hooks = () => runtime.current;
  return {
    ...react,
    useState: <T,>(initial: T | (() => T)) => hooks() ? hooks()!.state(initial) : react.useState(initial),
    useRef: <T,>(initial: T) => hooks() ? hooks()!.ref(initial) : react.useRef(initial),
    useTransition: () => hooks() ? hooks()!.transition() : react.useTransition(),
    useEffect: (effect: () => void, dependencies?: readonly unknown[]) => hooks() ? undefined : react.useEffect(effect, dependencies),
    useId: () => hooks() ? "sign-in" : react.useId(),
    useSyncExternalStore: <T,>(subscribe: (onChange: () => void) => () => void, read: () => T, server?: () => T) => hooks() ? server!() : react.useSyncExternalStore(subscribe, read, server),
  };
});
const router = vi.hoisted(() => ({ push: vi.fn(() => runtime.navigate()), refresh: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const auth = vi.hoisted(() => ({ verifyOtp: vi.fn(), signInWithPassword: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ createSupabaseBrowserClient: () => ({ auth }) }));

type Element = ReactElement<Record<string, unknown>>;
function nodes(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...nodes(node.props.children as ReactNode)];
}

class Screen implements Hooks {
  private states: unknown[] = [];
  private refs: { current: unknown }[] = [];
  private stateIndex = 0;
  private refIndex = 0;
  private inTransition = false;
  /** A navigation started inside a transition that hasn't landed yet. */
  private loading = false;
  value!: ReactNode;
  constructor(private props: Parameters<typeof AuthForm>[0]) {}
  state<T>(initial: T | (() => T)): [T, (next: T | ((value: T) => T)) => void] {
    const index = this.stateIndex++;
    if (!(index in this.states)) this.states[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [this.states[index] as T, (next) => { this.states[index] = typeof next === "function" ? (next as (value: T) => T)(this.states[index] as T) : next; }];
  }
  ref<T>(initial: T) {
    const index = this.refIndex++;
    this.refs[index] ??= { current: initial };
    return this.refs[index] as { current: T };
  }
  transition(): [boolean, (callback: () => void) => void] {
    return [this.loading, (callback) => {
      this.inTransition = true;
      try { callback(); } finally { this.inTransition = false; }
    }];
  }
  render() {
    this.stateIndex = 0; this.refIndex = 0;
    runtime.current = this;
    runtime.navigate = () => { if (this.inTransition) this.loading = true; };
    try { this.value = AuthForm(this.props); } finally { runtime.current = null; }
    return this;
  }
  /** The next page is on screen. */
  land() { this.loading = false; return this.render(); }
  async submit() {
    const form = nodes(this.value).find((node) => node.type === "form")!;
    await (form.props.onSubmit as (event: { preventDefault(): void }) => Promise<void>)({ preventDefault() {} });
    return this.render();
  }
  get button() { return nodes(this.value).find((node) => node.type === "button" && node.props.type === "submit")!; }
  get spinning() { return renderToStaticMarkup(this.button).includes("alfred-spin"); }
  get error() { return nodes(this.value).find((node) => typeof node.props.error === "string")?.props.error; }
}

const codeScreen = () => new Screen({ mode: "sign-in", preview: { screen: "verify", email: "ama@example.com", code: "123456" } }).render();
const passwordScreen = () => new Screen({ mode: "sign-in", preview: { screen: "credentials", method: "password", email: "ama@example.com", code: "" } }).render();

beforeEach(() => {
  auth.verifyOtp.mockResolvedValue({ error: null });
  auth.signInWithPassword.mockResolvedValue({ error: null });
});
afterEach(() => { vi.clearAllMocks(); runtime.current = null; });

describe("signing in keeps its button busy until the next page is on screen", () => {
  it("with an email code: the Sign in button spins after the code is accepted, while the next page loads", async () => {
    const screen = codeScreen();
    expect(screen.button.props.disabled).toBe(false);

    await screen.submit();

    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: "ama@example.com", token: "123456", type: "email" });
    expect(router.push).toHaveBeenCalledWith("/");
    expect(screen.button.props.disabled).toBe(true);
    expect(screen.button.props["aria-busy"]).toBe(true);
    expect(screen.spinning).toBe(true);

    screen.land();
    expect(screen.button.props.disabled).toBe(false);
    expect(screen.spinning).toBe(false);
  });

  it("with a password: the Sign in button spins until the next page lands", async () => {
    const screen = passwordScreen();
    await screen.submit();

    expect(router.push).toHaveBeenCalledWith("/");
    expect(screen.button.props["aria-busy"]).toBe(true);
    expect(screen.spinning).toBe(true);
  });

  it("frees the button and says why when the code is wrong, without going anywhere", async () => {
    auth.verifyOtp.mockResolvedValue({ error: { message: "Token has expired or is invalid" } });
    const screen = codeScreen();
    await screen.submit();

    expect(router.push).not.toHaveBeenCalled();
    expect(screen.button.props.disabled).toBe(false);
    expect(screen.spinning).toBe(false);
    expect(screen.error).toBe("Token has expired or is invalid");
  });
});
