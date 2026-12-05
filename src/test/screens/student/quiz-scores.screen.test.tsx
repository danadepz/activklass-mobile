/**
 * Viewing previous scores (tester report): the mobile Quizzes tab showed no
 * score at all and linked only the latest attempt, so earlier results could
 * not be opened; and a result whose quiz could not be read spun forever.
 */
import React from 'react'
import { fireEvent, screen } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'
import StudentClassDetail from '../../../../app/student/class/[classId]'
import QuizFeedback from '../../../../app/student/quiz-feedback'

const firestore = require('firebase/firestore')
const router = require('expo-router').useRouter()
const CLASS_PATH = 'classes/class-1'
const classSnap = { exists: () => true, id: 'class-1', data: () => ({ teacher_id: 'teacher-1', student_ids: ['test-student'] }) }

function serve(byCollection: Record<string, any[]>) {
  firestore.collection.mockImplementation((_db: any, name: string) => ({ name }))
  firestore.query.mockImplementation((ref: any) => ref)
  firestore.doc.mockImplementation((_db: any, ...segments: string[]) => ({ path: segments.join('/') }))
  firestore.onSnapshot.mockImplementation((ref: any, next: any) => {
    if (ref?.path === CLASS_PATH) next(classSnap)
    const rows = byCollection[ref?.name]
    if (rows) next({ docs: rows.map(({ id, ...data }) => ({ id, data: () => data })) })
    return () => {}
  })
}

const quiz = {
  id: 'q1', title: 'Cells quiz', status: 'published', attempts_allowed: 3,
  questions: [{ id: 'a', points: 5 }, { id: 'b', points: 5 }],
}
const attempt = (id: string, n: number, score: number) => ({
  id, quiz_id: 'q1', student_id: 'test-student', status: 'graded', attempt_number: n,
  total_score: score, total_possible: 10, submitted_at: new Date(`2026-11-0${n}T09:00:00`),
})

afterEach(() => {
  ;(globalThis as any).__searchParams = {}
  firestore.collection.mockImplementation(() => ({}))
  firestore.doc.mockImplementation(() => ({}))
  firestore.query.mockImplementation(() => ({}))
  firestore.onSnapshot.mockImplementation(() => () => {})
  firestore.getDoc.mockImplementation(async () => ({ exists: () => false, data: () => undefined }))
  router.push.mockClear()
})

describe('Quizzes tab: previous scores', () => {
  beforeEach(() => {
    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'quizzes' }
  })

  it('shows the best score once results are released', async () => {
    serve({ quizzes: [quiz], quiz_attempts: [attempt('t1', 1, 6), attempt('t2', 2, 9)], announcements: [] })
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText('Cells quiz')).toBeTruthy()
    // The higher of the two attempts, not the latest or the first.
    expect(screen.getByText(/^Best score: 9\/10$/)).toBeTruthy()
  })

  it('lists every finished attempt and opens the one tapped, not only the latest', async () => {
    serve({ quizzes: [quiz], quiz_attempts: [attempt('t1', 1, 6), attempt('t2', 2, 9)], announcements: [] })
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText('Attempt 1')).toBeTruthy()
    expect(screen.getByText('Attempt 2')).toBeTruthy()
    expect(screen.getByText('6/10')).toBeTruthy()

    fireEvent.press(screen.getByText('Attempt 1'))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/quiz-feedback', params: { attemptId: 't1' } })
  })

  it('says the score is held back, without showing it, when the teacher has not released results', async () => {
    serve({
      quizzes: [{ ...quiz, feedback_release: 'never' }],
      quiz_attempts: [attempt('t1', 1, 6), attempt('t2', 2, 9)],
      announcements: [],
    })
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText(/Score not released yet\./)).toBeTruthy()
    expect(screen.queryByText('9/10')).toBeNull()
    expect(screen.queryByText('6/10')).toBeNull()
    expect(screen.getAllByText('Submitted').length).toBe(2)
  })

  it('shows no score line for a quiz not taken yet', async () => {
    serve({ quizzes: [quiz], quiz_attempts: [], announcements: [] })
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText('Cells quiz')).toBeTruthy()
    expect(screen.queryByText(/^Best score:/)).toBeNull()
    expect(screen.queryByText(/Score not released/)).toBeNull()
  })
})

describe('result screen when the quiz cannot be read', () => {
  it('explains and offers a way back instead of spinning forever', async () => {
    ;(globalThis as any).__searchParams = { attemptId: 'att-1' }
    firestore.doc.mockImplementation((_db: any, col: string, id: string) => ({ path: `${col}/${id}` }))
    firestore.getDoc.mockImplementation(async (ref: any) => {
      const data = ref?.path === 'quiz_attempts/att-1'
        ? { quiz_id: 'gone', student_id: 'test-student', class_id: 'class-1', status: 'graded', attempt_number: 1 }
        : undefined
      return { exists: () => Boolean(data), data: () => data }
    })
    await renderScreen(<QuizFeedback />)
    expect(await screen.findByText('Result unavailable')).toBeTruthy()
    expect(screen.getByText(/no longer available/)).toBeTruthy()
    fireEvent.press(screen.getByText('Go back'))
    expect(router.replace).toHaveBeenCalledWith('/student/dashboard')
  })
})
