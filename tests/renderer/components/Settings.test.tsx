// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Settings } from '../../../src/renderer/src/components/Settings'
import type { Preferences } from '../../../src/shared/types'
import { DEFAULT_PREFERENCES } from '../../../src/shared/types'

const VALID_URL = 'https://calendar.google.com/calendar/ical/abc/private-xyz/basic.ics'

describe('Settings', () => {
  let setMock = vi.fn().mockResolvedValue({ ...DEFAULT_PREFERENCES })

  beforeEach(() => {
    setMock = vi.fn().mockResolvedValue({ ...DEFAULT_PREFERENCES })
    ;(window as unknown as { preferences: { set: typeof setMock } }).preferences = {
      set: setMock
    } as unknown as { set: typeof setMock }
  })
  afterEach(() => {
    delete (window as unknown as { preferences?: unknown }).preferences
  })

  function setup(prefs: Partial<Preferences> = {}, icsUrl: string | null = VALID_URL) {
    const onClose = vi.fn()
    const onChangeSource = vi.fn()
    const utils = render(
      <Settings
        prefs={{ ...DEFAULT_PREFERENCES, ...prefs }}
        icsUrl={icsUrl ?? undefined}
        onClose={onClose}
        onChangeSource={onChangeSource}
      />
    )
    return { ...utils, onClose, onChangeSource }
  }

  it('renders the dialog with all sections', () => {
    setup()
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.getByLabelText('Theme')).toBeInTheDocument()
    expect(screen.getByLabelText('Time format')).toBeInTheDocument()
    expect(screen.getByLabelText('Week starts on')).toBeInTheDocument()
    expect(screen.getByLabelText('Default view')).toBeInTheDocument()
    expect(screen.getByLabelText('Auto-launch on login')).toBeInTheDocument()
    expect(screen.getByLabelText(/^Email$/)).toBeInTheDocument()
  })

  it('masks the iCal URL with the prefix and suffix only', () => {
    setup({}, VALID_URL)
    expect(screen.getByText(/calendar\.google\.com\/calendar\/ical\/.*\/basic\.ics/)).toBeInTheDocument()
  })

  it('renders unmasked URL when it does not match the Google pattern', () => {
    setup({}, 'https://example.com/x.ics')
    expect(screen.getByText('https://example.com/x.ics')).toBeInTheDocument()
  })

  it('renders fallback when no URL is configured', () => {
    setup({}, null)
    expect(screen.getByText('No calendar configured')).toBeInTheDocument()
  })

  it('saves the form on Save click', async () => {
    const user = userEvent.setup()
    const { onClose } = setup({ theme: 'dark' })
    await user.click(screen.getByRole('radio', { name: 'Light' }))
    await user.click(screen.getByRole('radio', { name: '24-hour' }))
    await user.click(screen.getByRole('radio', { name: 'Monday' }))
    await user.click(screen.getByRole('radio', { name: 'Day' }))
    await user.click(screen.getByLabelText('Auto-launch on login'))
    await user.type(screen.getByLabelText(/^Email$/), 'me@example.com')

    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(setMock).toHaveBeenCalled())
    expect(setMock.mock.calls[0]![0]).toEqual({
      theme: 'light',
      timeFormat: '24h',
      weekStartDay: 'monday',
      defaultView: 'day',
      autoLaunch: true,
      userEmail: 'me@example.com'
    })
    expect(onClose).toHaveBeenCalled()
  })

  it('coerces blank email to null on save', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(setMock).toHaveBeenCalled())
    expect(setMock.mock.calls[0]![0].userEmail).toBeNull()
  })

  it('shows save error message and stays open', async () => {
    setMock = vi.fn().mockRejectedValueOnce(new Error('disk full'))
    ;(window as unknown as { preferences: { set: typeof setMock } }).preferences = { set: setMock } as unknown as { set: typeof setMock }
    const user = userEvent.setup()
    const { onClose } = setup()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('disk full')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('shows generic error when rejection is not an Error', async () => {
    setMock = vi.fn().mockRejectedValueOnce('weird')
    ;(window as unknown as { preferences: { set: typeof setMock } }).preferences = { set: setMock } as unknown as { set: typeof setMock }
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Failed to save preferences/)).toBeInTheDocument()
  })

  it('Cancel button calls onClose', async () => {
    const user = userEvent.setup()
    const { onClose } = setup()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('Close X button calls onClose', async () => {
    const user = userEvent.setup()
    const { onClose } = setup()
    await user.click(screen.getByRole('button', { name: /Close settings/i }))
    expect(onClose).toHaveBeenCalled()
  })

  it('Esc closes the dialog', async () => {
    const user = userEvent.setup()
    const { onClose } = setup()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })

  it('Change calendar source button triggers onChangeSource', async () => {
    const user = userEvent.setup()
    const { onChangeSource } = setup()
    await user.click(screen.getByRole('button', { name: /Change calendar source/i }))
    expect(onChangeSource).toHaveBeenCalled()
  })

  it('clicking the scrim invokes onClose', async () => {
    const user = userEvent.setup()
    const { container, onClose } = setup()
    // Scrim is the second aria-hidden div (after the drag region).
    const scrim = container.querySelectorAll('[aria-hidden="true"]')[1]!
    await user.click(scrim)
    expect(onClose).toHaveBeenCalled()
  })
})
