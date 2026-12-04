// Writes the filter the iPhone Shortcut runs. Run after changing lib/bank/sms-filter.ts,
// then rebuild the Shortcut with shortcuts/build-send-to-alfred.py.
import { writeFileSync } from "node:fs";
import { shortcutFilter } from "@/lib/bank/sms-filter";

writeFileSync("shortcuts/sms-filter.json", `${JSON.stringify(shortcutFilter(), null, 2)}\n`);
