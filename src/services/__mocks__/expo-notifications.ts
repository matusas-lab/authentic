import type {
  NotificationAction,
  NotificationCategory,
  NotificationChannel,
  NotificationChannelInput,
  NotificationHandler,
  NotificationRequestInput,
  NotificationResponse,
  PermissionResponse,
} from "expo-notifications";

export const AndroidImportance = {
  UNKNOWN: 0,
  UNSPECIFIED: 1,
  NONE: 2,
  MIN: 3,
  LOW: 4,
  DEFAULT: 5,
  HIGH: 6,
  MAX: 7,
} as const;

export const AndroidNotificationPriority = {
  MIN: "min",
  LOW: "low",
  DEFAULT: "default",
  HIGH: "high",
  MAX: "max",
} as const;

export const PermissionStatus = {
  GRANTED: "granted",
  UNDETERMINED: "undetermined",
  DENIED: "denied",
} as const;

export const __mockNotificationState = {
  handler: null as NotificationHandler | null,
  channels: new Map<string, NotificationChannelInput>(),
  categories: new Map<string, NotificationAction[]>(),
  scheduled: [] as NotificationRequestInput[],
  dismissed: [] as string[],
  responseListeners: new Set<(response: NotificationResponse) => void>(),
};

export function __resetNotificationsMock(): void {
  __mockNotificationState.handler = null;
  __mockNotificationState.channels.clear();
  __mockNotificationState.categories.clear();
  __mockNotificationState.scheduled.length = 0;
  __mockNotificationState.dismissed.length = 0;
  __mockNotificationState.responseListeners.clear();
}

export function __emitNotificationResponse(response: NotificationResponse): void {
  for (const listener of __mockNotificationState.responseListeners) {
    listener(response);
  }
}

export function setNotificationHandler(
  handler: NotificationHandler | null,
): void {
  __mockNotificationState.handler = handler;
}

export async function setNotificationChannelAsync(
  channelId: string,
  channel: NotificationChannelInput,
): Promise<NotificationChannel | null> {
  __mockNotificationState.channels.set(channelId, channel);
  return null;
}

export async function getNotificationChannelAsync(
  channelId: string,
): Promise<NotificationChannel | null> {
  const stored = __mockNotificationState.channels.get(channelId);
  if (!stored) return null;
  return {
    id: channelId,
    name: stored.name,
    importance: stored.importance,
    bypassDnd: stored.bypassDnd ?? false,
    description: stored.description ?? null,
    lightColor: stored.lightColor ?? "#000000",
    lockscreenVisibility: stored.lockscreenVisibility ?? 0,
    showBadge: stored.showBadge ?? true,
    sound: stored.sound === "default" ? "default" : null,
    audioAttributes: {
      usage: 5,
      contentType: 4,
      flags: {
        enforceAudibility: false,
        requestHardwareAudioVideoSynchronization: false,
      },
    },
    vibrationPattern: stored.vibrationPattern ?? null,
    enableLights: stored.enableLights ?? false,
    enableVibrate: stored.enableVibrate ?? true,
  };
}

export async function scheduleNotificationAsync(
  request: NotificationRequestInput,
): Promise<string> {
  __mockNotificationState.scheduled.push(request);
  return request.identifier ?? `notif-${__mockNotificationState.scheduled.length}`;
}

export async function dismissNotificationAsync(
  notificationIdentifier: string,
): Promise<void> {
  __mockNotificationState.dismissed.push(notificationIdentifier);
}

export async function cancelScheduledNotificationAsync(
  identifier: string,
): Promise<void> {
  __mockNotificationState.dismissed.push(identifier);
}

export async function setNotificationCategoryAsync(
  identifier: string,
  actions: NotificationAction[],
): Promise<NotificationCategory> {
  __mockNotificationState.categories.set(identifier, actions);
  return { identifier, actions };
}

export function addNotificationResponseReceivedListener(
  listener: (response: NotificationResponse) => void,
): { remove: () => void } {
  __mockNotificationState.responseListeners.add(listener);
  return {
    remove: () => {
      __mockNotificationState.responseListeners.delete(listener);
    },
  };
}

export async function getPermissionsAsync(): Promise<PermissionResponse> {
  return {
    status: PermissionStatus.GRANTED,
    expires: "never",
    granted: true,
    canAskAgain: true,
  } as PermissionResponse;
}

export async function requestPermissionsAsync(): Promise<PermissionResponse> {
  return getPermissionsAsync();
}

