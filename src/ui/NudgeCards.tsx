import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Nudge, NudgeAction } from '../insights';
import { C } from './theme';

const TAG_COLOR: Record<Nudge['tone'], string> = {
  late: C.dangerText,
  busy: '#1F5FD1',
  habit: '#5B3FC4',
  review: '#1C6B4C',
  evening: '#9A4A12',
  team: '#0E7490',
};

export function NudgeCards({ nudges, onAction }: { nudges: Nudge[]; onAction: (n: Nudge, a: NudgeAction) => void }) {
  if (!nudges.length) return null;
  return (
    <View style={{ gap: 10 }}>
      {nudges.map((n) => (
        <View key={n.id} style={s.card}>
          <Text style={[s.tag, { color: TAG_COLOR[n.tone] }]}>{n.tag}</Text>
          <Text style={s.title}>{n.title}</Text>
          {!!n.body && <Text style={s.body}>{n.body}</Text>}
          <View style={s.row}>
            {n.actions.map((a, i) => (
              <Pressable key={a.label} onPress={() => onAction(n, a)} style={[s.btn, i === 0 ? s.btnDark : s.btnLight]} accessibilityRole="button">
                <Text style={[s.btnText, i === 0 && { color: '#fff' }]}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 14, gap: 5 },
  tag: { fontSize: 12, fontWeight: '700' },
  title: { fontSize: 15, fontWeight: '600', color: C.text, lineHeight: 21 },
  body: { fontSize: 13, color: C.sub2, lineHeight: 19 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  btn: { minHeight: 34, paddingHorizontal: 13, borderRadius: 17, justifyContent: 'center' },
  btnDark: { backgroundColor: C.ink },
  btnLight: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#E4E1DD' },
  btnText: { fontSize: 13, color: C.text, fontWeight: '500' },
});
