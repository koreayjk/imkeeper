import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, IconName } from './Icon';
import { C } from './theme';

export type Tab = 'today' | 'calendar' | 'assistant' | 'tcs' | 'team' | 'more';

export const TABS: { key: Tab; label: string; icon: IconName }[] = [
  { key: 'today', label: '오늘', icon: 'today' },
  { key: 'calendar', label: '캘린더', icon: 'calendar' },
  { key: 'assistant', label: '비서', icon: 'sparkle' },
  { key: 'tcs', label: '보고', icon: 'report' },
  { key: 'team', label: '팀', icon: 'team' },
  { key: 'more', label: '더보기', icon: 'more' },
];

export function TabBar({ tab, onChange, badge, aiBadge }: { tab: Tab; onChange: (t: Tab) => void; badge?: number; aiBadge?: number }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 10) }]} accessibilityRole="tablist">
      {TABS.map((t) => {
        const on = tab === t.key;
        return (
          <Pressable
            key={t.key}
            onPress={() => onChange(t.key)}
            style={s.item}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t.label}
          >
            <View>
              <Icon name={t.icon} color={on ? C.ink : C.sub} />
              {t.key === 'today' && !!badge && (
                <View style={s.badge}>
                  <Text style={s.badgeText}>{badge}</Text>
                </View>
              )}
              {t.key === 'assistant' && !!aiBadge && tab !== 'assistant' && (
                <View style={[s.badge, { backgroundColor: C.ink }]}>
                  <Text style={s.badgeText}>{aiBadge}</Text>
                </View>
              )}
            </View>
            <Text style={[s.label, on ? { color: C.ink, fontWeight: '700' } : { color: C.sub }]}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: 'rgba(255,255,255,0.94)',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(23,23,26,0.08)',
  },
  item: { alignItems: 'center', gap: 3, minWidth: 56, minHeight: 44, justifyContent: 'center' },
  label: { fontSize: 11 },
  badge: { position: 'absolute', top: -4, right: -10, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
