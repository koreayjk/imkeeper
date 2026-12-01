import React from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { C } from './theme';

/** 어디서든 빠른 추가: 잠금화면 위젯 · 액션 버튼 · 단축어 · Siri 설정 안내 */
export function QuickGuideSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    await Clipboard.setStringAsync('imbiseo://add').catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={s.header}>
        <View style={{ width: 40 }} />
        <Text style={s.hTitle}>어디서든 빠른 추가</Text>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={s.link}>닫기</Text>
        </Pressable>
      </View>
      <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}>
        <Text style={s.lead}>앱을 찾아 열지 않고, 생각난 순간 바로 적어요. 어느 방법이든 누르면 IM Keeper가 열리면서 입력칸에 커서가 가 있어요.</Text>

        <View style={s.card}>
          <Text style={s.cardTitle}>🔒 잠금화면 위젯</Text>
          <Text style={s.step}>1. 잠금화면을 길게 누르고 「사용자화」 → 「잠금 화면」</Text>
          <Text style={s.step}>2. 시계 아래 위젯 칸 → 「IM Keeper」 → 「빠른 추가」</Text>
          <Text style={s.small}>홈 화면에도 같은 위젯(작은 크기)을 놓을 수 있어요.</Text>
        </View>

        <View style={s.card}>
          <Text style={s.cardTitle}>🔘 액션 버튼 (아이폰 15 Pro 이상)</Text>
          <Text style={s.step}>1. 「단축어」 앱 → 새 단축어 → 「URL 열기」 추가</Text>
          <Text style={s.step}>2. 주소에 아래 링크를 붙여 넣고 이름을 「할 일 추가」로 저장</Text>
          <Text style={s.step}>3. 설정 → 액션 버튼 → 「단축어」 → 방금 만든 단축어</Text>
          <Pressable style={s.code} onPress={copy}>
            <Text style={s.codeText}>imbiseo://add</Text>
            <Text style={s.copy}>{copied ? '복사됨 ✓' : '복사'}</Text>
          </Pressable>
          <Text style={s.small}>같은 단축어를 제어 센터에 넣거나, 「시리야, 할 일 추가」로 불러도 돼요.</Text>
        </View>

        <View style={s.card}>
          <Text style={s.cardTitle}>✍️ 미리 적어서 열기</Text>
          <Text style={s.small}>
            링크 뒤에 글을 붙이면 그 내용이 입력칸에 미리 들어가요.{'\n'}예) imbiseo://add?text=금요일 주간보고 긴급
          </Text>
        </View>

        {Platform.OS === 'web' && (
          <Text style={s.small}>※ 위젯과 단축어는 아이폰 앱에서 쓸 수 있어요. 웹에서는 주소 뒤에 ?add 를 붙이면 바로 입력칸이 열려요.</Text>
        )}
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: C.bg },
  hTitle: { fontSize: 17, fontWeight: '700', color: C.text },
  link: { fontSize: 15, color: C.coral, fontWeight: '600' },
  lead: { fontSize: 14, color: C.sub2, lineHeight: 21, paddingHorizontal: 4 },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14, gap: 6 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: C.text, marginBottom: 2 },
  step: { fontSize: 14, color: C.text, lineHeight: 20 },
  small: { fontSize: 12.5, color: C.sub2, lineHeight: 18 },
  code: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.bg, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, marginVertical: 4 },
  codeText: { fontSize: 15, fontWeight: '700', color: C.text, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  copy: { fontSize: 13, fontWeight: '700', color: C.coral },
});
