import React from 'react'
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'

const mockPredictRisk = jest.fn()
jest.mock('../../../../src/lib/risk', () => ({
  predictRisk: (...args: unknown[]) => mockPredictRisk(...args),
  riskReasons: () => [],
  READABLE_FEATURE: { quiz_trend: 'how your quiz scores have changed' },
}))

import ClassStandingForecast from '../../../../src/components/ClassStandingForecast'

describe('student risk forecast screen', () => {
  it('shows insufficient data without an on-track verdict or percentage', async () => {
    mockPredictRisk.mockResolvedValue({
      status: 'insufficient_data', flag: null, atRisk: false, probability: null,
      supplied: ['prior_average_grade'], missing: ['quiz_trend'], coverage: 0.26,
      signals: [], globalFactors: [], training: null,
    })
    await renderScreen(<ClassStandingForecast studentId="student-1" grade={80} />)

    expect(await screen.findByText(/Not enough recorded academic information/)).toBeTruthy()
    // The indicators still needed sit behind the row's expand, not on its face.
    expect(screen.queryByText('how your quiz scores have changed')).toBeNull()
    fireEvent.press(screen.getByText(/Not enough recorded academic information/))
    expect(await screen.findByText('Still needed')).toBeTruthy()
    expect(screen.getByText('how your quiz scores have changed')).toBeTruthy()
    expect(screen.queryByText('On track')).toBeNull()
    expect(screen.queryByText('Needs attention')).toBeNull()
    expect(screen.queryByText(/\d+%/)).toBeNull()
  })

  it('hides the forecast when a legacy request receives HTTP 422', async () => {
    let rejectRequest: (reason?: unknown) => void = () => {}
    mockPredictRisk.mockReturnValue(new Promise((_, reject) => {
      rejectRequest = reject
    }))
    await renderScreen(<ClassStandingForecast studentId="student-1" grade={80} />)
    expect(await screen.findByText('Computing projection…')).toBeTruthy()

    await act(async () => {
      rejectRequest({ status: 422, code: 'insufficient_data' })
    })
    await waitFor(() => expect(screen.queryByText('Projected Standing')).toBeNull())
    expect(screen.queryByText('On track')).toBeNull()
  })
})
