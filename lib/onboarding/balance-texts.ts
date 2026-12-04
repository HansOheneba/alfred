/** The made-up text "Text myself a test" fills in. The person sends it to their own number; no money moves. */
export const SAMPLE_TEXT = "Payment received for GHS 1.00 from Alfred Test. Current Balance: GHS 1.00. Transaction ID: 0000000000";
export const SAMPLE_TEXT_HREF = `sms:&body=${encodeURIComponent(SAMPLE_TEXT)}`;
export const SHORTCUT_FILE = "/send-to-alfred.shortcut";
export const SHORTCUTS_APP = "shortcuts://";

/** Balance texts reach Alfred through an iPhone Shortcut, so only an iPhone gets the step, and only while bank texts are on. */
export function showsBalanceTexts(userAgent: string | null, bankTextsOn: boolean): boolean {
  return bankTextsOn && /\biPhone\b/.test(userAgent ?? "");
}

/** Where onboarding goes once the answers are saved: balance texts first on an iPhone, then the home screen steps on a phone. */
export function afterSave({ balanceTexts, homeScreen }: { balanceTexts: boolean; homeScreen: boolean }): "texts" | "home" | "first" {
  return balanceTexts ? "texts" : afterTexts({ homeScreen });
}

/** Not now, Wait for a real one and Continue all leave the step the same way. */
export function afterTexts({ homeScreen }: { homeScreen: boolean }): "home" | "first" {
  return homeScreen ? "home" : "first";
}
