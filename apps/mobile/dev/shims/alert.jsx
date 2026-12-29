import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Pressable, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';

function Box({ title, message, buttons, prompt, close }) {
  const dark = useColorScheme() === 'dark';
  const [typed, setTyped] = useState(prompt?.start ?? '');
  const ink = { color: dark ? '#ffffff' : '#000000' };
  const stacked = buttons.length > 2 || buttons.some((button) => button.text.length > 13);
  return (
    <View style={styles.cover} role="alertdialog" aria-label={title}>
      <View style={[styles.box, { backgroundColor: dark ? '#2c2c2e' : '#ffffff' }]}>
        <Text style={[styles.title, ink]}>{title}</Text>
        {message ? <Text style={[styles.message, ink]}>{message}</Text> : null}
        {prompt ? <TextInput autoFocus value={typed} onChangeText={setTyped} secureTextEntry={prompt.type === 'secure-text'} style={[styles.input, ink, { backgroundColor: dark ? '#1c1c1e' : '#f2f2f7' }]} /> : null}
        <View style={[styles.buttons, stacked && styles.column]}>
          {buttons.map((button) => (
            <Pressable
              key={button.text}
              accessibilityRole="button"
              onPress={() => {
                close();
                button.onPress?.(prompt ? typed : undefined);
              }}
              style={[styles.button, !stacked && styles.half, { backgroundColor: dark ? '#48484a' : '#e9e9eb' }]}>
              <Text style={[styles.buttonText, ink, button.style === 'destructive' && styles.red]}>{button.text}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

function open(props) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const close = () => {
    root.unmount();
    host.remove();
  };
  root.render(<Box {...props} buttons={props.buttons?.length ? props.buttons : [{ text: 'OK' }]} close={close} />);
}

export default class Alert {
  static alert(title, message, buttons) {
    open({ title, message, buttons });
  }
  static prompt(title, message, buttons, type = 'plain-text', start = '') {
    open({ title, message, buttons: typeof buttons === 'function' ? [{ text: 'Cancel' }, { text: 'OK', onPress: buttons }] : buttons, prompt: { type, start } });
  }
}

const styles = StyleSheet.create({
  cover: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 200, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center' },
  box: { width: 300, borderRadius: 34, padding: 20, gap: 8 },
  title: { fontSize: 17, fontWeight: '600' },
  message: { fontSize: 15, lineHeight: 20 },
  input: { height: 40, borderRadius: 12, paddingHorizontal: 12, fontSize: 16, marginTop: 6 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 12 },
  column: { flexDirection: 'column' },
  half: { flex: 1 },
  button: { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 17, fontWeight: '500' },
  red: { color: '#ff3b30' },
});
