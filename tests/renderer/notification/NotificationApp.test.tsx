// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotificationApp } from '../../../src/renderer/src/notification/NotificationApp'
import type { MeetingNotification } from '../../../src/shared/types'

describe('NotificationApp', () => {
  let listener: ((list: MeetingNotification[]) => void) | null = null
  const join = vi.fn()
  const dismiss = vi.fn()
  const ready = vi.fn(() => Promise.resolve())

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-04-22T15:00:00Z'))
    listener = null
    join.mockReset()
    dismiss.mockReset()
    ready.mockClear()
    ;(globalThis as unknown as { window: Window }).window = (globalThis as unknown as { window: Window }).window ?? (globalThis as unknown as Window)
    ;(window as unknown as { notifications: unknown }).notifications = {
      onUpdate: (cb: (list: MeetingNotification[]) => void) => {
        listener = cb
        return () => { listener = null }
      },
      ready,
      join,
      dismiss
    }
  })

  afterEach(() => {
    vi.useRealTimers()
    delete (window as unknown as { notifications?: unknown }).notifications
  })

  it('renders an empty placeholder when no notifications are present', () => {
    const { container } = render(<NotificationApp />)
    expect(container.firstChild).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Join/ })).not.toBeInTheDocument()
  })

  it('runs the countdown interval only while notifications are visible', () => {
    render(<NotificationApp />)
    expect(vi.getTimerCount()).toBe(0)

    act(() => {
      listener?.([{
        key: 'k-visible',
        summary: 'Visible',
        start: '2026-04-22T15:05:00Z',
        end: '2026-04-22T15:30:00Z',
        provider: 'meet',
        joinUrl: 'https://meet.google.com/abc-defg-hij'
      }])
    })
    expect(vi.getTimerCount()).toBe(1)

    act(() => {
      listener?.([])
    })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('renders a card when payload arrives', () => {
    render(<NotificationApp />)
    act(() => {
      listener?.([{
        key: 'k1',
        summary: 'Standup',
        start: '2026-04-22T15:05:00Z',
        end: '2026-04-22T15:30:00Z',
        provider: 'meet',
        joinUrl: 'https://meet.google.com/abc-defg-hij'
      }])
    })
    expect(screen.getByText('Standup')).toBeInTheDocument()
    expect(screen.getByText(/Starts in/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Join Google Meet/ })).toBeInTheDocument()
  })

  it('clicks Join and Dismiss invoke the IPC bridge', async () => {
    vi.useRealTimers()
    const user = userEvent.setup()
    render(<NotificationApp />)
    act(() => {
      listener?.([{
        key: 'k2',
        summary: 'Demo',
        start: new Date(Date.now() + 5 * 60_000).toISOString(),
        end: new Date(Date.now() + 30 * 60_000).toISOString(),
        provider: 'zoom',
        joinUrl: 'https://zoom.us/j/12345678'
      }])
    })
    await user.click(screen.getByRole('button', { name: /Join Zoom/ }))
    await user.click(screen.getByRole('button', { name: /Dismiss/ }))
    expect(join).toHaveBeenCalledWith('k2', 'https://zoom.us/j/12345678')
    expect(dismiss).toHaveBeenCalledWith('k2')
  })

  it('countdown formats various time deltas', () => {
    render(<NotificationApp />)
    // Future: > 1 minute
    act(() => {
      listener?.([{
        key: 'k3',
        summary: 'A',
        start: '2026-04-22T15:10:00Z',
        end: '2026-04-22T15:30:00Z',
        provider: 'meet',
        joinUrl: 'https://meet.google.com/abc-defg-hij'
      }])
    })
    expect(screen.getByText(/Starts in 10 min/)).toBeInTheDocument()

    // < 60s seconds-only path
    act(() => {
      listener?.([{
        key: 'k4',
        summary: 'B',
        start: '2026-04-22T15:00:30Z',
        end: '2026-04-22T15:30:00Z',
        provider: 'meet',
        joinUrl: 'https://meet.google.com/abc-defg-hij'
      }])
    })
    expect(screen.getByText(/Starts in 30s/)).toBeInTheDocument()

    // 1m20s ("Starts in 1m 20s") — under 2 min with seconds
    act(() => {
      listener?.([{
        key: 'k5',
        summary: 'C',
        start: '2026-04-22T15:01:20Z',
        end: '2026-04-22T15:30:00Z',
        provider: 'meet',
        joinUrl: 'https://meet.google.com/abc-defg-hij'
      }])
    })
    expect(screen.getByText(/Starts in 1m 20s/)).toBeInTheDocument()

    // Started "now" — diff = 0
    act(() => {
      listener?.([{
        key: 'k6',
        summary: 'D',
        start: '2026-04-22T15:00:00Z',
        end: '2026-04-22T15:30:00Z',
        provider: 'meet',
        joinUrl: 'https://meet.google.com/abc-defg-hij'
      }])
    })
    expect(screen.getByText(/Starting now/)).toBeInTheDocument()

    // Started 3 minutes ago
    act(() => {
      listener?.([{
        key: 'k7',
        summary: 'E',
        start: '2026-04-22T14:57:00Z',
        end: '2026-04-22T15:30:00Z',
        provider: 'meet',
        joinUrl: 'https://meet.google.com/abc-defg-hij'
      }])
    })
    expect(screen.getByText(/Started 3 min ago/)).toBeInTheDocument()
  })

  it('ticks every second to keep countdown fresh', () => {
    render(<NotificationApp />)
    act(() => {
      listener?.([{
        key: 'k8',
        summary: 'F',
        start: '2026-04-22T15:00:30Z',
        end: '2026-04-22T15:30:00Z',
        provider: 'meet',
        joinUrl: 'https://meet.google.com/abc-defg-hij'
      }])
    })
    expect(screen.getByText(/Starts in 30s/)).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(screen.getByText(/Starts in 20s/)).toBeInTheDocument()
  })
})
