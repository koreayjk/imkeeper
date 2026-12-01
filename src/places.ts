// 장소 알림: 저장한 장소에 도착하거나 떠날 때 그 장소의 할 일을 알려줌.
// 위치는 폰 안에서만 쓰고 서버로 보내지 않음. (iOS는 장소 20곳까지 동시에 지켜봄)
import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import type { Place, Task } from './types';
import { isMine } from './types';
import { bucketOf } from './logic';

export const PLACES_OK = Platform.OS !== 'web';
export const GEOFENCE_TASK = 'imbiseo-geofence';
const STORE_KEY = 'imbiseo:v1';
const RECENT_KEY = 'imbiseo:geo-recent';

/** 이 장소·방향에 걸린, 아직 안 끝낸 내 일 */
export function tasksForPlace(tasks: Task[], placeId: string, when: 'arrive' | 'leave', me: string | null, now: number): Task[] {
  return tasks.filter((t) => {
    if (t.placeId !== placeId || (t.placeWhen ?? 'arrive') !== when || !isMine(t, me)) return false;
    const b = bucketOf(t, now);
    return !!b && b.bucket !== 'done' && b.bucket !== 'later';
  });
}

// 앱이 꺼져 있어도 iOS가 깨워서 이 코드를 실행함 (index.ts 에서 먼저 import)
if (PLACES_OK) {
  TaskManager.defineTask<{ eventType: Location.LocationGeofencingEventType; region: Location.LocationRegion }>(GEOFENCE_TASK, async ({ data, error }) => {
    if (error || !data?.region?.identifier) return;
    const when = data.eventType === Location.LocationGeofencingEventType.Enter ? 'arrive' : 'leave';
    const placeId = data.region.identifier;
    try {
      // 같은 장소·방향은 20분에 한 번만 (GPS 흔들림 방지)
      const recent = JSON.parse((await AsyncStorage.getItem(RECENT_KEY)) ?? '{}') as Record<string, number>;
      const key = `${placeId}:${when}`;
      if (recent[key] && Date.now() - recent[key] < 20 * 60_000) return;
      recent[key] = Date.now();
      await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(recent));

      const raw = await AsyncStorage.getItem(STORE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw) as { tasks?: Task[]; settings?: { places?: Place[] }; syncUser?: string | null };
      const place = s.settings?.places?.find((p) => p.id === placeId);
      const list = tasksForPlace(s.tasks ?? [], placeId, when, s.syncUser ?? null, Date.now());
      if (!place || !list.length) return;
      await Notifications.scheduleNotificationAsync({
        content: {
          title: `📍 ${place.name}${when === 'arrive' ? '에 도착' : '에서 출발'} · 할 일 ${list.length}개`,
          body: list.slice(0, 4).map((t) => '• ' + t.title).join('\n'),
          sound: 'default',
          data: list.length === 1 ? { taskId: list[0].id } : { taskIds: list.map((t) => t.id) },
          categoryIdentifier: list.length === 1 ? 'task' : undefined,
          interruptionLevel: 'timeSensitive',
        },
        trigger: null,
      });
    } catch {
      // 조용히 넘어감
    }
  });
}

const DISCLOSED_KEY = 'imbiseo:loc-disclosed';

/** 위치 권한을 처음 묻기 전에, 무엇을 왜 쓰는지 먼저 알려줌 (앱스토어·구글플레이 심사 요건) */
async function confirmDisclosure(): Promise<boolean> {
  try {
    if (await AsyncStorage.getItem(DISCLOSED_KEY)) return true;
  } catch {
    // 저장소를 못 읽어도 안내는 보여줌
  }
  const ok = await new Promise<boolean>((resolve) =>
    Alert.alert(
      '장소 알림을 위해 위치를 써요',
      '• 저장한 장소에 도착하거나 떠날 때 알려드리려고, 앱을 닫아 두어도 위치를 확인해요.\n' +
        '• 장소 알림을 걸어 둔 할 일이 있을 때만 확인해요.\n' +
        '• 위치와 저장한 장소는 이 기기 안에서만 쓰고, 서버로 보내지 않아요.\n' +
        '• 설정에서 언제든 끌 수 있어요.\n\n' +
        "다음 화면에서 위치 권한을 '항상 허용'으로 골라 주세요.",
      [
        { text: '나중에', style: 'cancel', onPress: () => resolve(false) },
        { text: '계속', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
  if (ok) await AsyncStorage.setItem(DISCLOSED_KEY, '1').catch(() => {});
  return ok;
}

export type PlacePermission = 'always' | 'foreground' | 'denied';

export async function placePermission(ask: boolean): Promise<PlacePermission> {
  if (!PLACES_OK) return 'denied';
  let fg = await Location.getForegroundPermissionsAsync();
  if (!fg.granted && ask && fg.canAskAgain) {
    if (!(await confirmDisclosure())) return 'denied';
    fg = await Location.requestForegroundPermissionsAsync();
  }
  if (!fg.granted) return 'denied';
  let bg = await Location.getBackgroundPermissionsAsync();
  if (!bg.granted && ask && bg.canAskAgain) bg = await Location.requestBackgroundPermissionsAsync();
  return bg.granted ? 'always' : 'foreground';
}

export async function hereNow(): Promise<{ lat: number; lng: number; label?: string } | null> {
  if ((await placePermission(true)) === 'denied') return null;
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  let label: string | undefined;
  try {
    const [a] = await Location.reverseGeocodeAsync({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
    label = [a?.name, a?.street].filter(Boolean)[0] ?? undefined;
  } catch {
    // 주소를 못 찾아도 괜찮음
  }
  return { lat: pos.coords.latitude, lng: pos.coords.longitude, label };
}

export async function findAddress(q: string): Promise<{ lat: number; lng: number } | null> {
  if (!PLACES_OK || !q.trim()) return null; // 주소 찾기는 위치 권한이 필요 없음
  const [r] = await Location.geocodeAsync(q.trim());
  return r ? { lat: r.latitude, lng: r.longitude } : null;
}

/** 할 일이 걸린 장소만 지켜봄. 없으면 끔. */
export async function syncGeofences(places: Place[] | undefined, tasks: Task[], me: string | null): Promise<void> {
  if (!PLACES_OK) return;
  try {
    const now = Date.now();
    const active = (places ?? []).filter((p) =>
      tasks.some((t) => t.placeId === p.id && isMine(t, me) && bucketOf(t, now)?.bucket !== 'done'),
    );
    const started = await Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);
    if (!active.length) {
      if (started) await Location.stopGeofencingAsync(GEOFENCE_TASK);
      return;
    }
    if ((await placePermission(false)) !== 'always') return;
    await Location.startGeofencingAsync(
      GEOFENCE_TASK,
      active.slice(0, 20).map((p) => ({
        identifier: p.id,
        latitude: p.lat,
        longitude: p.lng,
        radius: Math.max(100, p.radius),
        notifyOnEnter: true,
        notifyOnExit: true,
      })),
    );
  } catch {
    // 권한이 없거나 기기가 지원하지 않으면 조용히 넘어감
  }
}
