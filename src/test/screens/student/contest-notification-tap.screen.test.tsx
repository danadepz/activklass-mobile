/**
 * A decided contest's notification opens where the outcome shows -- the
 * class's Grades or Attendance tab -- instead of only marking itself read.
 */
import React from 'react'
import { fireEvent, screen } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'
import NotificationsScreen from '../../../../app/student/notifications'

const firestore = require('firebase/firestore')
const router = require('expo-router').useRouter()

const note = (id: string, type: string, message: string) => ({
  id, data: () => ({ user_id: 'test-student', class_id: 'class-1', type, message, read: false, created_at: null }),
})

beforeEach(() => {
  router.push.mockClear()
  firestore.getDocs.mockImplementation(async () => ({
    docs: [
      note('n1', 'grade_contest', 'Your score contest for “Quiz 3” was accepted.'),
      note('n2', 'attendance_contest', 'Your attendance contest for 11-03-2026 was declined.'),
      note('n3', 'score', 'New scores were posted.'),
    ],
  }))
})
afterEach(() => {
  firestore.getDocs.mockImplementation(async () => ({ empty: true, docs: [], forEach: () => {} }))
})

describe('contest notifications', () => {
  it('a score contest opens the class Grades tab', async () => {
    await renderScreen(<NotificationsScreen />)
    fireEvent.press(await screen.findByText(/score contest/))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/class/[classId]', params: { classId: 'class-1', tab: 'grades' } })
  })

  it('an attendance contest opens the class Attendance tab', async () => {
    await renderScreen(<NotificationsScreen />)
    fireEvent.press(await screen.findByText(/attendance contest/))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/class/[classId]', params: { classId: 'class-1', tab: 'attendance' } })
  })

  it('other notifications still only mark themselves read', async () => {
    await renderScreen(<NotificationsScreen />)
    fireEvent.press(await screen.findByText('New scores were posted.'))
    expect(router.push).not.toHaveBeenCalled()
  })
})

/**
 * A published quiz now notifies its students (tester report: "I posted a quiz
 * but the student didn't get it"); tapping the notice opens that quiz.
 */
describe('quiz published notifications', () => {
  const quizNote = (link: string | null) => ({
    id: 'nq', data: () => ({
      user_id: 'test-student', class_id: 'class-1', type: 'quiz_published',
      message: 'SCI9 — Newton · New quiz: Cells Quiz', link, read: false, created_at: null,
    }),
  })

  it('opens the quiz in its class', async () => {
    firestore.getDocs.mockImplementation(async () => ({ docs: [quizNote('/student/classes/class-1/quizzes/quiz-9')] }))
    await renderScreen(<NotificationsScreen />)
    fireEvent.press(await screen.findByText(/New quiz: Cells Quiz/))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/quiz-player', params: { classId: 'class-1', quizId: 'quiz-9' } })
  })

  it('a notice without a usable link only marks itself read', async () => {
    firestore.getDocs.mockImplementation(async () => ({ docs: [quizNote(null)] }))
    await renderScreen(<NotificationsScreen />)
    fireEvent.press(await screen.findByText(/New quiz: Cells Quiz/))
    expect(router.push).not.toHaveBeenCalled()
  })
})
