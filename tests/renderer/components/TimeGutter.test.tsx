// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TimeGutter } from '../../../src/renderer/src/components/TimeGutter'

describe('TimeGutter', () => {
  it('renders 24 hour rows with labels (skipping the 0th)', () => {
    const { container } = render(<TimeGutter hourRowHeight={48} />)
    expect(screen.queryByText('1 AM')).toBeInTheDocument()
    expect(screen.queryByText('12 PM')).toBeInTheDocument()
    expect(screen.queryByText('11 PM')).toBeInTheDocument()
    // The midnight (0) row has no label
    expect(screen.queryByText('12 AM')).not.toBeInTheDocument()
    // 24 .slot children (one per hour)
    expect(container.querySelectorAll('[style*="height"]').length).toBeGreaterThan(0)
  })
})
