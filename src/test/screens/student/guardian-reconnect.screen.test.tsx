/**
 * The student's Removed Guardians list and Allow to Reconnect (2026-12-09).
 * The library half is src/lib/guardianReconnect.test.ts; this proves the panel
 * shows who was removed and that the button asks first, then lifts the block.
 */
import React from 'react'
import { Alert } from 'react-native'
import { fireEvent, screen, waitFor } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'
import ParentalAccessPanel from '../../../components/ParentalAccessPanel'
import * as guardianCodes from '../../../lib/guardianCodes'

const REMOVED = [
  { uid: 'par-1', name: 'Rosa Dela Cruz', email: 'rosa@example.test', relationship_type: 'Mother', revoked_at: null },
]

// The age gate is stubbed: jest.setup's firestore mock has no Timestamp class for ageFromBirthdate.
function mockPanel({ removed = REMOVED, adult = true } = {}) {
  jest.spyOn(guardianCodes, 'canManageOwnLinks').mockReturnValue(adult)
  jest.spyOn(guardianCodes, 'ensureMyGuardianCode').mockResolvedValue('ABC234')
  jest.spyOn(guardianCodes, 'listMyGuardians').mockResolvedValue([])
  jest.spyOn(guardianCodes, 'getDefaultScopes').mockResolvedValue(guardianCodes.ALL_SCOPES_ON)
  jest.spyOn(guardianCodes, 'listRemovedGuardians').mockResolvedValue(removed)
  return jest.spyOn(guardianCodes, 'allowGuardianReconnect').mockResolvedValue(undefined)
}

beforeEach(() => {
  jest.restoreAllMocks()
})

describe('Removed Guardians on the student panel', () => {
  it('lists a guardian the adult student removed, with Allow to Reconnect', async () => {
    globalThis.signedInAs({ id: 'stu-1', role: 'student', first_name: 'Juan', last_name: 'D' })
    mockPanel()
    await renderScreen(<ParentalAccessPanel />)
    await waitFor(() => expect(screen.getByText('Removed Guardians (1)')).toBeTruthy())
    expect(screen.getByText('Rosa Dela Cruz')).toBeTruthy()
    expect(screen.getByLabelText('Allow Rosa Dela Cruz to reconnect')).toBeTruthy()
  })

  it('asks first, then lifts the block on the current code', async () => {
    globalThis.signedInAs({ id: 'stu-1', role: 'student', first_name: 'Juan', last_name: 'D' })
    const allow = mockPanel()
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    await renderScreen(<ParentalAccessPanel />)
    fireEvent.press(await screen.findByLabelText('Allow Rosa Dela Cruz to reconnect'))

    expect(allow).not.toHaveBeenCalled()
    const [title, body, buttons] = alert.mock.calls[0] as [string, string, { text: string; onPress?: () => Promise<void> }[]]
    expect(title).toBe('Allow to reconnect?')
    expect(body).toMatch(/You will still choose whether to approve them/)
    await buttons.find((b) => b.text === 'Allow')!.onPress!()
    expect(allow).toHaveBeenCalledWith('ABC234', 'par-1')
  })

  it('shows a minor who was removed, with no button', async () => {
    globalThis.signedInAs({ id: 'stu-1', role: 'student', first_name: 'Juan', last_name: 'D' })
    mockPanel({ adult: false })
    await renderScreen(<ParentalAccessPanel />)
    await waitFor(() => expect(screen.getByText('Removed Guardians (1)')).toBeTruthy())
    expect(screen.queryByText('Allow to Reconnect')).toBeNull()
  })

  it('has no section when nobody was removed', async () => {
    globalThis.signedInAs({ id: 'stu-1', role: 'student', first_name: 'Juan', last_name: 'D' })
    mockPanel({ removed: [] })
    await renderScreen(<ParentalAccessPanel />)
    await waitFor(() => expect(screen.getByText('Connected Guardians (0)')).toBeTruthy())
    expect(screen.queryByText(/Removed Guardians/)).toBeNull()
  })
})
