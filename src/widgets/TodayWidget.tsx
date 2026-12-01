// 홈 화면 위젯: 오늘 할 일 (iOS). 'widget' 함수 안에서는 바깥 값·훅·import 를 쓸 수 없음.
import { HStack, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, lineLimit, padding, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { WidgetProps as TodayWidgetProps } from '../widgetData';

const TodayWidget = (p: TodayWidgetProps, env: WidgetEnvironment) => {
  'widget';
  const small = env.widgetFamily === 'systemSmall';
  const max = small ? 2 : env.widgetFamily === 'systemLarge' ? 8 : 4;
  const list = p.items.slice(0, max);
  const more = p.items.length - list.length;
  return (
    <VStack
      alignment="leading"
      spacing={small ? 4 : 6}
      modifiers={[
        containerBackground({ type: 'linearGradient', colors: ['#F3EEEA', '#F7C3AA'], startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } }, 'widget'),
        widgetURL('imbiseo://today'),
      ]}
    >
      <HStack>
        <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle('#6B6B72')]}>{p.date}</Text>
        <Spacer />
        {p.overdue > 0 ? <Text modifiers={[font({ size: 12, weight: 'bold' }), foregroundStyle('#B23A2C')]}>{`밀림 ${p.overdue}`}</Text> : null}
      </HStack>
      <Text modifiers={[font({ size: small ? 26 : 22, weight: 'bold' }), foregroundStyle('#17171A')]}>{`할 일 ${p.count}`}</Text>
      {list.length === 0 ? (
        <Text modifiers={[font({ size: 13 }), foregroundStyle('#55555C')]}>{p.empty}</Text>
      ) : null}
      {list.map((it, i) => (
        <HStack key={String(i)} spacing={6}>
          <Text modifiers={[font({ size: 10 }), foregroundStyle(it.late ? '#D9483B' : it.c)]}>●</Text>
          <Text modifiers={[font({ size: small ? 12 : 13, weight: 'medium' }), foregroundStyle('#17171A'), lineLimit(1)]}>{it.t}</Text>
          <Spacer />
          {small ? null : <Text modifiers={[font({ size: 11 }), foregroundStyle(it.late ? '#B23A2C' : '#6B6B72')]}>{it.s}</Text>}
        </HStack>
      ))}
      {more > 0 ? <Text modifiers={[font({ size: 11 }), foregroundStyle('#6B6B72')]}>{`외 ${more}개`}</Text> : null}
      <Spacer />
    </VStack>
  );
};

const initial: TodayWidgetProps = { date: '', count: 0, overdue: 0, items: [], empty: '앱을 열면 오늘 할 일이 보여요' };
export default createWidget('TodayWidget', TodayWidget, initial);
