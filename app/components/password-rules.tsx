import { Icon } from "@/app/onboarding/parts";
import { PASSWORD_RULES } from "@/lib/auth/password-rules";
import "./password-rules.css";

export function PasswordRules({ password }: { password: string }) {
  return (
    <ul className="password-rules" id="password-rules">
      {PASSWORD_RULES.map((rule) => {
        const met = rule.met(password);
        return <li key={rule.text} className={met ? "met" : undefined}><Icon name={met ? "check" : "info"} />{rule.text}<span className="sr-only">{met ? ", done" : ", still needed"}</span></li>;
      })}
    </ul>
  );
}
