export type CategoryTone = 'groceries' | 'transport' | 'eating' | 'rent' | 'utilities' | 'data' | 'income' | 'invest' | 'other';
export type CategoryIcon =
  | 'fork.knife' | 'cart' | 'car' | 'house' | 'bolt' | 'wifi' | 'chart.line.uptrend.xyaxis' | 'building.columns'
  | 'plus' | 'square.grid.2x2' | 'scissors' | 'gift' | 'person' | 'person.2' | 'wineglass' | 'ellipsis' | 'tag' | 'banknote' | 'creditcard' | 'arrow.left.arrow.right';
export type CategoryLook = { tone: CategoryTone; icon: CategoryIcon };

const RULES: [RegExp, CategoryLook][] = [
  [/personal/, { tone: 'rent', icon: 'person' }],
  [/eat|restaurant|lunch|dinner|chop/, { tone: 'eating', icon: 'fork.knife' }],
  [/food|grocer|market|shop/, { tone: 'groceries', icon: 'cart' }],
  [/transport|uber|bolt|taxi|trotro|fuel|car|travel/, { tone: 'transport', icon: 'car' }],
  [/rent|home|house/, { tone: 'rent', icon: 'house' }],
  [/utilit|electric|power|water|gas|bill/, { tone: 'utilities', icon: 'bolt' }],
  [/data|airtime|internet|phone|subscri/, { tone: 'data', icon: 'wifi' }],
  [/invest|saving|pension/, { tone: 'invest', icon: 'chart.line.uptrend.xyaxis' }],
  [/loan|fee|bank/, { tone: 'other', icon: 'building.columns' }],
  [/hair|barber|salon|beauty/, { tone: 'rent', icon: 'scissors' }],
  [/people|family/, { tone: 'eating', icon: 'person.2' }],
  [/gift/, { tone: 'eating', icon: 'gift' }],
  [/social/, { tone: 'invest', icon: 'wineglass' }],
  [/misc/, { tone: 'other', icon: 'ellipsis' }],
];

export const TRANSFER_LOOK: CategoryLook = { tone: 'invest', icon: 'arrow.left.arrow.right' };
/** A payment nobody has said the reason for yet. */
export const UNKNOWN_LOOK: CategoryLook = { tone: 'other', icon: 'creditcard' };

export function categoryLook(category: string, type: 'income' | 'expense' | 'transfer' = 'expense'): CategoryLook {
  if (type === 'transfer') return TRANSFER_LOOK;
  const name = category.trim().toLowerCase();
  if (!name || /^money (in|out)$/.test(name)) return UNKNOWN_LOOK;
  if (type === 'income') return { tone: 'income', icon: 'banknote' };
  return RULES.find(([rule]) => rule.test(name))?.[1] ?? { tone: 'invest', icon: 'tag' };
}
