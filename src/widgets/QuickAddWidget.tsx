// 잠금화면·홈 화면 위젯: 누르면 IM Keeper가 열리면서 바로 할 일 입력칸에 커서 (imbiseo://add)
// 'widget' 함수 안에서는 바깥 값·훅·import 를 쓸 수 없음.
import { AccessoryWidgetBackground, HStack, Image, Text, VStack, ZStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

type Props = { label: string };

const QuickAddWidget = (p: Props, env: WidgetEnvironment) => {
  'widget';
  const fam = env.widgetFamily;
  if (fam === 'accessoryInline') {
    return <Text modifiers={[widgetURL('imbiseo://add')]}>{`＋ ${p.label}`}</Text>;
  }
  if (fam === 'accessoryCircular') {
    return (
      <ZStack modifiers={[widgetURL('imbiseo://add')]}>
        <AccessoryWidgetBackground />
        <Image systemName="plus" size={24} />
      </ZStack>
    );
  }
  if (fam === 'accessoryRectangular') {
    return (
      <HStack spacing={8} modifiers={[widgetURL('imbiseo://add')]}>
        <Image systemName="plus.circle.fill" size={26} />
        <VStack alignment="leading" spacing={1}>
          <Text modifiers={[font({ size: 15, weight: 'bold' })]}>{p.label}</Text>
          <Text modifiers={[font({ size: 12 })]}>IM Keeper</Text>
        </VStack>
      </HStack>
    );
  }
  // 홈 화면 작은 위젯
  return (
    <VStack
      spacing={8}
      modifiers={[
        containerBackground({ type: 'linearGradient', colors: ['#17171A', '#3A3A40'], startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } }, 'widget'),
        widgetURL('imbiseo://add'),
      ]}
    >
      <Image systemName="plus.circle.fill" size={44} modifiers={[foregroundStyle('#F7C3AA')]} />
      <Text modifiers={[font({ size: 15, weight: 'bold' }), foregroundStyle('#FFFFFF')]}>{p.label}</Text>
    </VStack>
  );
};

export default createWidget('QuickAddWidget', QuickAddWidget, { label: '할 일 추가' });
