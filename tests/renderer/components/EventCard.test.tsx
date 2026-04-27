// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EventCard } from '../../../src/renderer/src/components/EventCard'
import type { CalendarEvent } from '../../../src/shared/types'
import { setPrefsSnapshot } from '../../../src/renderer/src/utils/prefsSnapshot'
import { DEFAULT_PREFERENCES } from '../../../src/shared/types'

const baseEvent: CalendarEvent = {
  uid: 'e1',
  summary: 'Standup',
  start: '2026-04-21T15:00:00.000Z',
  end: '2026-04-21T16:00:00.000Z',
  allDay: false,
  color: 'blue'
}

describe('EventCard', () => {
  beforeEach(() => setPrefsSnapshot({ ...DEFAULT_PREFERENCES }))
  afterEach(() => setPrefsSnapshot({ ...DEFAULT_PREFERENCES }))

  it('renders title and time when tall enough to be stacked', () => {
    render(<EventCard event={baseEvent} top={0} height={60} left="0%" width="100%" />)
    expect(screen.getByRole('button', { name: /Standup/ })).toBeInTheDocument()
  })

  it('falls back to (No title) when summary is empty', () => {
    render(
      <EventCard event={{ ...baseEvent, summary: '' }} top={0} height={60} left="0%" width="100%" />
    )
    expect(screen.getByRole('button', { name: /No title/ })).toBeInTheDocument()
  })

  it('renders compact mode when height is below threshold', () => {
    render(<EventCard event={baseEvent} top={0} height={20} left="0%" width="100%" />)
    const btn = screen.getByRole('button')
    // Compact mode shows summary inline; the title+separator span exists
    expect(btn.textContent).toContain('Standup')
    expect(btn.textContent).toContain('·')
  })

  it('clicks fire the onClick callback and stop propagation', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    const onParent = vi.fn()
    render(
      <div onClick={onParent}>
        <EventCard event={baseEvent} top={0} height={60} left="0%" width="100%" onClick={onClick} />
      </div>
    )
    await user.click(screen.getByRole('button'))
    expect(onClick).toHaveBeenCalled()
    expect(onParent).not.toHaveBeenCalled()
  })

  it('applies declined styling when user has declined', () => {
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES, userEmail: 'me@x.com' })
    const declined: CalendarEvent = {
      ...baseEvent,
      attendees: [{ email: 'me@x.com', status: 'declined' }]
    }
    const { container } = render(
      <EventCard event={declined} top={0} height={60} left="0%" width="100%" />
    )
    expect(container.querySelector('[class*="rsvpDeclined"]')).toBeInTheDocument()
  })

  it('applies tentative styling when user has tentatively accepted', () => {
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES, userEmail: 'me@x.com' })
    const tentative: CalendarEvent = {
      ...baseEvent,
      attendees: [{ email: 'me@x.com', status: 'tentative' }]
    }
    const { container } = render(
      <EventCard event={tentative} top={0} height={60} left="0%" width="100%" />
    )
    expect(container.querySelector('[class*="rsvpTentative"]')).toBeInTheDocument()
  })

  it('applies pending styling when user has not responded', () => {
    setPrefsSnapshot({ ...DEFAULT_PREFERENCES, userEmail: 'me@x.com' })
    const pending: CalendarEvent = {
      ...baseEvent,
      attendees: [{ email: 'me@x.com', status: 'needs-action' }]
    }
    const { container } = render(
      <EventCard event={pending} top={0} height={60} left="0%" width="100%" />
    )
    expect(container.querySelector('[class*="rsvpPending"]')).toBeInTheDocument()
  })
})
