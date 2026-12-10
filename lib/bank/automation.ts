import type { SupabaseSettings,UserProfile } from '@/lib/config';
import { logError } from '@/lib/log';
import { recoverIncomingPaymentMentions,settlePendingNotices } from './notices';
import { createNotificationStore } from '@/lib/notifications/store';
import { recoverPaymentNotifications,drainOwnerNotifications } from '@/lib/notifications/service';
import { loadNotificationPreferences } from '@/lib/notifications/store';
import { deliverOwnerMessageNotifications } from '@/lib/notifications/messages';

export async function deliverBankAutomation(settings:SupabaseSettings,profile:UserProfile,deadlineAt=Date.now()+25_000):Promise<void>{
  if(Date.now()>=deadlineAt)return;
  const prefs=await loadNotificationPreferences(settings,profile.profileId).catch(()=>{logError('bank_notice_preferences',new Error('Notification preferences could not be loaded.'));return null;});
  if(!prefs||(!prefs.paymentMentions&&!prefs.outgoingMentions&&!prefs.paymentPush)||Date.now()>=deadlineAt)return;
  const mentions=async()=>{
    if(prefs.paymentMentions||prefs.outgoingMentions)await recoverIncomingPaymentMentions(settings,profile.profileId,new Date(),Math.min(deadlineAt,Date.now()+10_000),{ownerId:profile.profileId,preferences:prefs}).catch(()=>logError('bank_private_notice',new Error('Private payment notice recovery could not complete.')));
    if(Date.now()+17_000<=deadlineAt)await deliverOwnerMessageNotifications(settings,profile.profileId,{timeBudgetMs:Math.max(0,deadlineAt-Date.now())}).catch(()=>logError('bank_message_push',new Error('Message notification recovery could not complete.')));
  };
  const devices=async()=>{
    if(!prefs.paymentPush||Date.now()>=deadlineAt)return;
    await recoverPaymentNotifications(settings,profile.profileId,{deadlineAt}).catch(()=>logError('bank_push_enqueue',new Error('Payment notification recovery could not complete.')));
    if(Date.now()>=deadlineAt)return;
    await drainOwnerNotifications(settings,profile.profileId,{timeBudgetMs:Math.max(0,deadlineAt-Date.now())}).catch(()=>logError('bank_push_delivery',new Error('Payment notification delivery could not complete.')));
  };
  if(prefs.paymentMentions||prefs.outgoingMentions)await Promise.race([
    settlePendingNotices(settings,profile.profileId,(id)=>createNotificationStore(settings).enqueuePaymentAsk(profile.profileId,id)).catch(()=>logError('bank_pending_notice',new Error('Pending payment cards could not settle.'))),
    new Promise(resolve=>setTimeout(resolve,3_000)),
  ]);
  await Promise.all([mentions(),devices()]);
}
