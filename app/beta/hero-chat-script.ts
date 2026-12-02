/** Runs before first paint: when motion is allowed, the hero thread starts hidden instead of flashing the full chat. */
export const HERO_CHAT_SCRIPT = `try{if(!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.dataset.betaAnim="1"}catch(e){}`;
