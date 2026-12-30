import { at, idOf, isNew } from './clock.mjs';

const post = (name, back, updates) => ({ id: idOf(name), postedAt: at(back, '09:00'), updates: updates.map(([icon, heading, line]) => ({ icon, heading, line })) });

const POSTS = [
  post('december', 4, [
    ['phone', 'Alfred on iPhone', 'Your money in your pocket, with a proper app.'],
    ['bolt', 'Automated logging', 'Payment texts log themselves. You only say what they were for.'],
    ['lock', 'Private by default', ''],
  ]),
  post('november', 33, [
    ['budgets', 'Budget suggestions', 'Alfred offers a budget once a habit forms.'],
    ['chart-up', 'Six months side by side', 'See which way things are heading.'],
  ]),
  post('october', 62, [['chat', 'Undo in chat', 'Take back a payment right after you save it.']]),
];

export const seed = (scenario) => (isNew(scenario) ? [] : POSTS);

export const routes = {
  'GET /api/whats-new': ({ world }) => ({ ok: true, posts: world.whatsNew }),
};
