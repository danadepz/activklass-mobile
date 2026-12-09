/**
 * Contesting a grade or an attendance day opens the form as a pop-up sheet
 * (tester request), not appended under the list where it had to be scrolled
 * to. Cancel, ✕ and a tap on the dimmed backdrop all close it.
 */
import React from 'react'
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'
import StudentClassDetail from '../../../../app/student/class/[classId]'

const firestore = require('firebase/firestore')
const CLASS_PATH = 'classes/class-1'
const ENTRY_PATH = 'gradebooks/class-1/entries/test-student'

function serve() {
  firestore.collection.mockImplementation((_db: any, ...segments: string[]) => ({ name: segments.join('/') }))
  firestore.query.mockImplementation((ref: any) => ref)
  firestore.doc.mockImplementation((_db: any, ...segments: string[]) => ({ path: segments.join('/') }))
  firestore.onSnapshot.mockImplementation((ref: any, next: any) => {
    if (ref?.path === CLASS_PATH) {
      next({ exists: () => true, id: 'class-1', data: () => ({ teacher_id: 'teacher-1', student_ids: ['test-student'] }) })
    }
    if (ref?.path === ENTRY_PATH) {
      next({ exists: () => true, data: () => ({
        mode: 'deped_k12',
        assessments: [{ id: 'asm-1', title: 'Assignment 1', component_id: 'ww', raw_score: 40, total_points: 100, status: 'graded' }],
      }) })
    }
    if (ref?.name === 'classes/class-1/attendance') {
      next({ docs: [{ id: '2026-11-03', data: () => ({ records: { 'test-student': { status: 'absent' } } }) }] })
    }
    if (ref?.name === 'announcements') next({ docs: [] })
    return () => {}
  })
}

/** The pop-up (Modal) a sheet sits in, walking up from the sheet; null if none. */
const modalOf = (el: any) => { let n = el; while (n && n.type !== 'Modal') n = n.parent; return n ?? null }
/** The shown pop-up holding this sheet, or null when the sheet is not shown. */
const shownModal = (testID = 'grade-contest-sheet') => {
  const sheet = screen.queryByTestId(testID)
  const modal = sheet ? modalOf(sheet) : null
  return modal && modal.props.visible ? modal : null
}

beforeEach(serve)
afterEach(() => {
  ;(globalThis as any).__searchParams = {}
  firestore.collection.mockImplementation(() => ({}))
  firestore.doc.mockImplementation(() => ({}))
  firestore.query.mockImplementation(() => ({}))
  firestore.onSnapshot.mockImplementation(() => () => {})
})

describe('score contest pop-up', () => {
  const open = async () => {
    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'grades' }
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText('Assignment 1')).toBeTruthy()
    expect(shownModal()).toBeNull() // nothing open until Contest is tapped
    fireEvent.press(screen.getByText('Contest'))
    await waitFor(() => expect(shownModal()).not.toBeNull())
  }

  it('opens the form inside a shown pop-up', async () => {
    await open()
    const modal = shownModal()!
    expect(within(modal).getByText('Score Dispute Form')).toBeTruthy()
    expect(within(modal).getByText('Contesting: Assignment 1')).toBeTruthy()
    expect(within(modal).getByText('Submit Contest')).toBeTruthy()
  })

  it('Cancel closes it', async () => {
    await open()
    fireEvent.press(within(shownModal()!).getByText('Cancel'))
    await waitFor(() => expect(shownModal()).toBeNull())
    expect(screen.queryByTestId('grade-contest-sheet')).toBeNull()
  })

  it('the ✕ closes it', async () => {
    await open()
    fireEvent.press(within(shownModal()!).getByLabelText('Close'))
    await waitFor(() => expect(shownModal()).toBeNull())
  })

  it('a tap on the dimmed backdrop closes it', async () => {
    await open()
    fireEvent.press(screen.getByLabelText('Close the score dispute form'))
    await waitFor(() => expect(shownModal()).toBeNull())
  })

  it("Android's back button closes it", async () => {
    await open()
    shownModal()!.props.onRequestClose()
    await waitFor(() => expect(shownModal()).toBeNull())
  })
})

describe('attendance contest pop-up', () => {
  it('opens in a pop-up and Cancel closes it', async () => {
    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'attendance' }
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Contest'))
    await waitFor(() => expect(shownModal('attendance-contest-sheet')).not.toBeNull())
    const modal = shownModal('attendance-contest-sheet')!
    expect(within(modal).getByText('Attendance Contest')).toBeTruthy()
    expect(within(modal).getByText('File Contest')).toBeTruthy()

    fireEvent.press(within(modal).getByText('Cancel'))
    await waitFor(() => expect(shownModal('attendance-contest-sheet')).toBeNull())
  })
})
