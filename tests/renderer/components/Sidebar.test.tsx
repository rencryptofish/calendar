// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DateTime, Settings } from 'luxon'
import { Sidebar } from '../../../src/renderer/src/components/Sidebar'

describe('Sidebar', () => {
  const originalZone = Settings.defaultZone
  beforeEach(() => {
    Settings.defaultZone = 'America/New_York'
  })
  afterEach(() => {
    Settings.defaultZone = originalZone
  })

  function setup(overrides: Partial<Parameters<typeof Sidebar>[0]> = {}) {
    const onSelectDate = vi.fn()
    const onToggleVisibility = vi.fn()
    const onRefresh = vi.fn()
    const onOpenSettings = vi.fn()
    const props = {
      selectedDate: DateTime.fromISO('2026-04-22T12:00:00'),
      onSelectDate,
      calendarName: 'Work',
      calendarColor: 'blue' as const,
      calendarVisible: true,
      onToggleVisibility,
      onRefresh,
      refreshing: false,
      onOpenSettings,
      ...overrides
    }
    return { ...render(<Sidebar {...props} />), onSelectDate, onToggleVisibility, onRefresh, onOpenSettings }
  }

  it('renders the calendar name and "Not synced yet" by default', () => {
    setup()
    expect(screen.getByText('Work')).toBeInTheDocument()
    expect(screen.getByText('Not synced yet')).toBeInTheDocument()
  })

  it('falls back to "Calendar" when no calendarName is given', () => {
    setup({ calendarName: undefined })
    // Both the workspace label and the my-calendars row read "Calendar".
    expect(screen.getAllByText('Calendar').length).toBeGreaterThanOrEqual(2)
  })

  it('toggles visibility on eye click', async () => {
    const user = userEvent.setup()
    const { onToggleVisibility } = setup()
    await user.click(screen.getByRole('button', { name: /Hide calendar/i }))
    expect(onToggleVisibility).toHaveBeenCalled()
  })

  it('shows EyeOff when calendar is hidden', () => {
    setup({ calendarVisible: false })
    expect(screen.getByRole('button', { name: /Show calendar/i })).toBeInTheDocument()
  })

  it('clicking refresh fires onRefresh', async () => {
    const user = userEvent.setup()
    const { onRefresh } = setup()
    await user.click(screen.getByRole('button', { name: /Refresh calendar/i }))
    expect(onRefresh).toHaveBeenCalled()
  })

  it('disables refresh button while refreshing', () => {
    setup({ refreshing: true })
    expect(screen.getByRole('button', { name: /Refresh calendar/i })).toBeDisabled()
  })

  it('does not render settings button when onOpenSettings is missing', () => {
    setup({ onOpenSettings: undefined })
    expect(screen.queryByRole('button', { name: /Open settings/i })).not.toBeInTheDocument()
  })

  it('opens settings when clicking the gear', async () => {
    const user = userEvent.setup()
    const { onOpenSettings } = setup()
    await user.click(screen.getByRole('button', { name: /Open settings/i }))
    expect(onOpenSettings).toHaveBeenCalled()
  })

  it('renders "Synced just now" when lastSyncAt is recent', () => {
    setup({ lastSyncAt: new Date(Date.now() - 5_000) })
    expect(screen.getByText('Synced just now')).toBeInTheDocument()
  })

  it('renders minutes-ago label between 1m and 60m', () => {
    setup({ lastSyncAt: new Date(Date.now() - 5 * 60_000) })
    expect(screen.getByText(/Synced 5m ago/)).toBeInTheDocument()
  })

  it('renders absolute time label after 60 minutes', () => {
    setup({ lastSyncAt: new Date(Date.now() - 90 * 60_000) })
    expect(screen.getByText(/Synced at /)).toBeInTheDocument()
  })
})
