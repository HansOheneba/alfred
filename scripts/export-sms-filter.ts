import { writeFileSync } from "node:fs";
import { shortcutFilter } from "@/lib/bank/sms-filter";

writeFileSync("shortcuts/sms-filter.json", `${JSON.stringify(shortcutFilter(), null, 2)}\n`);
