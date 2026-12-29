import { Alert } from 'react-native';

import { matchingName, type Kind } from '@/lib/categories';

const MAX_CATEGORY = 40;

export function askNewCategory(kind: Kind, choices: readonly string[], onName: (name: string) => void) {
  Alert.prompt('New category', `Name a ${kind === 'expense' ? 'spending' : 'money in'} category for this payment.`, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Add',
      onPress: (typed?: string) => {
        const name = matchingName(typed ?? '', choices);
        if (!name) return;
        if (name.length > MAX_CATEGORY) return Alert.alert('That name is too long', 'Use a category name of up to 40 letters, numbers, spaces or simple punctuation.');
        onName(name);
      },
    },
  ]);
}
