import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { C } from './theme';

export function Chip({
  label,
  active,
  color,
  onPress,
  small,
}: {
  label: string;
  active?: boolean;
  color?: string;
  onPress?: () => void;
  small?: boolean;
}) {
  const bg = active ? color ?? C.accent : C.chip;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.chip, small && s.small, { backgroundColor: bg }, pressed && { opacity: 0.7 }]}>
      <Text style={[s.text, small && { fontSize: 13 }, { color: active ? '#fff' : C.text }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, marginRight: 8, marginBottom: 8 },
  small: { paddingHorizontal: 11, paddingVertical: 6 },
  text: { fontSize: 14.5, fontWeight: '600' },
});
