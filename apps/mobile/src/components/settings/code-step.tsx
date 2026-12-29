import { StyleSheet, View } from 'react-native';

import { TextLink } from '@/components/auth/parts';
import { Problem } from '@/components/money/form';
import { OtpInput } from '@/components/otp-input';
import { Labelled } from '@/components/settings/fields';

export function CodeStep({ label, round, code, problem, busy, onChange, onResend }: {
  label: string;
  round: number;
  code: string;
  problem: string | null;
  busy: boolean;
  onChange: (code: string) => void;
  onResend: () => void;
}) {
  return (
    <View>
      <Labelled label={label}>
        <OtpInput key={round} ref={null} value={code} onChange={onChange} refused={problem !== null} />
      </Labelled>
      <View style={styles.again}>
        <TextLink title="Send a new code" side="flex-start" disabled={busy} onPress={onResend} />
      </View>
      {problem ? <Problem text={problem} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ again: { paddingLeft: 4 } });
