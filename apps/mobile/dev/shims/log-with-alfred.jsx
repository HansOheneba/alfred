export * from '../../modules/log-with-alfred/state';

/** Only there with `--phone`, which leaves what the shortcut last did in KEY. */
const KEY = 'made-up-phone';
const kept = localStorage.getItem(KEY);
let phone = kept && JSON.parse(kept);

function change(patch) {
  phone = { ...phone, ...patch };
  localStorage.setItem(KEY, JSON.stringify(phone));
}
const nowSays = (result) => phone.lastRun && { ...phone.lastRun, result };

export default phone && {
  status: async () => phone,
  saveKey: async () => change({ hasKey: true, lastRun: phone.lastRun?.result === 'key_rejected' ? nowSays('waiting') : phone.lastRun }),
  allowAi: async (allowed) => allowed && phone.needsAi && change({ needsAi: 0, pending: 0, lastRun: nowSays('sent') }),
  clearKey: async () => change({ hasKey: false, lastRun: null, needsAi: 0, pending: 0 }),
  linkKey: async () => undefined,
  sendWaiting: async () => undefined,
};
