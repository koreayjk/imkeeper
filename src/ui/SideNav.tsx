import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from './Icon';
import { Tab, TABS } from './TabBar';
import { C } from './theme';

/** 넓은 화면(웹 데스크탑)에서 아래 탭바 대신 쓰는 왼쪽 메뉴 */
export function SideNav({ tab, onChange, badge, aiBadge }: { tab: Tab; onChange: (t: Tab) => void; badge?: number; aiBadge?: number }) {
  return (
    <View style={s.nav} accessibilityRole="tablist">
      <Text style={s.brand}>IM Keeper</Text>
      {TABS.map((t) => {
        const on = tab === t.key;
        const n = t.key === 'today' ? badge : t.key === 'assistant' && tab !== 'assistant' ? aiBadge : 0;
        return (
          <Pressable
            key={t.key}
            onPress={() => onChange(t.key)}
            style={[s.item, on && s.itemOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t.label}
          >
            <Icon name={t.icon} color={on ? C.ink : C.sub} />
            <Text style={[s.label, on && { color: C.ink, fontWeight: '700' }]}>{t.label}</Text>
            {!!n && (
              <View style={[s.badge, t.key === 'assistant' && { backgroundColor: C.ink }]}>
                <Text style={s.badgeText}>{n}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  nav: { width: 220, paddingTop: 28, paddingHorizontal: 14, gap: 4, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: 'rgba(23,23,26,0.1)', backgroundColor: 'rgba(255,255,255,0.45)' },
  brand: { fontSize: 20, fontWeight: '800', color: C.ink, letterSpacing: -0.4, paddingHorizontal: 12, paddingBottom: 18 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 12 },
  itemOn: { backgroundColor: '#fff' },
  label: { flex: 1, fontSize: 15, color: C.sub },
  badge: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
});
