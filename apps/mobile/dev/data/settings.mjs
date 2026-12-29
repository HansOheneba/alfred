import { isNew } from './clock.mjs';

export const seed = (scenario) => ({
  currency: 'GHS',
  timezone: 'Africa/Accra',
  checkins: { morning: { on: !isNew(scenario), time: '08:00' }, commute: { on: !isNew(scenario), time: '13:00' }, evening: { on: scenario !== 'empty', time: '20:00' } },
  budgetAlerts: true,
  newsEmails: scenario === 'full',
  milestones: true,
});

const shown = (world) => ({ ...world.account, ...world.settings });

export const routes = {
  'GET /api/settings': ({ world }) => ({ ok: true, ownerId: world.ownerId, settings: shown(world) }),
  'PATCH /api/settings': ({ world, body }) => {
    const { settings, account } = world;
    if (body.preferredName !== undefined) account.name = body.preferredName;
    if (body.currency) settings.currency = body.currency;
    for (const [slot, checkin] of Object.entries(settings.checkins)) {
      checkin.on = body[`${slot}Enabled`] ?? checkin.on;
      checkin.time = body[`${slot}Time`] ?? checkin.time;
    }
    return { ok: true, ownerId: world.ownerId, settings: shown(world) };
  },
  'POST /api/settings/reminders': ({ world, body }) => {
    Object.assign(world.settings, body);
    return { ok: true, ...body };
  },
};
