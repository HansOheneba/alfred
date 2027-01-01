export type CategoryTone = 'groceries' | 'transport' | 'eating' | 'rent' | 'utilities' | 'data' | 'income' | 'invest' | 'growth' | 'personal' | 'urgent' | 'loan' | 'other';
export type CategoryIcon =
  | 'fork.knife' | 'cart.fill' | 'car.fill' | 'bolt.fill' | 'house.fill' | 'play.rectangle.fill' | 'wifi' | 'lock.fill' | 'chart.line.uptrend.xyaxis'
  | 'cross.case.fill' | 'person.2.fill' | 'bag.fill' | 'party.popper.fill' | 'percent' | 'calendar.badge.clock' | 'scissors' | 'gift.fill' | 'building.columns.fill'
  | 'graduationcap.fill' | 'pawprint.fill' | 'briefcase.fill' | 'building.2.fill' | 'banknote.fill' | 'arrow.uturn.backward' | 'arrow.left.arrow.right'
  | 'creditcard.fill' | 'tag.fill' | 'square.grid.2x2.fill' | 'plus' | 'ellipsis';
export type CategoryLook = { tone: CategoryTone; icon: CategoryIcon };

/** The first match wins, so a narrow name comes before a wide one: "School fees" before "fee". */
const SPENDING: readonly (readonly [RegExp, CategoryLook])[] = [
  [/personal/, { tone: 'personal', icon: 'bag.fill' }],
  [/church|mosque|tithe/, { tone: 'invest', icon: 'building.columns.fill' }],
  [/school|tuition|course/, { tone: 'transport', icon: 'graduationcap.fill' }],
  [/\b(pet|dog|cat)s?\b/, { tone: 'loan', icon: 'pawprint.fill' }],
  [/emergenc|health|hospital|pharmacy|medic|doctor/, { tone: 'urgent', icon: 'cross.case.fill' }],
  [/\beat|restaurant|lunch|dinner|chop/, { tone: 'eating', icon: 'fork.knife' }],
  [/food/, { tone: 'groceries', icon: 'fork.knife' }],
  [/grocer|market|shop/, { tone: 'groceries', icon: 'cart.fill' }],
  [/transport|uber|\bbolt\b|taxi|trotro|fuel|petrol|\bcars?\b|travel/, { tone: 'transport', icon: 'car.fill' }],
  [/\brent|home|house/, { tone: 'rent', icon: 'house.fill' }],
  [/utilit|electric|power|water|\bgas\b|bill/, { tone: 'utilities', icon: 'bolt.fill' }],
  [/subscri/, { tone: 'data', icon: 'play.rectangle.fill' }],
  [/data|airtime|internet|phone/, { tone: 'data', icon: 'wifi' }],
  [/saving/, { tone: 'income', icon: 'lock.fill' }],
  [/invest|pension/, { tone: 'growth', icon: 'chart.line.uptrend.xyaxis' }],
  [/loan|debt/, { tone: 'loan', icon: 'calendar.badge.clock' }],
  [/\bfees?\b|bank|charge/, { tone: 'other', icon: 'percent' }],
  [/hair|barber|salon|beauty/, { tone: 'rent', icon: 'scissors' }],
  [/people|family|parent/, { tone: 'eating', icon: 'person.2.fill' }],
  [/gift/, { tone: 'eating', icon: 'gift.fill' }],
  [/social/, { tone: 'invest', icon: 'party.popper.fill' }],
  [/misc/, { tone: 'other', icon: 'square.grid.2x2.fill' }],
];

/** Kinds of money in are told apart by their icons. All are green. */
const MONEY_IN: readonly (readonly [RegExp, CategoryIcon])[] = [
  [/salary|wage|\bwork|\bjob/, 'briefcase.fill'],
  [/business|shop/, 'building.2.fill'],
  [/gift/, 'gift.fill'],
  [/refund/, 'arrow.uturn.backward'],
];

export const TRANSFER_LOOK: CategoryLook = { tone: 'invest', icon: 'arrow.left.arrow.right' };
/** A payment nobody has said the reason for yet. */
export const UNKNOWN_LOOK: CategoryLook = { tone: 'other', icon: 'creditcard.fill' };

export function categoryLook(category: string, type: 'income' | 'expense' | 'transfer' = 'expense'): CategoryLook {
  if (type === 'transfer') return TRANSFER_LOOK;
  const name = category.trim().toLowerCase();
  if (!name || /^money (in|out)$/.test(name)) return UNKNOWN_LOOK;
  if (type === 'income') return { tone: 'income', icon: MONEY_IN.find(([rule]) => rule.test(name))?.[1] ?? 'banknote.fill' };
  return SPENDING.find(([rule]) => rule.test(name))?.[1] ?? { tone: 'invest', icon: 'tag.fill' };
}
