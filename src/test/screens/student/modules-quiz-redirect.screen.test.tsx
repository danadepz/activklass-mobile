/**
 * Redirection to a specific quiz (tester report): a quiz picked from the
 * Modules tab must open its result once the student has taken it. It always
 * opened the quiz player, which for a finished quiz could only say it was done.
 */
import React from 'react'
import { fireEvent, screen } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'
import StudentClassDetail from '../../../../app/student/class/[classId]'

const firestore = require('firebase/firestore')
const router = require('expo-router').useRouter()
const CLASS_PATH = 'classes/class-1'
const SYLLABUS_PATH = 'classes/class-1/syllabus/current'
const classSnap = { exists: () => true, id: 'class-1', data: () => ({ teacher_id: 'teacher-1', student_ids: ['test-student'] }) }
const syllabus = { modules: [{ id: 'm1', title: 'Cells', topics: [{ id: 't1', title: 'Cell parts' }] }] }

const quiz = (over: any = {}) => ({
  id: 'q1', title: 'Cells quiz', status: 'published', module_id: 'm1', attempts_allowed: 1,
  questions: [{ id: 'a', points: 5 }, { id: 'b', points: 5 }], ...over,
})
const graded = (id: string, n: number, score: number) => ({
  id, quiz_id: 'q1', student_id: 'test-student', status: 'graded', attempt_number: n, total_score: score, total_possible: 10,
})

function serve(quizzes: any[], attempts: any[]) {
  firestore.collection.mockImplementation((_db: any, name: string) => ({ name }))
  firestore.query.mockImplementation((ref: any) => ref)
  firestore.doc.mockImplementation((_db: any, ...segments: string[]) => ({ path: segments.join('/') }))
  firestore.onSnapshot.mockImplementation((ref: any, next: any) => {
    if (ref?.path === CLASS_PATH) next(classSnap)
    if (ref?.path === SYLLABUS_PATH) next({ exists: () => true, data: () => syllabus })
    const rows = ({ quizzes, quiz_attempts: attempts, announcements: [] } as Record<string, any[]>)[ref?.name]
    if (rows) next({ docs: rows.map(({ id, ...data }) => ({ id, data: () => data })) })
    return () => {}
  })
}

beforeEach(() => {
  ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'syllabus' }
  router.push.mockClear()
})
afterEach(() => {
  ;(globalThis as any).__searchParams = {}
  firestore.collection.mockImplementation(() => ({}))
  firestore.doc.mockImplementation(() => ({}))
  firestore.query.mockImplementation(() => ({}))
  firestore.onSnapshot.mockImplementation(() => () => {})
})

describe('Modules tab quiz link', () => {
  it('opens the result of a quiz the student has finished, not the player', async () => {
    serve([quiz()], [graded('att-1', 1, 8)])
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Cells quiz'))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/quiz-feedback', params: { attemptId: 'att-1' } })
    expect(router.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/student/quiz-player' }))
    expect(screen.getByText(/Best: 8\/10 pts/)).toBeTruthy()
  })

  it('opens the latest attempt\'s result after a retake', async () => {
    serve([quiz({ attempts_allowed: 3 })], [graded('att-1', 1, 4), graded('att-2', 2, 7)])
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Cells quiz'))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/quiz-feedback', params: { attemptId: 'att-2' } })
  })

  it('still offers a retake, on its own button, while attempts are left', async () => {
    serve([quiz({ attempts_allowed: 3 })], [graded('att-1', 1, 4)])
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Retake (2 left)'))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/quiz-player', params: { quizId: 'q1', classId: 'class-1' } })
  })

  it('offers no retake when every attempt is used', async () => {
    serve([quiz()], [graded('att-1', 1, 8)])
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText('Cells quiz')).toBeTruthy()
    expect(screen.queryByText(/^Retake/)).toBeNull()
  })

  it('opens the player for a quiz not taken yet', async () => {
    serve([quiz()], [])
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Cells quiz'))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/quiz-player', params: { quizId: 'q1', classId: 'class-1' } })
  })

  it('resumes an attempt still in progress', async () => {
    serve([quiz()], [{ id: 'att-live', quiz_id: 'q1', student_id: 'test-student', status: 'in_progress', attempt_number: 1 }])
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText(/In progress/)).toBeTruthy()
    fireEvent.press(screen.getByText('Cells quiz'))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/quiz-player', params: { quizId: 'q1', classId: 'class-1' } })
  })

  it('does not show a score the teacher has not released', async () => {
    serve([quiz({ feedback_release: 'never' })], [graded('att-1', 1, 8)])
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText(/Quiz · Submitted/)).toBeTruthy()
    expect(screen.queryByText(/8\/10/)).toBeNull()
  })
})
