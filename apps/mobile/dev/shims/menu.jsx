import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';

import { SymbolView } from './symbols';

export function MenuView({ actions, onPressAction, style, children }) {
  const dark = useColorScheme() === 'dark';
  const [open, setOpen] = useState(false);
  const ink = dark ? '#ffffff' : '#000000';
  return (
    <View style={style}>
      <Pressable onPress={() => setOpen(!open)}>{children}</Pressable>
      {open ? (
        <View role="menu" style={[styles.menu, { backgroundColor: dark ? '#2c2c2e' : '#ffffff' }]}>
          {actions.map((action) => (
            <Pressable
              key={action.id}
              role="menuitem"
              disabled={action.attributes?.disabled}
              onPress={() => {
                setOpen(false);
                onPressAction({ nativeEvent: { event: action.id } });
              }}
              style={styles.item}>
              {action.image ? <SymbolView name={action.image} size={20} tintColor={ink} /> : null}
              <Text style={{ fontSize: 17, color: ink }}>{action.title}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  menu: { position: 'absolute', bottom: 52, left: 0, width: 230, borderRadius: 26, paddingVertical: 8, zIndex: 50, boxShadow: '0 8px 40px rgba(0,0,0,0.25)' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44, paddingHorizontal: 18 },
});
