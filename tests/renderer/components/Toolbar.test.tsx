// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Toolbar } from '../../../src/renderer/src/components/Toolbar'

describe('Toolbar', () => {
  function setup(view: 'day' | 'week' | 'month' = 'week') {
    const onToday = vi.fn()
    const onPrev = vi.fn()
    const onNext = vi.fn()
    const onViewChange = vi.fn()
    render(
      <Toolbar
        title="April 2026"
        onToday={onToday}
        onPrev={onPrev}
        onNext={onNext}
        view={view}
        onViewChange={onViewChange}
      />
    )
    return { onToday, onPrev, onNext, onViewChange }
  }

  it('renders the title and Today button', () => {
    setup()
    expect(screen.getByRole('heading', { name: 'April 2026' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument()
  })

  it('renders three view tabs and marks the active one', () => {
    setup('week')
    const tabs = screen.getAllByRole('tab')
    expect(tabs).toHaveLength(3)
    const week = screen.getByRole('tab', { name: 'Week' })
    expect(week).toHaveAttribute('aria-selected', 'true')
  })

  it('fires onToday/onPrev/onNext on click', async () => {
    const user = userEvent.setup()
    const { onToday, onPrev, onNext } = setup()
    await user.click(screen.getByRole('button', { name: 'Today' }))
    await user.click(screen.getByRole('button', { name: 'Previous' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(onToday).toHaveBeenCalled()
    expect(onPrev).toHaveBeenCalled()
    expect(onNext).toHaveBeenCalled()
  })

  it('switches view via the view-switcher', async () => {
    const user = userEvent.setup()
    const { onViewChange } = setup('week')
    await user.click(screen.getByRole('tab', { name: 'Day' }))
    await user.click(screen.getByRole('tab', { name: 'Month' }))
    expect(onViewChange).toHaveBeenNthCalledWith(1, 'day')
    expect(onViewChange).toHaveBeenNthCalledWith(2, 'month')
  })
})
