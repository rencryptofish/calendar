import type { CalendarApi } from './index'

declare global {
  interface Window {
    calendar: CalendarApi
  }
}

export {}
