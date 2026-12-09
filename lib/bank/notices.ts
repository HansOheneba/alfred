import { createHash } from "node:crypto";
import type { BankMessage } from "@/lib/bank/store";
import type { SupabaseSettings } from "@/lib/config";
import { formatAmount, toMinor } from "@/lib/finance/money";
import { loadNotificationPreferences, type NotificationPreferences } from "@/lib/notifications/store";
import { query } from "@/lib/supabase/connection";
import { knownPaymentPurpose,type StoredPaymentPurpose } from "./purpose";
import type { OwnTransferNotice } from "./own-transfers";
import { transferMention } from "./transfer-mention";
import { movedBetween } from "./automation-transfers";
import { placeName } from "./source-name";
import { createSupabaseBankStore, sentAmount } from "./store";
import { transferQuestionFor } from "./lookalikes";
import type { MovedCard, PaymentNotice } from "@/lib/accounts/messages";

/** What the automation files a payment under when nothing else explains it (lib/bank/ingest AUTOMATIC_CATEGORY). */
const LOGGED_AUTOMATICALLY = new Set(["Money in", "Money out"]);

/** Deterministic private app copy; excluded from push payloads and model history. */
export type MentionCandidate = Pick<BankMessage,
  "id"|"ownerId"|"channel"|"direction"|"kind"|"amount"|"currency"|"counterparty"|"occurredAt"|"status"|"transactionId"|"feeTransactionId"|"readBy"> & { heldUntil?:string|null;createdAt: string;purpose?:StoredPaymentPurpose|null;fee?:string;principalType?:string|null;principalAmount?:string|null;principalCurrency?:string|null;transfer?:OwnTransferNotice|null;source?:string;partner?:TransferPartner|null };
/** The other side of an automation transfer, found from the texts alone. */
export type TransferPartner = {id:string;source:string;amount:string;fee:string;counterparty?:string};
export type PaymentMention = {clientId:string;body:string;intent:"automation:incoming-payment"|"automation:outgoing-payment";ledgerChanged:boolean;requiresPurpose:boolean;moved?:MovedCard};
export const MENTION_MAX_AGE_MS = 24 * 60 * 60_000;

/** What a payment notice in Chat shows about the text: its source, when, which way, how much and with whom. */
export function noticeOf(message:{source?:string;direction:'in'|'out';kind?:string;status?:string;amount:string;currency:string;fee?:string|null;counterparty:string|null;occurredAt:string}):PaymentNotice {
  const name=message.counterparty?.trim().replace(/\s+/g,' ')??'';
  return {source:message.source??'other',direction:message.direction==='in'?'in':'out',amount:message.amount,currency:message.currency,
    party:name?(name===name.toUpperCase()?placeName('other',name):name):null,at:message.occurredAt,
    ...(message.fee&&toMinor(message.fee)>0?{fee:message.fee}:{}),...(message.kind==='card_hold'?{hold:true as const}:{}),...(message.kind==='transfer_own'&&message.status==='transfer'?{between:true as const}:{})};
}

export function incomingPaymentMention(message:MentionCandidate):PaymentMention|null {
  if (!['mac','shortcut'].includes(message.channel) || message.direction !== 'in' ||
      !['payment','unknown'].includes(message.kind) || !['needs_label','recorded','matched'].includes(message.status) ||
      !Number.isFinite(Number(message.amount)) || Number(message.amount)<=0) return null;
  if (['recorded','matched'].includes(message.status)&&!message.transactionId) return null;
  let amount:string;
  try { amount=formatAmount(message.amount,message.currency); } catch { return null; }
  const name=/https?:\/\/|www\.|[<>\[\]`]/i.test(message.counterparty)?'':message.counterparty.replace(/[\u0000-\u001f\u007f\p{Cf}]/gu,' ').replace(/\s+/g,' ').trim().slice(0,80);
  const from=name?` from ${name}`:'';
  const uncertain=message.readBy==='model'||message.kind==='unknown';
  const purpose=knownPaymentPurpose(message.purpose,message.ownerId,message.transactionId,message.counterparty);
  const requiresPurpose=message.status==='needs_label';
  let body:string;
  if (uncertain) body=requiresPurpose?`I spotted a possible incoming payment alert for ${amount}${from}. Can you check that it looks right, and tell me what it was for?`:`I spotted a possible incoming payment alert for ${amount}${from}. Please check the linked record before relying on it.`;
  else if (requiresPurpose) body=`I picked up an incoming payment alert for ${amount}${from}. What was this for? I'll leave it unlabelled until you tell me.`;
  else if (message.status==='matched') body=purpose?`That incoming payment alert for ${amount}${from} looks like your ${purpose.detail??purpose.category} entry. I've linked it, so it's only counted once.`:`That incoming payment alert for ${amount}${from} looks like an entry already in your records. What was this for? Please check the match in Review before changing it; I won't guess its purpose.`;
  else if (purpose&&LOGGED_AUTOMATICALLY.has(purpose.category)) body=`Logged ${amount}${from} · ${purpose.category}.`;
  else if (purpose) body=purpose.detail?`Got the incoming payment alert for ${amount}${from} for ${purpose.detail}. I've filed it under ${purpose.category}.`:`Got the incoming payment alert for ${amount}${from}. It's filed under ${purpose.category}.`;
  else body=`I picked up the incoming payment alert for ${amount}${from}. The linked record doesn't explain its purpose. What was this for? Please check it in Review before making a correction.`;
  // The source is an alert, not an independently verified bank settlement.
  return {clientId:`bank_notice_${createHash('sha256').update(`${message.ownerId}\0${message.id}`).digest('hex')}`,
    body,intent:'automation:incoming-payment',requiresPurpose,ledgerChanged:Boolean(message.feeTransactionId)||(message.status==='recorded'&&Boolean(message.transactionId))};
}

/** Direction-aware copy uses durable source/classification evidence only. It
 * never classifies a payment, updates a ledger or claims bank settlement. */
export function paymentActivityMention(message:MentionCandidate):PaymentMention|null {
  if(!['mac','shortcut'].includes(message.channel)||!['in','out'].includes(message.direction)||!Number.isFinite(Number(message.amount))||Number(message.amount)<=0)return null;
  if(['card_hold','hold_settle'].includes(message.kind)&&message.direction!=='out')return null;
  const ordinary=['payment','unknown','card_hold'].includes(message.kind)&&['needs_label','recorded','matched'].includes(message.status);
  const transfer=message.kind==='transfer_own'&&message.status==='transfer';
  const loan=['payment','loan_in','loan_out','loan_repay'].includes(message.kind)&&(message.status==='loan'||message.direction==='out'&&['lent','paid_back'].includes(message.status)||message.direction==='in'&&['borrowed','repaid'].includes(message.status));
  const investment=message.status==='invested'&&message.kind==='payment';
  const settlement=message.kind==='hold_settle'&&['needs_label','recorded','matched'].includes(message.status);
  if(!ordinary&&!transfer&&!loan&&!investment&&!settlement)return null;
  if(ordinary&&['recorded','matched'].includes(message.status)&&!message.transactionId)return null;
  let amount:string,fee='';
  try {
    amount=formatAmount(message.amount,message.currency);
    if(message.fee&&toMinor(message.fee)>0)fee=` The alert also lists ${formatAmount(message.fee,message.currency)} in fees.`;
  }catch{return null;}
  const ownTransfer=transferMention(message,message.transfer);
  if(ownTransfer)return {clientId:`bank_notice_${createHash('sha256').update(`${message.ownerId}\0${message.id}`).digest('hex')}`,...ownTransfer,body:ownTransfer.body+fee,
    intent:message.direction==='in'?'automation:incoming-payment':'automation:outgoing-payment'};
  const name=/https?:\/\/|www\.|[<>\[\]`]/i.test(message.counterparty)?'':message.counterparty.replace(/[\u0000-\u001f\u007f\p{Cf}]/gu,' ').replace(/\s+/g,' ').trim().slice(0,80);
  if(transfer&&message.channel==='shortcut'&&message.source){
    const clientId=`bank_notice_${createHash('sha256').update(`${message.ownerId}\0${message.id}`).digest('hex')}`;
    const intent=message.direction==='in'?'automation:incoming-payment' as const:'automation:outgoing-payment' as const;
    let body:string,moved:MovedCard|undefined;
    try{
      if(message.partner){
        // One message for both sides: what arrived, between the two places, and the sender's fee.
        const here=placeName(message.source,message.counterparty),there=placeName(message.partner.source,message.partner.counterparty);
        const outgoing=message.direction==='out'?{place:here,fee:message.fee??'0'}:{place:there,fee:message.partner.fee};
        const incomingPlace=message.direction==='in'?here:there;
        const arrived=message.direction==='in'?message.amount:message.partner.amount;
        const fee=toMinor(outgoing.fee)>0?` The ${formatAmount(outgoing.fee,message.currency)} fee counts as spending.`:'';
        body=`Moved ${formatAmount(arrived,message.currency)} ${movedBetween(outgoing.place,incomingPlace)} · Transfer between your accounts.${fee}`;
        const [fromSource,toSource]=message.direction==='out'?[message.source,message.partner.source]:[message.partner.source,message.source];
        moved={amount:arrived,currency:message.currency,from:{name:outgoing.place,source:fromSource},to:{name:incomingPlace,source:toSource},...(toMinor(outgoing.fee)>0?{fee:outgoing.fee}:{})};
      }else{
        const party=name?` ${message.direction==='in'?'from':'to'} ${name}`:'';
        body=`${amount}${party} · Transfer between your accounts.${fee}`;
      }
    }catch{return null;}
    return {clientId,body,intent,requiresPurpose:false,ledgerChanged:true,...(moved?{moved}:{})};
  }
  const party=name?` ${message.direction==='in'?'from':'to'} ${name}`:'';
  const uncertain=message.readBy==='model'||message.kind==='unknown';
  const purpose=knownPaymentPurpose(message.purpose,message.ownerId,message.transactionId,message.counterparty);
  const ownedPrincipal=message.purpose?.ownerId===message.ownerId&&message.purpose.transactionId===message.transactionId&&message.purpose.recordStatus==='active';
  let spendingAdjustment=false;
  try{spendingAdjustment=Boolean(ownedPrincipal&&message.direction==='in'&&['recorded','matched'].includes(message.status)&&message.principalType==='expense'&&message.principalCurrency===message.currency&&message.principalAmount&&toMinor(message.principalAmount)<0&&-toMinor(message.principalAmount)===toMinor(message.amount));}catch{spendingAdjustment=false;}
  // Keep incoming wording and one-reply protections in the same builder.
  if(message.direction==='in'&&ordinary&&message.kind!=='card_hold'&&!spendingAdjustment){
    const existing=incomingPaymentMention(message);return existing?{...existing,body:existing.body+fee}:null;
  }
  const direction=message.direction==='in'?'incoming':'outgoing';
  const intro=`I picked up ${uncertain?'a possible':'an'} ${direction} payment alert for ${amount}${party}.`;
  let body:string;
  const requiresPurpose=ordinary&&message.status==='needs_label';
  if(settlement)body=`${intro} It may be a card payment already recorded. Check it in Review before counting it again.`;
  else if(transfer)body=`${intro} This is marked as money moving between your own accounts, rather than spending or income.`;
  else if(loan){
    const meaning={lent:'money you lent, rather than spending',borrowed:'money you borrowed, rather than income',repaid:'a loan repayment received, rather than income',paid_back:'a loan repayment you made, rather than spending',loan:'a possible loan-related movement; check it in Review before relying on it'}[message.status as 'lent'|'borrowed'|'repaid'|'paid_back'|'loan'];
    body=`${intro} It is marked as ${meaning}.`;
  }else if(investment)body=`${intro} It is marked as an investment movement, rather than spending or income.`;
  else if(spendingAdjustment)body=`${intro} The linked record${purpose?` under ${purpose.category}`:''} reduces recorded spending rather than adding income.`;
  else if(uncertain)body=requiresPurpose?`${intro} Can you check that it looks right, and tell me what it was for?`:`${intro} Please check the linked record before relying on it.`;
  else if(requiresPurpose)body=`${intro} What was this for? I'll leave it unlabelled until you tell me.`;
  else if(message.status==='matched')body=`${intro} It is linked to an existing entry, so it is only counted once.${purpose?` It is filed under ${purpose.category}.`:' Check the match in Review before making a correction.'}`;
  else if(purpose&&LOGGED_AUTOMATICALLY.has(purpose.category))body=`Logged ${amount}${party} · ${purpose.category}.`;
  else if(purpose)body=`${intro} It is filed under ${purpose.category}${purpose.detail?` for ${purpose.detail}`:''}.`;
  else body=`${intro} The linked record does not explain its purpose. Check it in Review before making a correction.`;
  if(message.kind==='card_hold')body+=' This is a card hold; a final settlement has not been independently confirmed.';
  if(uncertain&&!ordinary&&!settlement)body+=' Please check the linked record before relying on it.';
  return {clientId:`bank_notice_${createHash('sha256').update(`${message.ownerId}\0${message.id}`).digest('hex')}`,body:body+fee,
    intent:message.direction==='in'?'automation:incoming-payment':'automation:outgoing-payment',requiresPurpose,
    // These durable classifications change financial source/loan/investment
    // context even when they intentionally create no income/expense row.
    ledgerChanged:Boolean(message.feeTransactionId)||(message.status==='recorded'&&Boolean(message.transactionId))||['transfer','lent','borrowed','repaid','paid_back','invested'].includes(message.status)};
}
export function mentionEligible(message:MentionCandidate,ownerId:string,prefs:NotificationPreferences,now:Date):boolean {
  const enabled=message.direction==='in'?prefs.paymentMentions:message.direction==='out'?prefs.outgoingMentions:false;
  const activated=message.direction==='in'?prefs.paymentMentionsSince:prefs.outgoingMentionsSince;
  if(!enabled||!activated||message.ownerId!==ownerId)return false;
  const since=Math.max(Date.parse(activated),now.getTime()-MENTION_MAX_AGE_MS);
  const occurred=Date.parse(message.occurredAt),created=Date.parse(message.createdAt);
  return Number.isFinite(since)&&Number.isFinite(occurred)&&Number.isFinite(created)&&occurred>=since&&created>=since&&
    occurred<=now.getTime()+5*60_000&&created<=now.getTime()+5*60_000;
}
export async function writePaymentMentions(
  ownerId:string,prefs:NotificationPreferences,candidates:MentionCandidate[],now:Date,
  save:(message:MentionCandidate,mention:PaymentMention)=>Promise<boolean>,
  deadlineAt=Number.POSITIVE_INFINITY,
):Promise<number> {
  let written=0;
  for(const candidate of candidates){
    if(Date.now()>=deadlineAt)break;
    if(!mentionEligible(candidate,ownerId,prefs,now))continue;
    const mention=paymentActivityMention(candidate);
    if(mention&&await save(candidate,mention))written++;
  }
  return written;
}

type CandidateRow={id:string;owner_id:string;held_until?:Date|null;source:string;partner_id?:string|null;partner_source?:string|null;partner_amount?:string|null;partner_fee?:string|null;partner_counterparty?:string|null;channel:BankMessage['channel'];direction:BankMessage['direction'];kind:BankMessage['kind'];amount:string;fee:string;currency:string;counterparty:string;occurred_at:Date;created_at:Date;status:BankMessage['status'];transaction_id:string|null;fee_transaction_id:string|null;read_by:BankMessage['readBy'];purpose_owner_id:string|null;purpose_transaction_id:string|null;purpose_category:string|null;purpose_description:string|null;purpose_record_status:string|null;principal_type:string|null;principal_amount:string|null;principal_currency:string|null};
const ACTIVITY_STATE_SQL=`((b.kind in ('payment','unknown','card_hold') and (b.status='needs_label' or (b.status in ('recorded','matched') and b.transaction_id is not null)))
  or (b.kind='transfer_own' and b.status='transfer')
  or (b.kind in ('payment','loan_in','loan_out','loan_repay') and (b.status='loan' or (b.direction='out' and b.status in ('lent','paid_back')) or (b.direction='in' and b.status in ('borrowed','repaid'))))
  or (b.kind='payment' and b.status='invested')
  or (b.kind='hold_settle' and b.status in ('needs_label','recorded','matched')))
  and (b.kind not in ('card_hold','hold_settle') or b.direction='out')
  and not (b.status='matched' and exists(select 1 from public.bank_messages twin where twin.owner_id=b.owner_id and twin.id<>b.id
    and twin.transaction_id=b.transaction_id and twin.status<>'matched'))`;
const CANDIDATE_SQL=`select b.id::text,b.owner_id::text,(to_jsonb(b)->>'held_until')::timestamptz as held_until,b.source,partner.partner_id,partner.partner_source,partner.partner_amount,partner.partner_fee,partner.partner_counterparty,b.channel,b.direction,b.kind,b.amount::text,b.fee::text,b.currency,b.counterparty,
    b.occurred_at,b.created_at,b.status,b.transaction_id::text,b.fee_transaction_id::text,b.read_by,
    t.owner_id::text as purpose_owner_id,t.transaction_id::text as purpose_transaction_id,t.category as purpose_category,t.description as purpose_description,t.status as purpose_record_status,
    t.type as principal_type,t.amount::text as principal_amount,t.currency as principal_currency
    from public.bank_messages b left join public.bank_notice_receipts r on r.owner_id=b.owner_id and r.bank_message_id=b.id
    left join public.transactions t on t.owner_id=b.owner_id and t.transaction_id=b.transaction_id and t.status='active'
    left join lateral (select p.id::text as partner_id,p.source as partner_source,p.amount::text as partner_amount,p.fee::text as partner_fee,p.counterparty as partner_counterparty
      from public.bank_messages p where b.channel='shortcut' and b.kind='transfer_own' and b.status='transfer'
        and p.owner_id=b.owner_id and p.id<>b.id and p.channel='shortcut' and p.kind='transfer_own' and p.status='transfer'
        and p.direction<>b.direction and p.currency=b.currency and ${sentAmount('b','p')}
        and p.occurred_at between b.occurred_at-interval '24 hours' and b.occurred_at+interval '24 hours'
      order by abs(extract(epoch from p.occurred_at-b.occurred_at)),p.id limit 1) partner on true`;
const toCandidate=(r:CandidateRow):MentionCandidate=>({id:r.id,heldUntil:r.held_until?new Date(r.held_until).toISOString():null,ownerId:r.owner_id,source:r.source,channel:r.channel,
    partner:r.partner_id?{id:r.partner_id,source:r.partner_source??'',amount:r.partner_amount??'0',fee:r.partner_fee??'0',counterparty:r.partner_counterparty??''}:null,direction:r.direction,kind:r.kind,amount:r.amount,fee:r.fee??'0.00',currency:r.currency,counterparty:r.counterparty,
    occurredAt:r.occurred_at.toISOString(),createdAt:r.created_at.toISOString(),status:r.status,transactionId:r.transaction_id,feeTransactionId:r.fee_transaction_id,readBy:r.read_by,
    principalType:r.principal_type??null,principalAmount:r.principal_amount??null,principalCurrency:r.principal_currency??null,
    purpose:r.purpose_owner_id&&r.purpose_transaction_id?{ownerId:r.purpose_owner_id,transactionId:r.purpose_transaction_id,category:r.purpose_category??'',description:r.purpose_description??'',recordStatus:r.purpose_record_status??''}:null});
/** A text waiting for the other side of a transfer: shown at once, marked Pending, nothing counted yet. */
function pendingMention(candidate:MentionCandidate,found:PaymentMention):PaymentMention{
  const name=/https?:\/\/|www\.|[<>\[\]`]/i.test(candidate.counterparty)?'':candidate.counterparty.replace(/[\u0000-\u001f\u007f\p{Cf}]/gu,' ').replace(/\s+/g,' ').trim().slice(0,80);
  const party=name?` ${candidate.direction==='in'?'from':'to'} ${name}`:'';
  return {...found,body:`${formatAmount(candidate.amount,candidate.currency)}${party} · Pending.`};
}
/** Recovery is bounded and independent of ingestion's duplicate response. No raw SMS is selected. */
export async function recoverPaymentActivityMentions(settings:SupabaseSettings,ownerId:string,now=new Date(),deadlineAt=Date.now()+10_000,loaded?:{ownerId:string;preferences:NotificationPreferences}):Promise<number>{
  const prefs=loaded?.ownerId===ownerId?loaded.preferences:await loadNotificationPreferences(settings,ownerId);
  const window=(enabled:boolean|undefined,value:string|null|undefined)=>enabled&&value&&Number.isFinite(Date.parse(value))?new Date(Math.max(Date.parse(value),now.getTime()-MENTION_MAX_AGE_MS)):null;
  const incomingSince=window(prefs.paymentMentions,prefs.paymentMentionsSince),outgoingSince=window(prefs.outgoingMentions,prefs.outgoingMentionsSince);
  if(!incomingSince&&!outgoingSince)return 0;
  const since=new Date(Math.min(...[incomingSince,outgoingSince].filter((value):value is Date=>value!==null).map(value=>value.getTime())));
  const rows=await query<CandidateRow>(settings,`${CANDIDATE_SQL}
    where b.owner_id=$1::uuid and r.bank_message_id is null and b.channel in ('mac','shortcut') and b.amount>0
      and ${ACTIVITY_STATE_SQL}
      and exists(select 1 from public.alfred_bank_notice_readiness(b.owner_id,b.id,now()) n where n.state='ready')
      and ((b.direction='in' and b.occurred_at>=$4::timestamptz and b.created_at>=$4::timestamptz)
        or (b.direction='out' and b.occurred_at>=$5::timestamptz and b.created_at>=$5::timestamptz))
      and b.occurred_at>=$2::timestamptz and b.created_at>=$2::timestamptz
      and b.occurred_at<=$3::timestamptz and b.created_at<=$3::timestamptz
    order by b.created_at,b.id limit 10`,[ownerId,since.toISOString(),new Date(now.getTime()+5*60_000).toISOString(),incomingSince?.toISOString()??null,outgoingSince?.toISOString()??null]);
  const candidates=rows.map(toCandidate);
  const bank=createSupabaseBankStore(settings);
  const zone=timeZoneOnce(settings,ownerId);
  return writePaymentMentions(ownerId,prefs,candidates,now,async(candidate,found)=>{
    const mention=candidate.heldUntil?pendingMention(candidate,found):await withQuestion(bank,ownerId,candidate,found,zone);
    const source={direction:candidate.direction,kind:candidate.kind,amount:candidate.amount,fee:candidate.fee,currency:candidate.currency,counterparty:candidate.counterparty,readBy:candidate.readBy,feeTransactionId:candidate.feeTransactionId,principalType:candidate.principalType,principalAmount:candidate.principalAmount,principalCurrency:candidate.principalCurrency};
    const result=await query<{written:boolean}>(settings,`select public.alfred_record_bank_activity_notice($1::uuid,$2::uuid,$3,$4,$5,$6,$7::uuid,$8::boolean,$9::jsonb,$10::jsonb) as written`,
      [ownerId,candidate.id,mention.clientId,mention.body,mention.ledgerChanged,candidate.status,candidate.transactionId,mention.requiresPurpose,candidate.purpose?JSON.stringify(candidate.purpose):null,JSON.stringify(source)]);
    const written=result[0]?.written===true;
    if(written)await dress(settings,ownerId,candidate,mention);
    return written;
  },deadlineAt);
}

/** The timezone a question names its dates in, loaded once and only if a question is asked. */
function timeZoneOnce(settings:SupabaseSettings,ownerId:string):()=>Promise<string>{
  let zone:Promise<string>|undefined;
  return ()=>zone??=query<{timezone:string}>(settings,"select timezone from public.profiles where id=$1::uuid",[ownerId]).then(rows=>rows[0]?.timezone||'Africa/Accra');
}

/** A text that may repeat an earlier one asks, so it is never merged or counted twice by guesswork.
 * A text alone that came through a bank or wallet asks whether the person moved it. */
async function withQuestion(bank:ReturnType<typeof createSupabaseBankStore>,ownerId:string,candidate:MentionCandidate,found:PaymentMention,zone:()=>Promise<string>):Promise<PaymentMention&{asks?:true}>{
  if(candidate.channel!=='shortcut'||candidate.partner||found.requiresPurpose)return found;
  const question=await transferQuestionFor(bank,ownerId,candidate.id,await zone()).catch(()=>null);
  return question?{...found,body:`${found.body} ${question.text}`,asks:true}:found;
}

/** What a notice card shows beside its words: the saved entry, the text it came from, both sides of a transfer. */
async function dress(settings:SupabaseSettings,ownerId:string,candidate:MentionCandidate,mention:PaymentMention):Promise<void>{
  // A payment it logged shows the same saved card as one told to Alfred, so the record is right there in Chat.
  if(candidate.transactionId&&!mention.requiresPurpose&&['recorded','matched'].includes(candidate.status)&&!candidate.heldUntil)
    await query(settings,`update public.messages m set meta=coalesce(m.meta,'{}'::jsonb)||jsonb_build_object('receipts',jsonb_build_array(jsonb_build_object(
        'transactionId',t.transaction_id::text,'item',t.description,'amount',t.amount::text,'currency',t.currency,'category',t.category,'date',t.transaction_date::text)))
      from public.transactions t where m.owner_id=$1::uuid and m.client_id=$2 and t.owner_id=$1::uuid and t.transaction_id=$3::uuid and t.status='active'`,
      [ownerId,mention.clientId,candidate.transactionId]).catch(()=>undefined);
  // Every automatic payment shows as a notice in Chat, with where the text came from and when.
  // A held text is marked Pending and asks nothing yet.
  const notice=candidate.heldUntil?{...noticeOf(candidate),pending:true as const}:noticeOf(candidate);
  await query(settings,`update public.messages set meta=coalesce(meta,'{}'::jsonb)||jsonb_build_object('notice',$3::jsonb)
      ||case when $4::boolean then jsonb_build_object('paymentNotice',coalesce(meta->'paymentNotice','{}'::jsonb)||jsonb_build_object('requiresPurpose',false)) else '{}'::jsonb end
    where owner_id=$1::uuid and client_id=$2 and role='assistant'`,
    [ownerId,mention.clientId,JSON.stringify(notice),Boolean(candidate.heldUntil)]).catch(()=>undefined);
  // Both sides of a transfer show as one card in Chat.
  if(mention.moved)
    await query(settings,`update public.messages set meta=coalesce(meta,'{}'::jsonb)||jsonb_build_object('moved',$3::jsonb) where owner_id=$1::uuid and client_id=$2 and role='assistant'`,
      [ownerId,mention.clientId,JSON.stringify(mention.moved)]).catch(()=>undefined);
  // One message covers both sides of a transfer: the other side shares it, and its earlier message goes, Pending or not.
  if(candidate.partner){
    const partner=candidate.partner.id;
    await query(settings,`delete from public.messages where owner_id=$1::uuid and client_id=$2 and role='assistant'`,
      [ownerId,noticeKey(ownerId,partner)]).catch(()=>undefined);
    await query(settings,`insert into public.bank_notice_receipts(owner_id,bank_message_id,message_id)
      select $1::uuid,$2::uuid,m.id from public.messages m where m.owner_id=$1::uuid and m.client_id=$3 and m.role='assistant'
      on conflict do nothing`,[ownerId,partner,mention.clientId]).catch(()=>undefined);
  }
}
/** The client id of the card a text shows as in Chat. */
export const noticeKey=(ownerId:string,bankId:string)=>`bank_notice_${createHash('sha256').update(`${ownerId}\0${bankId}`).digest('hex')}`;

/**
 * Settles Pending cards whose wait is over, in place: the same card becomes
 * the transfer, or the payment as logged with its question. A card that asks
 * whether the person moved the money also sends a notification, since it
 * needs an answer. Returns how many cards settled.
 */
export async function settlePendingNotices(settings:SupabaseSettings,ownerId:string,enqueueAsk:(bankId:string)=>Promise<unknown>=async()=>0):Promise<number>{
  const pending=await query<{bank_id:string;client_id:string}>(settings,`select b.id::text as bank_id,m.client_id from public.messages m
    join public.bank_notice_receipts r on r.owner_id=m.owner_id and r.message_id=m.id
    join public.bank_messages b on b.owner_id=r.owner_id and b.id=r.bank_message_id
    where m.owner_id=$1::uuid and m.role='assistant' and (m.meta->'notice'->>'pending')='true' and b.held_until is null and m.client_id like 'bank\\_notice\\_%'
    order by m.created_at limit 10`,[ownerId]);
  if(!pending.length)return 0;
  const bank=createSupabaseBankStore(settings);
  const zone=timeZoneOnce(settings,ownerId);
  let settled=0;
  for(const row of pending){
    const mention=await redraw(settings,bank,ownerId,row.bank_id,row.client_id,zone);
    if(mention&&'asks' in mention&&mention.asks)await enqueueAsk(row.bank_id).catch(()=>undefined);
    if(mention)settled++;
  }
  return settled;
}

/** Draws a card again, in place, from where its text stands now. Returns what it says, or null when there's nothing to show. */
async function redraw(settings:SupabaseSettings,bank:ReturnType<typeof createSupabaseBankStore>,ownerId:string,bankId:string,clientId:string,zone:()=>Promise<string>):Promise<(PaymentMention&{asks?:true})|null>{
  const candidate=(await query<CandidateRow>(settings,`${CANDIDATE_SQL} where b.owner_id=$1::uuid and b.id=$2::uuid`,[ownerId,bankId])).map(toCandidate)[0];
  const found=candidate?paymentActivityMention(candidate):null;
  if(!candidate||!found){
    await query(settings,`update public.messages set meta=jsonb_set(meta,'{notice}',(meta->'notice')-'pending') where owner_id=$1::uuid and client_id=$2 and role='assistant'`,[ownerId,clientId]);
    return null;
  }
  const mention=await withQuestion(bank,ownerId,candidate,found,zone);
  await query(settings,`update public.messages set body=$3,intent=$4,meta=(coalesce(meta,'{}'::jsonb)-'receipts'-'moved')||jsonb_build_object('ledgerChanged',$5::boolean,
      'paymentNotice',jsonb_build_object('bankMessageId',$6::text,'requiresPurpose',$7::boolean))
    where owner_id=$1::uuid and client_id=$2 and role='assistant'`,
    [ownerId,clientId,mention.body,mention.intent,mention.ledgerChanged,candidate.id,mention.requiresPurpose]);
  await dress(settings,ownerId,candidate,mention);
  return mention;
}

/**
 * Draws these texts' cards again where they already show in Chat, so a text
 * logged at midnight, or marked Between my accounts, reads as it now stands.
 * Returns how many cards changed.
 */
export async function redrawNotices(settings:SupabaseSettings,ownerId:string,bankIds:string[]):Promise<number>{
  if(!bankIds.length)return 0;
  const shown=await query<{bank_id:string;client_id:string}>(settings,`select r.bank_message_id::text as bank_id,m.client_id from public.bank_notice_receipts r
    join public.messages m on m.owner_id=r.owner_id and m.id=r.message_id and m.role='assistant'
    where r.owner_id=$1::uuid and r.bank_message_id=any($2::uuid[]) and m.client_id like 'bank\\_notice\\_%'`,[ownerId,bankIds]);
  const bank=createSupabaseBankStore(settings);
  const zone=timeZoneOnce(settings,ownerId);
  let redrawn=0;
  for(const row of shown)if(await redraw(settings,bank,ownerId,row.bank_id,row.client_id,zone))redrawn++;
  return redrawn;
}
/**
 * Gives each of these texts its own card in Chat when it shares one with the
 * other side of a transfer it's no longer part of. The shared card stays with
 * the text it was drawn for; the other text gets a new card, which the next
 * redraw fills in. A cleared Chat gets no card back.
 */
export async function separateNotices(settings:SupabaseSettings,ownerId:string,bankIds:string[]):Promise<void>{
  for(const bankId of bankIds){
    await query(settings,`with shared as (
        select m.conversation_id,m.intent from public.bank_notice_receipts r join public.messages m on m.owner_id=r.owner_id and m.id=r.message_id and m.role='assistant'
        where r.owner_id=$1::uuid and r.bank_message_id=$2::uuid and m.client_id<>$3),
      card as (insert into public.messages(conversation_id,owner_id,channel,role,body,client_id,intent,meta)
        select conversation_id,$1::uuid,'web','assistant','Payment',$3,intent,jsonb_build_object('paymentNotice',jsonb_build_object('bankMessageId',$2::text,'requiresPurpose',false)) from shared
        on conflict(owner_id,client_id,role) where client_id is not null do update set body=public.messages.body
        returning id)
      update public.bank_notice_receipts set message_id=(select id from card) where owner_id=$1::uuid and bank_message_id=$2::uuid and exists(select 1 from card)`,
      [ownerId,bankId,noticeKey(ownerId,bankId)]);
  }
}
/** Compatibility export: callers now recover each explicitly enabled direction. */
export const recoverIncomingPaymentMentions=recoverPaymentActivityMentions;
export async function recoverAllPaymentActivityMentions(settings:SupabaseSettings,now=new Date()):Promise<number>{
  const deadlineAt=Date.now()+10_000;
  const owners=await query<{owner_id:string}>(settings,`select distinct p.owner_id::text from public.notification_preferences p join public.bank_messages b on b.owner_id=p.owner_id
    left join public.bank_notice_receipts r on r.owner_id=b.owner_id and r.bank_message_id=b.id
    where r.bank_message_id is null and b.channel in ('mac','shortcut') and b.amount>0 and ${ACTIVITY_STATE_SQL}
      and exists(select 1 from public.alfred_bank_notice_readiness(b.owner_id,b.id,now()) n where n.state='ready')
      and ((b.direction='in' and p.payment_mentions and b.occurred_at>=p.payment_mentions_since and b.created_at>=p.payment_mentions_since)
        or (b.direction='out' and p.outgoing_mentions and b.occurred_at>=p.outgoing_mentions_since and b.created_at>=p.outgoing_mentions_since))
      and b.occurred_at>now()-interval '24 hours'
    order by p.owner_id::text limit 10`);
  let count=0;for(const row of owners){if(Date.now()>=deadlineAt)break;count+=await recoverPaymentActivityMentions(settings,row.owner_id,now,deadlineAt);}
  return count;
}
export const recoverAllIncomingPaymentMentions=recoverAllPaymentActivityMentions;
