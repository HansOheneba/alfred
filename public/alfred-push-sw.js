'use strict';
// Push-only worker. No fetch handler, authenticated response cache or offline data.
const notices = {
  payment: { title: 'Payment', body: 'There’s a private update for you. Open Alfred to review.', path: '/chat' },
  bill: { title: 'Reminder', body: 'A private reminder is ready. Open Alfred to review.', path: '/dashboard' },
  weekly: { title: 'Weekly overview', body: 'Your private overview is ready. Open Alfred to review.', path: '/dashboard' },
  test: { title: 'Test', body: 'This is a test notification from Alfred.', path: '/settings' },
  message: { title: 'New message', body: 'Alfred sent you a message. Open Chat to read it.', path: '/chat' },
  checkin: { title: 'Check-in', body: 'What did you spend today?', path: '/chat' },
  budget: { title: 'Budget', body: 'One of your budgets is nearly used up.', path: '/budgets' },
};
const CHECKIN_ACTIONS = ['log', 'nothing', 'again', 'later', 'fewer', 'time', 'keep', 'quiet'];
function plainText(text) {
  return typeof text === 'string' && text.trim().length > 0 && text.length <= 180 && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(text) ? text.trim() : null;
}
async function setBadge(on) {
  // The home-screen badge stays until they answer; not every browser has it.
  try { if (on) await self.navigator.setAppBadge?.(1); else await self.navigator.clearAppBadge?.(); } catch {}
}
function paymentTarget(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value) ? value : null;
}
function noticePath(kind, targetId, view) {
  const target = kind === 'payment' ? paymentTarget(targetId) : null;
  return target ? (view === 'activity' ? '/activity?payment=' : '/chat?payment=') + target : Object.hasOwn(notices, kind) ? notices[kind].path : '/chat';
}
function paymentBody(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      typeof value.amount !== 'string' || !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(value.amount) || !/[1-9]/.test(value.amount) ||
      typeof value.currency !== 'string' || !/^[A-Z]{3}$/.test(value.currency) || (value.direction !== 'in' && value.direction !== 'out')) return null;
  const [whole, fraction = ''] = value.amount.split('.');
  const amount = (value.currency === 'GHS' ? 'GH₵' : value.currency + ' ') + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fraction.padEnd(2, '0');
  if (value.activity !== undefined) {
    if (!['card_hold', 'hold_settle'].includes(value.activity) || value.direction !== 'out' || value.transfer !== undefined) return null;
    return value.activity === 'card_hold' ? 'Card hold · ' + amount + '. Open Alfred to chat.' : 'Card settlement alert · ' + amount + '. Open Alfred to review.';
  }
  const label = input => typeof input === 'string' && input.trim().length > 0 && input.trim().length <= 60 && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(input.trim()) ? input.trim() : null;
  if (value.ask !== undefined) {
    const account = value.ask && typeof value.ask === 'object' && !Array.isArray(value.ask) && value.transfer === undefined ? label(value.ask.account) : null;
    return account ? (value.direction === 'in' ? 'Where did the ' + amount + ' in your ' + account + ' come from?' : 'Where did the ' + amount + ' from your ' + account + ' go?') : null;
  }
  if (value.transfer !== undefined) {
    if (!value.transfer || typeof value.transfer !== 'object' || Array.isArray(value.transfer)) return null;
    const from = label(value.transfer.fromAccount), to = label(value.transfer.toAccount);
    return from && to ? 'Transfer · ' + amount + ' · ' + from + ' → ' + to + '.' : 'Transfer · ' + amount + ' between your accounts.';
  }
  return (value.direction === 'in' ? 'Money in · +' : 'Money out · −') + amount + '.';
}
async function clientResult(promise, fallback) {
  let timer;
  try {
    return await Promise.race([promise, new Promise(resolve => { timer = setTimeout(() => resolve(fallback), 1000); })]);
  } catch { return fallback; }
  finally { clearTimeout(timer); }
}
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => {
  // Only the structured, server-selected preview is eligible for financial copy.
  // Arbitrary nested notification text and links remain ignored. Old payloads
  // without a structured preview keep the discreet copy.
  let kind = 'payment', targetId = null, payment = null, message = null, checkin = null, checkinTitle = null, checkinOpen = false, budget = null;
  let checkinActions = null, checkinSay = null, checkinGentle = false, checkinLetter = false, announcement = null, logged = false;
  try {
    const supplied = event.data.json();
    if (typeof supplied.kind === 'string' && Object.hasOwn(notices, supplied.kind)) kind = supplied.kind;
    if (supplied.kind === 'message' && supplied.message && typeof supplied.message === 'object') {
      const id = paymentTarget(supplied.message.id);
      const text = supplied.message.text;
      if (id) message = { id, ...(typeof text === 'string' && text.trim().length > 0 && text.length <= 180 && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(text) ? { text: text.trim() } : {}) };
    }
    // The team's announcement rides on a message, so older workers still show it as one.
    if (supplied.kind === 'message' && message && supplied.announcement && typeof supplied.announcement === 'object') {
      const title = typeof supplied.announcement.title === 'string' ? supplied.announcement.title.trim() : '';
      const text = typeof supplied.announcement.text === 'string' ? supplied.announcement.text.trim() : '';
      const plain = value => value.length > 0 && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value);
      if (plain(title) && title.length <= 80 && plain(text) && text.length <= 400) announcement = { title, text };
    }
    if (supplied.kind === 'checkin' && supplied.checkin && typeof supplied.checkin === 'object') {
      checkin = plainText(supplied.checkin.text); const title = plainText(supplied.checkin.title); checkinTitle = title && title.length <= 40 ? title : null; checkinOpen = supplied.checkin.open === true;
      // The comeback ladder names its own buttons, from a fixed set.
      if (Array.isArray(supplied.checkin.actions)) {
        checkinActions = supplied.checkin.actions.slice(0, 2).flatMap(item => {
          const label = item && plainText(item.title);
          return item && CHECKIN_ACTIONS.includes(item.action) && label && label.length <= 40 ? [{ action: item.action, title: label }] : [];
        });
      }
      const say = plainText(supplied.checkin.say);
      checkinSay = say && say.length <= 80 ? say : null;
      checkinGentle = supplied.checkin.gentle === true;
      checkinLetter = supplied.checkin.letter === true;
    }
    if (supplied.kind === 'budget' && supplied.budget && typeof supplied.budget === 'object') {
      const id = typeof supplied.budget.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(supplied.budget.id) ? supplied.budget.id : null;
      budget = { id, text: plainText(supplied.budget.text) };
    }
    if (supplied.kind === 'payment') {
      targetId = paymentTarget(supplied.targetId);
      if (targetId) {
        if (supplied.cardActivity !== undefined) {
          const card = supplied.cardActivity;
          if (supplied.payment === undefined && card && typeof card === 'object' && ['card_hold', 'hold_settle'].includes(card.activity)) payment = paymentBody(card);
        } else {
          payment = paymentBody(supplied.payment);
          // A plain logged payment opens its details in Activity; anything with a question opens Chat.
          const value = supplied.payment;
          logged = Boolean(payment) && value.ask === undefined && value.transfer === undefined && value.activity === undefined;
        }
      }
    }
  } catch {}
  const notice = notices[kind];
  if (kind === 'checkin' && (checkinGentle || checkinLetter)) {
    // The comeback ladder and the Sunday letter: one gentle notification, with its own buttons.
    event.waitUntil(self.registration.showNotification(checkinTitle || notice.title, {
      body: checkin || notice.body, data: { kind, ...(checkinSay ? { say: checkinSay } : {}) },
      tag: checkinLetter ? 'alfred-weekly' : 'alfred-checkin', actions: checkinActions || [],
    }));
    return;
  }
  if (kind === 'checkin') {
    // Each check-in replaces the last and stays until they act on it.
    event.waitUntil(Promise.all([setBadge(true), self.registration.showNotification(checkinTitle || notice.title, {
      body: checkin || notice.body, data: checkinOpen ? { kind, open: true } : { kind }, tag: 'alfred-checkin', renotify: true, requireInteraction: true,
      actions: [{ action: 'log', title: 'Log spending' }, { action: 'nothing', title: 'Nothing to log' }],
    })]));
    return;
  }
  if (kind === 'budget') {
    // One per budget and kind: nearly used up, then over.
    event.waitUntil(self.registration.showNotification(notice.title, {
      body: budget?.text || notice.body, data: { kind }, tag: budget?.id ? 'alfred-budget-' + budget.id : 'alfred-budget',
    }));
    return;
  }
  if (announcement) {
    event.waitUntil(self.registration.showNotification(announcement.title, {
      body: announcement.text, data: { kind }, tag: 'alfred-announcement-' + message.id,
    }));
    return;
  }
  event.waitUntil(self.registration.showNotification(notice.title, {
    body: message?.text || payment || notice.body, data: { kind, ...(targetId ? { targetId } : {}), ...(targetId && logged ? { view: 'activity' } : {}) },
    // A retry replaces this payment's notice, without replacing a different payment.
    ...(message ? { tag: 'alfred-message-' + message.id } : targetId ? { tag: 'alfred-payment-' + targetId } : kind !== 'payment' ? { tag: 'alfred-' + kind } : {}),
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const kind = event.notification.data?.kind;
  if (kind === 'checkin' && event.action === 'nothing') {
    event.waitUntil(fetch('/api/checkins', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answer: 'nothing' }),
    }).then(response => { if (response.ok) return setBadge(false); }, () => {}));
    return;
  }
  // "Later" and "Go quiet" need nothing more than closing it.
  if (kind === 'checkin' && (event.action === 'later' || event.action === 'quiet')) return;
  if (kind === 'checkin' && (event.action === 'fewer' || event.action === 'keep')) {
    event.waitUntil(fetch('/api/checkins', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answer: event.action === 'keep' ? 'resume' : 'fewer' }),
    }).then(() => {}, () => {}));
    return;
  }
  const say = plainText(event.notification.data?.say);
  // "Log … again" sends it to Alfred in chat, where it gets its Confirm card like any log.
  const target = kind === 'checkin' && event.action === 'again' && say ? '/chat?tap=1&say=' + encodeURIComponent(say)
    : kind === 'checkin' && event.action === 'time' ? '/settings?open=notifications'
    // A tap on a check-in opens the full-screen check-in, which they must answer.
    : kind === 'checkin' && event.notification.data?.open === true && event.action !== 'log' ? '/chat?checkin=open' : noticePath(kind, event.notification.data?.targetId, event.notification.data?.view);
  event.waitUntil((async () => {
    const href = new URL(target, self.location.origin).href;
    let windows = [];
    // navigate() is only valid for a client controlled by this worker. In
    // particular, do not take over an unrelated, uncontrolled Safari tab.
    try { windows = await clientResult(self.clients.matchAll({ type: 'window' }), []); } catch {}
    const candidates = windows.filter(client => {
      try { return client.frameType !== 'nested' && new URL(client.url).origin === self.location.origin; } catch { return false; }
    });
    const existing = candidates.find(client => client.url === href) ||
      candidates.find(client => client.focused) ||
      candidates.find(client => client.visibilityState === 'visible') || candidates[0];
    if (existing) {
      // Bring the installed app forward while the notification tap still has
      // user activation. Waiting for network navigation first can leave a slow
      // or resumed app in the background until that navigation completes.
      let focused;
      try { focused = clientResult(Promise.resolve(existing.focus()).then(() => true, () => false), false); } catch { focused = Promise.resolve(false); }
      // A successful Chat reply clears its temporary payment binding while the
      // URL can remain unchanged. Re-enter payment links even at that URL so a
      // repeated tap restores the current source rather than an unrelated turn.
      if (existing.url === href && kind !== 'payment') {
        if (await focused) return;
      } else {
        try {
          const navigated = await existing.navigate(href);
          // A focus failure is not a navigation failure. Do not open a duplicate
          // window after the intended client has already navigated successfully.
          if (navigated) { await focused; return; }
        } catch {}
      }
    }
    return self.clients.openWindow(href);
  })());
});
