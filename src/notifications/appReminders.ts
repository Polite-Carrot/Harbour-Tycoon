import AsyncStorage from '@react-native-async-storage/async-storage';
import { registerPlugin } from '@capacitor/core';
import { appPlatform } from '../native/platform';
import { createReminders, type NotificationsLike } from './reminders';

let notificationsPlugin: NotificationsLike | null = null;
let settingsPlugin: { open(): Promise<void> } | null = null;

/** The game's reminders, on @capacitor/local-notifications in the apps (nothing on the website). */
export const reminders = createReminders({
  platform: appPlatform,
  notifications: () => {
    if (!notificationsPlugin && appPlatform()) notificationsPlugin = registerPlugin<NotificationsLike>('LocalNotifications');
    return notificationsPlugin;
  },
  notificationSettings: () => {
    if (!settingsPlugin && appPlatform() === 'android') {
      settingsPlugin = registerPlugin<{ open(): Promise<void> }>('NotificationSettings');
    }
    return settingsPlugin;
  },
  storage: AsyncStorage,
  // Capacitor hands non-app URLs to iOS. window.open would be blocked here,
  // because it runs after an await rather than straight from the tap.
  openAppSettings: () => {
    window.location.href = 'app-settings:';
  },
});
