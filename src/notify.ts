import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { Group, Task } from './types';
import { planNotifications } from './scheduler';
import { bucketOf } from './logic';

export const ENABLED = Platform.OS !== 'web';
export const ACTION_DONE = 'DONE';
export const ACTION_SNOOZE = 'SNOOZE';
const CATEGORY = 'task';
const CHANNEL = 'reminders';

if (ENABLED) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

export async function setupNotifications(): Promise<boolean> {
  if (!ENABLED) return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: '할 일 알림',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      sound: 'default',
    });
  }
  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    { identifier: ACTION_DONE, buttonTitle: '✅ 완료', options: { opensAppToForeground: true } },
    { identifier: ACTION_SNOOZE, buttonTitle: '⏰ 1시간 뒤', options: { opensAppToForeground: true } },
  ]);
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  const req = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: true, allowSound: true },
  });
  return req.granted;
}

let latest: { tasks: Task[]; groups: Group[] } | null = null;
let running = false;

/** 알림 전체를 다시 예약 (변경이 몰려도 마지막 상태로 한 번만 실행) */
export function scheduleAll(tasks: Task[], groups: Group[]) {
  if (!ENABLED) return;
  latest = { tasks, groups };
  if (running) return;
  running = true;
  (async () => {
    while (latest) {
      const { tasks: t, groups: g } = latest;
      latest = null;
      try {
        await apply(t, g);
      } catch (e) {
        console.warn('scheduleAll failed', e);
      }
    }
    running = false;
  })();
}

async function apply(tasks: Task[], groups: Group[]) {
  const now = Date.now();
  // iOS는 예약 알림이 최대 64개 → 60개까지만 사용
  const plan = planNotifications(tasks, groups, now, { max: 60 });
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const p of plan) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: p.title,
        body: p.body,
        sound: 'default',
        data: { taskId: p.taskId, occKey: p.occKey, taskIds: p.taskIds },
        categoryIdentifier: p.taskId ? CATEGORY : undefined,
        interruptionLevel: p.strong ? 'timeSensitive' : 'active',
        priority: p.strong ? Notifications.AndroidNotificationPriority.MAX : Notifications.AndroidNotificationPriority.HIGH,
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.at, channelId: CHANNEL },
    });
  }
  const overdue = tasks.filter((t) => bucketOf(t, now)?.bucket === 'overdue').length;
  await Notifications.setBadgeCountAsync(overdue);
}
