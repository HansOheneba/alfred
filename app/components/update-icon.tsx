import { ICONS, type IconName } from "@/app/onboarding/icons";
import type { UpdateIcon as UpdateIconName } from "@/lib/whats-new";

/** Phosphor "fill" paths for the ones the shared set lacks (256 grid). */
const OWN = {
  sparkle: "M208,144a15.78,15.78,0,0,1-10.42,14.94l-51.65,19-19,51.61a15.92,15.92,0,0,1-29.88,0L78,178l-51.62-19a15.92,15.92,0,0,1,0-29.88l51.65-19,19-51.61a15.92,15.92,0,0,1,29.88,0l19,51.65,51.61,19A15.78,15.78,0,0,1,208,144ZM152,48h16V64a8,8,0,0,0,16,0V48h16a8,8,0,0,0,0-16H184V16a8,8,0,0,0-16,0V32H152a8,8,0,0,0,0,16Zm88,32h-8V72a8,8,0,0,0-16,0v8h-8a8,8,0,0,0,0,16h8v8a8,8,0,0,0,16,0V96h8a8,8,0,0,0,0-16Z",
  bell: "M221.8,175.94C216.25,166.38,208,139.33,208,104a80,80,0,1,0-160,0c0,35.34-8.26,62.38-13.81,71.94A16,16,0,0,0,48,200H88.81a40,40,0,0,0,78.38,0H208a16,16,0,0,0,13.8-24.06ZM128,216a24,24,0,0,1-22.62-16h45.24A24,24,0,0,1,128,216Z",
  lock: "M208,80H176V56a48,48,0,0,0-96,0V80H48A16,16,0,0,0,32,96V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V96A16,16,0,0,0,208,80ZM96,56a32,32,0,0,1,64,0V80H96Z",
} as const;

/** The rest come from the app's shared set. */
const SHARED: Record<Exclude<UpdateIconName, keyof typeof OWN>, IconName> = {
  chat: "chat-circle-dots", budgets: "chart-pie-slice", bolt: "lightning", wallet: "wallet", coins: "coins",
  "piggy-bank": "piggy-bank", "chart-up": "chart-line-up", phone: "device-mobile", sliders: "sliders",
};

/** One of the What's new icons, drawn in the current colour. */
export function UpdateIcon({ name, className }: { name: UpdateIconName; className?: string }) {
  if (name in OWN) return <svg className={className} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d={OWN[name as keyof typeof OWN]} /></svg>;
  return <svg className={className} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[SHARED[name as keyof typeof SHARED]] }} />;
}
