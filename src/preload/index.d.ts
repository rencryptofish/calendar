import type { CalendarApi, NotificationsApi } from './index'

declare global {
  interface Window {
    calendar: CalendarApi
    notifications: NotificationsApi
  }
}

export {}
