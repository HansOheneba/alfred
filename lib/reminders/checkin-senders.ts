import { pushConfiguration } from "@/lib/notifications/push";
import type { CheckinSenders } from "@/lib/reminders/checkin-delivery";

export function checkinSenders(telegram: CheckinSenders["telegram"]): CheckinSenders {
  const push = process.env.ALFRED_PUSH_DELIVERY_ENABLED === "true" ? pushConfiguration().config : null;
  return { telegram, push: push ? { config: push } : null };
}
