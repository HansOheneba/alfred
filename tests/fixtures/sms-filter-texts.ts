/**
 * Fictional texts in each provider's real wording. Names, numbers and IDs are
 * made up. `phrase` is the payment phrase that lets the text leave the phone,
 * or null when the phone must keep it.
 */
export const SMS_FILTER_TEXTS: { label: string; text: string; phrase: string | null }[] = [
  { label: "MoMo payment made", phrase: "momo-payment-made", text: "Payment made for GHS 25.00 to AKUA SAMPLE Current Balance: GHS 100.00 Available Balance: GHS 100.00. Reference: lunch. Transaction ID: 52100000001. Fee charged: GHS0.25 TAX charged: 0." },
  { label: "MoMo payment received", phrase: "momo-payment-received", text: "Payment received for GHS 40.00 from KWAME EXAMPLE Current Balance: GHS 140.00 . Available Balance: GHS 140.00. Reference: rent share. Transaction ID: 52100000002." },
  { label: "MoMo bundle payment", phrase: "momo-payment-for", text: "Payment for GHS44.00 to Broadband Bundle OVA.Current Balance: GHS 10.00 Available Balance: GHS 10.00. Transaction ID: 52100000003." },
  { label: "MoMo merchant payment", phrase: "momo-payment-completed", text: "Your payment of GHS 30.50 to TELECEL PUSH has been completed at 2026-11-24 20:23:55. Your new balance: GHS 70.00. Fee was GHS 0.30. Financial Transaction Id: 52100000004." },
  { label: "Absa debit", phrase: "absa-debited-credited", text: "GHS 100.00 has been debited to your account ending 1234 as of 11 Nov 2026 18:33. Your available balance is 1,947.22" },
  { label: "Absa credit", phrase: "absa-debited-credited", text: "GHS 250.00 has been credited to your account ending 1234 as of 12 Nov 2026 09:10. Your available balance is 2,197.22" },
  { label: "Absa transfer to MoMo", phrase: "absa-transfer", text: "Transfer of GHS100 from your account ending 1234 to 233240000111 AKUA SAMPLE on 11/11/26 18:33 was successful. WALLET TxnID 17900000000001" },
  { label: "Absa card hold", phrase: "absa-card-hold", text: "Transaction of USD 5.99 equivalent to GHS 75.56 earmarked on your account ending 1234 as of 07 Nov 2026 13:37 at SAMPLESTREAM_P47E4EAB37_STOCKHOLM_SE. Available balance is GHS 3321.31." },
  { label: "GCB prepaid card debit", phrase: "gcb-prepaid-card", text: "Dear AKUA SAMPLE. Your Prepaid Card 4321 has been debited with amount of : 50.00 GHANA CEDIS. Your balance is 20.00" },
  { label: "GCB Visa card debit", phrase: "gcb-visa-card", text: "Your VISA VPREPAID CLASSIC card has been debited GHS 33.19 Desc: WWW.SAMPLEGAME.COM +15870000000 HK Fee: GHS 0.00 Your balance is GHS 22.52." },
  { label: "Hubtel deposit", phrase: "hubtel-deposited", text: "GHS 60.00 was deposited into your Hubtel wallet. Available balance: GHS 160.00. Fee charged: GHS 0.00. Transaction ID: 88100001." },
  { label: "Hubtel withdrawal", phrase: "hubtel-withdrawn", text: "GHS 20.00 was withdrawn from your Hubtel wallet. Available balance: GHS 140.00. Fee charged: GHS 0.20. Transaction ID: 88100002." },
  { label: "Hubtel app transfer", phrase: "hubtel-sent-you", text: "KWAME EXAMPLE 233200000000 has sent you GHS 80.00 via https://hbtl.co/app with a Note: rent" },
  { label: "refund", phrase: "refund-reversal", text: "Refund of GHS 45.00 from SAMPLE SHOP has been credited to your wallet. Current Balance: GHS 120.00. Transaction ID: 52100000005." },
  { label: "a generic credit alert", phrase: "credit-debit-alert", text: "Credit Alert! Acct: ****5678 Amt: GHS 300.00 Desc: SALARY Bal: GHS 1,300.00" },
  { label: "a payee's own confirmation", phrase: "payee-confirmation", text: "MTN payment accepted. Cust Ref 233240000999 Amt GHS 10.0 Trans ID 17900000000099 Reference 17500000000088 7125" },
  { label: "a payee's confirmation of money received", phrase: "payee-confirmation", text: "SAMPLE SHOP payment received. Amt GHS 20.00 Trans ID 17900000000098" },
  { label: "a MoMo loan paid in", phrase: "loan-paid-in", text: "Loan of GHS 300.00 was paid into your MTN MoMo account. Sample Bank funded. GHS 330.00 will be collected on 04/01/2027." },
  { label: "a wallet pull into MoMo", phrase: "sent-to-your-account", text: "SAMPLE WALLET PULL OVA has sent GHS 200.00 to your account (FRI:233240000000/MM) through operation TRANSFER. Financial Transaction Id: 52100000006." },
  { label: "a merchant's receipt", phrase: "your-payment-received", text: "Hi AKUA, Your payment of GHS 120.00 has been received. Thank you. View full receipt here: https://r.example.test/abc" },
  { label: "a personal text about a balance", phrase: null, text: "I still owe you the GHS 50 balance" },
  { label: "a verification code", phrase: null, text: "Your verification code is 482913. Your GHS 20.00 balance top-up will follow." },
  { label: "a one-time PIN", phrase: null, text: "Payment received for GHS 5.00 pending. Your OTP is 0099." },
  { label: "a balance on its own", phrase: null, text: "Your account balance is GHS 1,250.00 as of today." },
  { label: "a personal text about a payment, with no amount", phrase: null, text: "Kofi your payment accepted, see you at 7. Balance of the plan later" },
  { label: "a promotion", phrase: null, text: "Win up to GHS 1000 this weekend! Dial *170# now." },
];
