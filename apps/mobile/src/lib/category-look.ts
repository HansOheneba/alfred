/**
 * The colour and icon a category gets, by the web's rules (app/components/category-look.ts), with SF Symbols
 * for the web's icons. No imports, so the root suite can check the colours match the web's.
 * Categories someone styled themselves keep these defaults in the app for now.
 */

export type CategoryTone = 'groceries' | 'transport' | 'eating' | 'rent' | 'utilities' | 'data' | 'income' | 'invest' | 'other';
export type CategoryIcon =
  | 'fork.knife' | 'cart' | 'car' | 'house' | 'bolt' | 'wifi' | 'chart.line.uptrend.xyaxis' | 'building.columns'
  | 'scissors' | 'gift' | 'banknote' | 'creditcard' | 'arrow.left.arrow.right';
export type CategoryLook = { tone: CategoryTone; icon: CategoryIcon };

const RULES: [RegExp, CategoryLook][] = [
  [/eat|restaurant|lunch|dinner|chop/, { tone: 'eating', icon: 'fork.knife' }],
  [/food|grocer|market|shop/, { tone: 'groceries', icon: 'cart' }],
  [/transport|uber|bolt|taxi|trotro|fuel|car|travel/, { tone: 'transport', icon: 'car' }],
  [/rent|home|house/, { tone: 'rent', icon: 'house' }],
  [/utilit|electric|power|water|gas|bill/, { tone: 'utilities', icon: 'bolt' }],
  [/data|airtime|internet|phone|subscri/, { tone: 'data', icon: 'wifi' }],
  [/invest|saving|pension/, { tone: 'invest', icon: 'chart.line.uptrend.xyaxis' }],
  [/loan|fee|bank/, { tone: 'other', icon: 'building.columns' }],
  [/hair|barber|salon|beauty/, { tone: 'rent', icon: 'scissors' }],
  [/people|gift|social|family/, { tone: 'eating', icon: 'gift' }],
];

/** Moves between their own accounts: the purple tile with the transfer arrows. */
export const TRANSFER_LOOK: CategoryLook = { tone: 'invest', icon: 'arrow.left.arrow.right' };

export function categoryLook(category: string, type: 'income' | 'expense' | 'transfer' = 'expense'): CategoryLook {
  if (type === 'transfer') return TRANSFER_LOOK;
  if (type === 'income') return { tone: 'income', icon: 'banknote' };
  const name = category.toLowerCase();
  return RULES.find(([rule]) => rule.test(name))?.[1] ?? { tone: 'other', icon: 'creditcard' };
}
