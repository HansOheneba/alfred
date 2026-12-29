import { useEffect, useEffectEvent, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

const DROP = 10;

/** Page and form sheets leave the status bar showing, as on iPhone. Nothing slides. */
export default function Modal({ visible = true, transparent, presentationStyle, onRequestClose, onDismiss, onShow, children }) {
  const insets = useSafeAreaInsets();
  const wasOpen = useRef(false);
  const tell = useEffectEvent(() => (visible ? onShow?.() : wasOpen.current && onDismiss?.()));
  useEffect(() => {
    tell();
    wasOpen.current = visible;
  }, [visible]);
  if (!visible) return null;
  const sheet = !transparent && (presentationStyle === 'pageSheet' || presentationStyle === 'formSheet');
  const inside = sheet ? { ...insets, top: 0 } : insets;
  return createPortal(
    <View aria-modal role="dialog" style={styles.cover}>
      {sheet ? <Pressable aria-hidden focusable={false} onPress={onRequestClose} style={[styles.cover, styles.dim]} /> : null}
      <SafeAreaInsetsContext.Provider value={inside}>
        <View style={[styles.cover, sheet && { top: insets.top + DROP, borderTopLeftRadius: 38, borderTopRightRadius: 38, overflow: 'hidden' }, !sheet && !transparent && styles.solid]}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>,
    document.body,
  );
}

const styles = StyleSheet.create({
  cover: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100 },
  dim: { backgroundColor: 'rgba(0,0,0,0.3)' },
  solid: { backgroundColor: 'Canvas' },
});
