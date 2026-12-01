// iOS 홈 화면 위젯 갱신
import type { Group, Task } from './types';
import TodayWidget from './widgets/TodayWidget';
import './widgets/QuickAddWidget'; // 잠금화면 빠른 추가 위젯 등록
import { widgetTimeline } from './widgetData';

let last = '';
export function updateWidget(tasks: Task[], groups: Group[], now: number) {
  try {
    const entries = widgetTimeline(tasks, groups, now);
    const key = JSON.stringify(entries.map((e) => e.props)) + entries[1].date.getTime();
    if (key === last) return;
    last = key;
    TodayWidget.updateTimeline(entries);
  } catch {
    // 위젯이 없는 빌드(Expo Go 등)에서는 조용히 넘어감
  }
}
