/**
 * A filed contest shows its outcome on the item (2026-12-09, tester report).
 * The class screen never read grade_contests or attendance_contests, so a
 * contest the teacher rejected showed nothing, the Contest button stayed, and
 * filing again wrote the same document id -- an update the rules refuse --
 * which reached the student as "Missing or insufficient permissions".
 */
import React from 'react'
import { screen, waitFor } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'
import StudentClassDetail from '../../../../app/student/class/[classId]'

const firestore = require('firebase/firestore')
const CLASS_PATH = 'classes/class-1'
const ENTRY_PATH = 'gradebooks/class-1/entries/test-student'

type Served = { gradeContests?: any[]; attendanceContests?: any[] }

function serve({ gradeContests = [], attendanceContests = [] }: Served = {}) {
  firestore.collection.mockImplementation((_db: any, ...segments: string[]) => ({ name: segments.join('/') }))
  firestore.query.mockImplementation((ref: any) => ref)
  firestore.doc.mockImplementation((_db: any, ...segments: string[]) => ({ path: segments.join('/') }))
  const docs = (rows: any[]) => ({ docs: rows.map((r) => ({ id: r.id, data: () => r })) })
  firestore.onSnapshot.mockImplementation((ref: any, next: any) => {
    if (ref?.path === CLASS_PATH) {
      next({ exists: () => true, id: 'class-1', data: () => ({ teacher_id: 'teacher-1', student_ids: ['test-student'] }) })
    }
    if (ref?.path === ENTRY_PATH) {
      next({ exists: () => true, data: () => ({
        mode: 'deped_k12',
        assessments: [
          { id: 'asm-1', title: 'Assignment 1', component_id: 'ww', raw_score: 40, total_points: 100, status: 'graded' },
          { id: 'asm-2', title: 'Assignment 2', component_id: 'ww', raw_score: 70, total_points: 100, status: 'graded' },
        ],
      }) })
    }
    if (ref?.name === 'classes/class-1/attendance') {
      next({ docs: [
        { id: '2026-11-03', data: () => ({ records: { 'test-student': { status: 'absent' } } }) },
        { id: '2026-11-04', data: () => ({ records: { 'test-student': { status: 'absent' } } }) },
      ] })
    }
    if (ref?.name === 'grade_contests') next(docs(gradeContests))
    if (ref?.name === 'attendance_contests') next(docs(attendanceContests))
    if (ref?.name === 'announcements') next({ docs: [] })
    return () => {}
  })
}

afterEach(() => {
  ;(globalThis as any).__searchParams = {}
  firestore.collection.mockImplementation(() => ({}))
  firestore.doc.mockImplementation(() => ({}))
  firestore.query.mockImplementation(() => ({}))
  firestore.onSnapshot.mockImplementation(() => () => {})
})

describe('a filed grade contest', () => {
  it('shows the rejection and the teacher note in place of the Contest button', async () => {
    serve({ gradeContests: [{
      id: 'class-1_asm-1_test-student', class_id: 'class-1', student_id: 'test-student',
      assessment_id: 'asm-1', status: 'rejected', resolution_note: 'The rubric was applied correctly.',
    }] })
    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'grades' }
    await renderScreen(<StudentClassDetail />)

    await waitFor(() => expect(screen.getByText('Contest rejected')).toBeTruthy())
    expect(screen.getByText("Teacher's note: The rubric was applied correctly.")).toBeTruthy()
    // Only Assignment 2, which has no contest, still offers the button.
    expect(screen.getAllByText('Contest')).toHaveLength(1)
  })

  it('shows pending and approved too', async () => {
    serve({ gradeContests: [
      { id: 'a', class_id: 'class-1', assessment_id: 'asm-1', status: 'pending' },
      { id: 'b', class_id: 'class-1', assessment_id: 'asm-2', status: 'approved' },
    ] })
    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'grades' }
    await renderScreen(<StudentClassDetail />)

    await waitFor(() => expect(screen.getByText('Contest pending')).toBeTruthy())
    expect(screen.getByText('Contest approved')).toBeTruthy()
    expect(screen.queryByText('Contest')).toBeNull()
  })

  it("ignores another class's contest on the same assessment id", async () => {
    serve({ gradeContests: [{ id: 'x', class_id: 'class-2', assessment_id: 'asm-1', status: 'rejected' }] })
    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'grades' }
    await renderScreen(<StudentClassDetail />)

    await waitFor(() => expect(screen.getAllByText('Contest')).toHaveLength(2))
    expect(screen.queryByText('Contest rejected')).toBeNull()
  })
})

describe('a filed attendance contest', () => {
  it('shows its status on that day only', async () => {
    serve({ attendanceContests: [{
      id: 'class-1_2026-11-03_test-student', class_id: 'class-1', date: '2026-11-03',
      status: 'rejected', resolution_note: 'No excuse letter.',
    }] })
    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'attendance' }
    await renderScreen(<StudentClassDetail />)

    await waitFor(() => expect(screen.getByText('Contest rejected')).toBeTruthy())
    expect(screen.getByText("Teacher's note: No excuse letter.")).toBeTruthy()
    expect(screen.getAllByText('Contest')).toHaveLength(1)
  })
})
