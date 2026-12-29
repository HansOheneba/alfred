import { Text } from 'react-native';

import { Sheet } from '@/components/money/sheet';

export function AutomationStatus({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title="Automated logging" onClose={onClose} onDismissed={() => {}}>
      <Text>Automated logging</Text>
    </Sheet>
  );
}
