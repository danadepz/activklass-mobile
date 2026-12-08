/**
 * "See How This Affects My Grade" (tester report): from a quiz result -- e.g.
 * Up Next > a finished quiz -- the button must open THAT class's Analytics
 * tab. It opened the class with no tab (Modules), or whatever tab the class
 * screen, kept mounted by the tab bar, had open last.
 */
import React from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'
import { ThemeProvider } from '../../../context/ThemeContext'
import QuizFeedback from '../../../../app/student/quiz-feedback'
import StudentClassDetail from '../../../../app/student/class/[classId]'

const firestore = require('firebase/firestore')
const router = require('expo-router').useRouter()

afterEach(() => {
  ;(globalThis as any).__searchParams = {}
  firestore.doc.mockImplementation(() => ({}))
  firestore.getDoc.mockImplementation(async () => ({ exists: () => false, data: () => undefined }))
  firestore.collection.mockImplementation(() => ({}))
  firestore.query.mockImplementation(() => ({}))
  firestore.onSnapshot.mockImplementation(() => () => {})
  router.replace.mockClear()
})

describe('the result screen button', () => {
  const serveResult = (attempt: any, quiz: any) => {
    ;(globalThis as any).__searchParams = { attemptId: 'att-1' }
    firestore.doc.mockImplementation((_db: any, col: string, id: string) => ({ path: `${col}/${id}` }))
    firestore.getDoc.mockImplementation(async (ref: any) => {
      const data = ({ 'quiz_attempts/att-1': attempt, 'quizzes/quiz-1': quiz } as Record<string, any>)[ref?.path]
      return { exists: () => Boolean(data), data: () => data }
    })
  }
  const attempt = (over: any = {}) => ({
    quiz_id: 'quiz-1', student_id: 'test-student', status: 'graded', attempt_number: 1,
    total_score: 8, total_possible: 10, score_ratio: 0.8, answers: {}, per_question: [], ...over,
  })
  const quiz = (over: any = {}) => ({ title: 'Cells Quiz', questions: [], ...over })

  it("opens the attempt's own class on the Analytics tab", async () => {
    serveResult(attempt({ class_id: 'class-1' }), quiz({ class_ids: ['class-1', 'class-2'] }))
    await renderScreen(<QuizFeedback />)
    fireEvent.press(await screen.findByText('See How This Affects My Grade'))
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/student/class/[classId]',
      params: expect.objectContaining({ classId: 'class-1', tab: 'analytics' }),
    })
  })

  it("an older attempt with no class uses the quiz's only class", async () => {
    serveResult(attempt(), quiz({ class_ids: ['class-7'] }))
    await renderScreen(<QuizFeedback />)
    fireEvent.press(await screen.findByText('See How This Affects My Grade'))
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/student/class/[classId]',
      params: expect.objectContaining({ classId: 'class-7', tab: 'analytics' }),
    })
  })

  it('with no way to tell the class, opens My Classes instead of a broken page', async () => {
    serveResult(attempt(), quiz({ class_ids: ['class-1', 'class-2'] }))
    await renderScreen(<QuizFeedback />)
    fireEvent.press(await screen.findByText('See How This Affects My Grade'))
    expect(router.replace).toHaveBeenCalledWith('/student/classes')
  })
})

describe('the class screen follows the tab each visit asks for', () => {
  const serveClass = () => {
    firestore.collection.mockImplementation((_db: any, name: string) => ({ name }))
    firestore.query.mockImplementation((ref: any) => ref)
    firestore.doc.mockImplementation((_db: any, ...segments: string[]) => ({ path: segments.join('/') }))
    firestore.onSnapshot.mockImplementation((ref: any, next: any) => {
      if (ref?.path === 'classes/class-1') {
        next({ exists: () => true, id: 'class-1', data: () => ({ teacher_id: 'teacher-1', student_ids: ['test-student'] }) })
      }
      if (ref?.name === 'announcements' || ref?.name === 'quizzes') next({ docs: [] })
      return () => {}
    })
  }

  it('a later visit asking for Analytics shows Analytics, though the screen stayed mounted', async () => {
    serveClass()
    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'quizzes' }
    const view = await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText('No Quizzes Yet')).toBeTruthy()

    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'analytics', openedAt: '1' }
    view.rerender(<ThemeProvider><StudentClassDetail /></ThemeProvider>)
    expect(await screen.findByText('Current Grade')).toBeTruthy()
    expect(screen.queryByText('No Quizzes Yet')).toBeNull()
  })

  it('asking again for the same tab, after the student moved off it, goes back to it', async () => {
    serveClass()
    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'analytics', openedAt: '1' }
    const view = await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText('Current Grade')).toBeTruthy()

    fireEvent.press(screen.getByText('Quizzes'))
    expect(await screen.findByText('No Quizzes Yet')).toBeTruthy()

    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'analytics', openedAt: '2' }
    view.rerender(<ThemeProvider><StudentClassDetail /></ThemeProvider>)
    await waitFor(() => expect(screen.getByText('Current Grade')).toBeTruthy())
  })
})
