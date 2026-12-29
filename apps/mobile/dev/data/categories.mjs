import { idOf, isNew } from './clock.mjs';

const own = (name, type) => ({ categoryId: idOf(`category ${name}`), name, type });

export const seed = (scenario) => (isNew(scenario) ? [] : [own('Church', 'expense'), own('School fees', 'expense'), own('Pets', 'expense'), own('Side work', 'income')]);

export const routes = {
  'GET /api/categories': ({ world }) => ({ ok: true, ownerId: world.ownerId, categories: world.categories }),
  'POST /api/categories': ({ world, body }) => {
    if (world.categories.some((item) => item.name.toLowerCase() === body.name.toLowerCase())) return [409, { ok: false, text: `You already have ${body.name}.` }];
    const category = own(body.name, body.type);
    world.categories.push(category);
    return { ok: true, category };
  },
  'DELETE /api/categories': ({ world, body }) => {
    const gone = world.categories.find((item) => item.categoryId === body.categoryId);
    world.categories = world.categories.filter((item) => item !== gone);
    for (const row of world.payments) if (gone && row.category === gone.name) row.category = body.moveTo;
    return { ok: true };
  },
};
