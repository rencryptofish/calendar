// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Setup } from '../../../src/renderer/src/components/Setup'

const VALID_URL =
  'https://calendar.google.com/calendar/ical/x/private-y/basic.ics'

describe('Setup', () => {
  it('renders heading and form fields', () => {
    render(<Setup onSubmit={() => {}} />)
    expect(
      screen.getByRole('heading', { name: /Connect your Google Calendar/i })
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/Secret iCal URL/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Calendar name/i)).toBeInTheDocument()
  })

  it('shows validation error after blurring an empty input', async () => {
    const user = userEvent.setup()
    render(<Setup onSubmit={() => {}} />)
    const input = screen.getByLabelText(/Secret iCal URL/i)
    await user.click(input)
    await user.tab() // blur
    expect(
      await screen.findByText(/Please paste your secret iCal URL\./i)
    ).toBeInTheDocument()
  })

  it('shows error for prefix mismatch', async () => {
    const user = userEvent.setup()
    render(<Setup onSubmit={() => {}} />)
    const input = screen.getByLabelText(/Secret iCal URL/i)
    await user.type(input, 'https://example.com/feed.ics')
    expect(
      await screen.findByText(/must start with https:\/\/calendar\.google\.com/i)
    ).toBeInTheDocument()
  })

  it('shows error for suffix mismatch', async () => {
    const user = userEvent.setup()
    render(<Setup onSubmit={() => {}} />)
    const input = screen.getByLabelText(/Secret iCal URL/i)
    await user.type(input, 'https://calendar.google.com/calendar/ical/x/private-y/wrong')
    expect(
      await screen.findByText(/must end with \/basic\.ics/i)
    ).toBeInTheDocument()
  })

  it('submits a valid form with selected color and name', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(<Setup onSubmit={onSubmit} />)
    await user.type(screen.getByLabelText(/Secret iCal URL/i), VALID_URL)
    await user.type(screen.getByLabelText(/Calendar name/i), 'Work')
    await user.click(screen.getByRole('radio', { name: 'green' }))
    await user.click(screen.getByRole('button', { name: /Connect/i }))
    expect(onSubmit).toHaveBeenCalledWith({
      icsUrl: VALID_URL,
      calendarName: 'Work',
      color: 'green'
    })
  })

  it('toggles the help section', async () => {
    const user = userEvent.setup()
    render(<Setup onSubmit={() => {}} />)
    const toggle = screen.getByRole('button', { name: /How do I find this URL/i })
    expect(screen.queryByText(/Open Google Calendar/)).not.toBeInTheDocument()
    await user.click(toggle)
    expect(await screen.findByText(/Open Google Calendar/)).toBeInTheDocument()
    await user.click(toggle)
    expect(screen.queryByText(/Open Google Calendar/)).not.toBeInTheDocument()
  })

  it('renders the Back button when onCancel is supplied and triggers it', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    render(<Setup onSubmit={() => {}} onCancel={onCancel} />)
    await user.click(screen.getByRole('button', { name: /Back/i }))
    expect(onCancel).toHaveBeenCalled()
  })

  it('shows submission error when onSubmit rejects', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockRejectedValueOnce(new Error('Boom'))
    render(<Setup onSubmit={onSubmit} />)
    await user.type(screen.getByLabelText(/Secret iCal URL/i), VALID_URL)
    await user.click(screen.getByRole('button', { name: /Connect/i }))
    expect(await screen.findByText('Boom')).toBeInTheDocument()
  })

  it('shows generic submission error when rejection is not an Error', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn().mockRejectedValueOnce('weird thing')
    render(<Setup onSubmit={onSubmit} />)
    await user.type(screen.getByLabelText(/Secret iCal URL/i), VALID_URL)
    await user.click(screen.getByRole('button', { name: /Connect/i }))
    expect(
      await screen.findByText(/Failed to connect/i)
    ).toBeInTheDocument()
  })

  it('hydrates initial config when supplied', () => {
    render(
      <Setup
        onSubmit={() => {}}
        initialConfig={{ icsUrl: VALID_URL, calendarName: 'Existing', color: 'red' }}
      />
    )
    expect(screen.getByLabelText(/Secret iCal URL/i)).toHaveValue(VALID_URL)
    expect(screen.getByLabelText(/Calendar name/i)).toHaveValue('Existing')
    const red = screen.getByRole('radio', { name: 'red' })
    expect(red).toHaveAttribute('aria-checked', 'true')
  })

  it('marks the input invalid only after blur or submit', async () => {
    const user = userEvent.setup()
    render(<Setup onSubmit={() => {}} />)
    const input = screen.getByLabelText(/Secret iCal URL/i)
    expect(screen.queryByText(/must start with/)).not.toBeInTheDocument()
    await user.type(input, 'no')
    expect(await screen.findByText(/must start with/)).toBeInTheDocument()
  })
})
