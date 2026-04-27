import type { CalendarApi, NotificationsApi, PreferencesApi } from './index'

declare global {
  interface Window {
    calendar: CalendarApi
    notifications: NotificationsApi
    preferences: PreferencesApi
  }
}

export {}
