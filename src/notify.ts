import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { supabase, tz } from './supabase';
import { DEFAULT_SETTINGS, Group, Settings, Task } from './types';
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

/** 로그인 + 푸시 토큰 등록이 되면 서버가 아침 브리핑과 '예약이 끝난 뒤의 재알림'을 맡음 */
let deviceToken: string | null = null;

export async function registerDevice(): Promise<string | null> {
  if (!ENABLED) return null;
  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return null; // eas init 전에는 서버 푸시 없이 동작
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return null;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return null;
    await supabase.from('biseo_devices').upsert({ token, user_id: u.user.id, platform: Platform.OS, tz: tz(), updated_at: new Date().toISOString() });
    deviceToken = token;
    return token;
  } catch (e) {
    console.warn('registerDevice failed', e);
    return null;
  }
}

export async function unregisterDevice() {
  if (deviceToken) await supabase.from('biseo_devices').delete().eq('token', deviceToken);
  deviceToken = null;
}

type PlanSlots = { taskId: string; at: number; minutes: number }[];
let latest: { tasks: Task[]; groups: Group[]; settings: Settings; plan: PlanSlots } | null = null;
let running = false;

/** 알림 전체를 다시 예약 (변경이 몰려도 마지막 상태로 한 번만 실행) */
export function scheduleAll(tasks: Task[], groups: Group[], settings: Settings = DEFAULT_SETTINGS, plan: PlanSlots = []) {
  if (!ENABLED) return;
  latest = { tasks, groups, settings, plan };
  if (running) return;
  running = true;
  (async () => {
    while (latest) {
      const { tasks: t, groups: g, settings: st, plan: pl } = latest;
      latest = null;
      try {
        await apply(t, g, st, pl);
      } catch (e) {
        console.warn('scheduleAll failed', e);
      }
    }
    running = false;
  })();
}

async function apply(tasks: Task[], groups: Group[], settings: Settings, slots: PlanSlots) {
  const now = Date.now();
  // iOS는 예약 알림이 최대 64개 → 60개까지만 사용
  const HORIZON_DAYS = 3;
  const plan = planNotifications(tasks, groups, now, {
    max: 60,
    horizonDays: HORIZON_DAYS,
    briefing: !deviceToken,
    briefingTime: settings.briefingTime,
    evening: settings.eveningCheck ? settings.eveningTime : null,
    quiet: { start: settings.quietStart, end: settings.quietEnd },
    plan: slots,
  });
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
  if (deviceToken) {
    // 폰이 직접 울릴 수 있는 마지막 시각 → 그 뒤부터는 서버가 이어서 알림
    const until = plan.length >= 60 ? plan[plan.length - 1].at : now + HORIZON_DAYS * 24 * 3600_000;
    await supabase.from('biseo_devices').update({ scheduled_until: until, tz: tz(), updated_at: new Date().toISOString() }).eq('token', deviceToken);
  }
  const overdue = tasks.filter((t) => bucketOf(t, now)?.bucket === 'overdue').length;
  await Notifications.setBadgeCountAsync(overdue);
}
