import { timingSafeEqual } from "node:crypto";
import { getDatabaseSettings } from "@/lib/env";
import { dispatchScheduledNotifications } from "@/lib/notifications/service";
import { privateJSON } from "@/lib/notifications/http";
import { recoverAllIncomingPaymentMentions } from "@/lib/bank/notices";
import { logError } from "@/lib/log";
import { recoveryConfiguration,recordRecoveryCompletion,recordRecoveryFailure } from "@/lib/notifications/recovery";
import type { SupabaseSettings } from "@/lib/config";
import { dispatchMessageNotifications } from "@/lib/notifications/messages";
import { deliverCheckins } from "@/lib/reminders/checkin-delivery";
import { checkinSenders } from "@/lib/reminders/checkin-senders";
import { deliverBudgetAlerts } from "@/lib/reminders/budget-alerts";
import { deliverWeeklyLetters } from "@/lib/reminders/weekly-letter";
import { createTelegramClient } from "@/lib/telegram/client";
import { bankTextsOn } from "@/lib/bank/switch";
import { logAllOvernightTexts } from "@/lib/bank/service";
export const maxDuration=60;
export async function POST(request:Request):Promise<Response> {
  const expected=process.env.ALFRED_NOTIFICATION_CRON_SECRET?.trim();
  const supplied=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"")??"";
  const actualBytes=Buffer.from(supplied),expectedBytes=Buffer.from(expected??"");
  if(!expected||actualBytes.length!==expectedBytes.length||!timingSafeEqual(actualBytes,expectedBytes))return privateJSON({ok:false},401);
  if(process.env.ALFRED_NOTIFICATION_SCHEDULES_ENABLED!=="true")return privateJSON({ok:true,enabled:false,queued:0,owners:0});
  if(!recoveryConfiguration().configured)return privateJSON({ok:false,text:"Scheduled recovery registration metadata and interval are not configured."},503);
  let settings:SupabaseSettings|undefined;
  try{
    const deadlineAt=Date.now()+55_000;
    settings=getDatabaseSettings();
    const mentionsRecovered=!bankTextsOn()?0:await recoverAllIncomingPaymentMentions(settings).catch(()=>{
      logError("notification_mentions_recovery",new Error("Private payment mention recovery could not complete."));
      // One heartbeat covers both recovery tasks. A partial run must remain
      // unhealthy so settings and new push opt-ins cannot claim full recovery.
      throw new Error("Private payment mention recovery could not complete.");
    });
    // At each person's midnight, automation texts still waiting for a reason are logged as Alfred's best guess.
    // A failure here never blocks notifications.
    const overnight=!bankTextsOn()?0:await logAllOvernightTexts(settings,Math.min(Date.now()+10_000,deadlineAt-45_000)).catch(()=>{
      logError("bank_overnight",new Error("Overnight logging could not complete."));
      return 0;
    });
    // Check-ins repeat every 15 minutes, so they ride on this frequent run. A
    // failure here never blocks payment and message notifications.
    const checkins=await deliverCheckins({settings,now:new Date(),senders:checkinSenders(telegramSender()),deadlineAt:Math.min(Date.now()+15_000,deadlineAt-40_000)}).catch(()=>{
      logError("checkins",new Error("Check-ins could not complete."));
      return {sent:0};
    });
    const budgetAlerts=await deliverBudgetAlerts({settings,now:new Date(),senders:checkinSenders(telegramSender()),deadlineAt:Math.min(Date.now()+5_000,deadlineAt-35_000)}).catch(()=>{
      logError("budget_alerts",new Error("Budget alerts could not complete."));
      return {sent:0};
    });
    // Sunday 7 PM local: the week's letter in chat and its one push.
    const weeklyLetters=await deliverWeeklyLetters({settings,now:new Date(),senders:checkinSenders(null),deadlineAt:Math.min(Date.now()+5_000,deadlineAt-30_000)}).catch(()=>{
      logError("weekly_letters",new Error("Weekly letters could not complete."));
      return {sent:0};
    });
    const messages=await dispatchMessageNotifications(settings,new Date(),{timeBudgetMs:Math.max(0,Math.min(20_000,deadlineAt-Date.now()-20_000))});
    const result=await dispatchScheduledNotifications(settings,new Date(),{timeBudgetMs:Math.max(0,deadlineAt-Date.now())});
    await recordRecoveryCompletion(settings);
    return privateJSON({ok:true,mentionsRecovered,overnight,checkins:checkins.sent,budgetAlerts:budgetAlerts.sent,weeklyLetters:weeklyLetters.sent,messageNotifications:messages,recoveryCheckedIn:true,...result});
  }
  catch{
    if(settings)await recordRecoveryFailure(settings).catch(()=>undefined);
    return privateJSON({ok:false,text:"Scheduled notification processing could not complete."},503);
  }
}
/** Telegram, when this deployment has a bot token. */
function telegramSender():((chatId:number,text:string)=>Promise<void>)|null {
  const token=process.env.TELEGRAM_BOT_TOKEN?.trim();
  if(!token)return null;
  const telegram=createTelegramClient(token);
  return async(chatId,text)=>{await telegram.sendMessage(chatId,text);};
}
