export type PasswordRule = { text: string; fix: string; met: (password: string) => boolean };

/** The iPhone app keeps its own copy in apps/mobile/src/lib/auth-view.ts; a test checks they match. */
export const PASSWORD_RULES: readonly PasswordRule[] = [
  { text: "At least 8 characters", fix: "Use at least 8 characters", met: (password) => password.length >= 8 },
  { text: "An uppercase letter", fix: "Add an uppercase letter", met: (password) => /[A-Z]/.test(password) },
  { text: "A lowercase letter", fix: "Add a lowercase letter", met: (password) => /[a-z]/.test(password) },
  { text: "A number", fix: "Add a number", met: (password) => /[0-9]/.test(password) },
  { text: "A symbol, like ! or -", fix: "Add a symbol, like ! or -", met: (password) => /[^A-Za-z0-9\s]/.test(password) },
];

export function passwordProblem(password: string): string | null {
  // The sign-in service ignores anything past 72 bytes.
  if (new TextEncoder().encode(password).length > 72) return "Use at most 72 characters";
  return PASSWORD_RULES.find((rule) => !rule.met(password))?.fix ?? null;
}
