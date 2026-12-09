/**
 * Does the quiz player mount?
 *
 * The highest-consequence screen in the project. A crash here does not cost a
 * page view; it costs a student their exam, on a clock that is anchored to the
 * server and does not stop while they restart the app.
 *
 * It is also the least-verified code by history. Two real bugs were found here
 * in one day, both invisible to `tsc`:
 *
 *   90e9e9d  the expired timer graded an EMPTY answer set -- a stale closure
 *            meant a student who ran out of time got a zero and lost every
 *            answer they had typed.
 *   8169c02  the expired timer waited for a tap before submitting anything,
 *            so walking away at the wrong moment saved nothing at all.
 *
 * Neither would have been caught by a mount test. That is the honest limit of
 * this file and it is worth writing down: these check that the screen renders,
 * not that the clock is right. The clock is covered by quizAttempts.test.ts,
 * which is where the logic lives and where it is cheap to test properly.
 *
 * What this DOES catch is the failure that would follow either fix going
 * wrong: a screen that throws on mount and never shows the student a question.
 */
import React from 'react'
import { Alert } from 'react-native'
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { addDoc, getDoc, getDocs } from 'firebase/firestore'
import { renderScreen } from '../../renderScreen'
import QuizPlayer from '../../../../app/student/quiz-player'
import { api } from '../../../lib/api'

beforeEach(() => {
  (globalThis as any).__searchParams = {}
  jest.restoreAllMocks()
  ;(getDoc as jest.Mock).mockReset().mockResolvedValue({ exists: () => false, data: () => undefined })
  ;(getDocs as jest.Mock).mockReset().mockResolvedValue({ empty: true, docs: [] })
  ;(addDoc as jest.Mock).mockClear()
  jest.mocked(api).mockReset().mockResolvedValue({} as any)
})

describe('quiz player', () => {
  it('carries launch class context through Start into the new attempt', async () => {
    ;(globalThis as any).__searchParams = { quizId: 'shared-quiz', classId: 'selected-class' }
    const quiz = {
      title: 'Shared Quiz', status: 'published',
      class_ids: ['other-class', 'selected-class'],
      questions: [{ id: 'q1', text: 'Question', qtype: 'true_false', points: 1 }],
    }
    ;(getDocs as jest.Mock).mockResolvedValue({ empty: true, docs: [] })
    ;(getDoc as jest.Mock)
      .mockResolvedValueOnce({ exists: () => true, data: () => quiz })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ student_ids: ['test-student'] }) })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({
        class_id: 'selected-class', status: 'in_progress', question_ids: ['q1'],
      }) })
    await renderScreen(<QuizPlayer />)
    await waitFor(() => expect(screen.getByText('Start')).toBeTruthy())
    await act(async () => { fireEvent.press(screen.getByText('Start')) })
    await waitFor(() => expect(addDoc).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      class_id: 'selected-class', quiz_id: 'shared-quiz', student_id: 'test-student',
    })))
  })

  it('a five-stage remediation assessment loads through its assignment and starts with the stage context', async () => {
    ;(globalThis as any).__searchParams = {
      quizId: 'q-guided', classId: 'cls-1', assignmentId: 'asg-1', remediationStage: 'guided_practice',
    }
    jest.mocked(api).mockImplementation((async (path: string) => path.endsWith('/assessment-content')
      ? { quiz: {
          id: 'q-guided', title: 'Guided Practice', status: 'published', class_ids: ['cls-1'],
          remediation_stage: 'guided_practice',
          questions: [{ id: 'q1', text: 'Question', qtype: 'true_false', points: 1 }],
        } }
      : {}) as any)
    ;(getDoc as jest.Mock)
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ student_ids: ['test-student'] }) })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({
        class_id: 'cls-1', status: 'in_progress', question_ids: ['q1'],
      }) })

    await renderScreen(<QuizPlayer />)
    await waitFor(() => expect(screen.getByText('Start')).toBeTruthy())
    expect(api).toHaveBeenCalledWith('/api/remediations/assessment-content', {
      method: 'POST',
      body: { assignment_id: 'asg-1', stage: 'guided_practice', quiz_id: 'q-guided', class_id: 'cls-1' },
    })
    await act(async () => { fireEvent.press(screen.getByText('Start')) })
    await waitFor(() => expect(addDoc).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      quiz_id: 'q-guided',
      remediation_context_request: { assignment_id: 'asg-1', stage: 'guided_practice' },
    })))
  })

  it('a password quiz asks for the password and will not start without one (T-259)', async () => {
    ;(globalThis as any).__searchParams = { quizId: 'pw-quiz', classId: 'selected-class' }
    const quiz = {
      title: 'Locked Quiz', status: 'published', class_ids: ['selected-class'], password_required: true,
      questions: [{ id: 'q1', text: 'Question', qtype: 'true_false', points: 1 }],
    }
    ;(getDoc as jest.Mock)
      .mockResolvedValueOnce({ exists: () => true, data: () => quiz })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ student_ids: ['test-student'] }) })
    await renderScreen(<QuizPlayer />)
    await waitFor(() => expect(screen.getByText('Start')).toBeTruthy())
    expect(screen.getByLabelText('Quiz password')).toBeTruthy()
    await act(async () => { fireEvent.press(screen.getByText('Start')) })
    expect(addDoc).not.toHaveBeenCalled()
  })

  it('mounts when the quiz cannot be loaded', async () => {
    // Firestore is stubbed to return nothing, so this is the "quiz missing or
    // unreadable" path -- a deleted quiz, a revoked assignment, a bad link.
    // It must render a state, not throw.
    expect(() => renderScreen(<QuizPlayer />)).not.toThrow()
    await waitFor(() => expect(screen.toJSON()).toBeTruthy())
  })

  it('survives the first frame, before the quiz or attempt resolve', async () => {
    // The assertion is the synchronous mount. Everything this screen shows
    // depends on two async reads; rendering before either lands is the normal
    // first frame, not an edge case.
    expect(() => renderScreen(<QuizPlayer />)).not.toThrow()

    // Then settle before finishing, so React does not flush the act queue
    // into a torn-down environment and exit non-zero on a passing suite.
    await waitFor(() => expect(screen.toJSON()).toBeTruthy())
  })

  it('advances through all three questions and allows submission', async () => {
    ;(globalThis as any).__searchParams = { quizId: 'quiz-atomic' }

    const sampleQuiz = {
      id: 'quiz-atomic',
      title: 'Quiz 1 - Atomic Models',
      status: 'published',
      questions: [
        {
          id: 'q1',
          text: 'What is the correct spelling of Atomic?',
          qtype: 'mcq',
          options: [
            { id: 'opt1', text: 'Atomic', is_correct: true },
            { id: 'opt2', text: 'Atommic', is_correct: false },
          ],
          points: 1,
        },
        {
          id: 'q2',
          text: 'What is the correct spelling of Model?',
          qtype: 'mcq',
          options: [
            { id: 'opt3', text: 'Model', is_correct: true },
            { id: 'opt4', text: 'Moddel', is_correct: false },
          ],
          points: 1,
        },
        {
          id: 'q3',
          text: 'What is the title of our Topic?',
          qtype: 'mcq',
          options: [
            { id: 'opt5', text: 'Atomic Model', is_correct: true },
            { id: 'opt6', text: 'Models of Atomic', is_correct: false },
          ],
          points: 1,
        },
      ],
    }

    const sampleAttempt = {
      id: 'att-1',
      quiz_id: 'quiz-atomic',
      student_id: 'test-student',
      status: 'in_progress',
      attempt_number: 1,
      question_ids: ['q1', 'q2', 'q3'],
    }

    ;(getDoc as jest.Mock).mockResolvedValue({
      exists: () => true,
      data: () => sampleQuiz,
    })

    ;(getDocs as jest.Mock).mockResolvedValue({
      empty: false,
      docs: [
        {
          id: 'att-1',
          data: () => sampleAttempt,
        },
      ],
    })

    renderScreen(<QuizPlayer />)

    // Wait for the quiz to load asynchronously and render Question 1
    await waitFor(() => {
      expect(screen.getByText('Question 1 of 3')).toBeTruthy()
    }, { timeout: 3000 })
    expect(screen.getByText('What is the correct spelling of Atomic?')).toBeTruthy()

    // Answer Q1 and advance to Q2
    await act(async () => {
      fireEvent.press(screen.getByText('Atomic'))
    })
    await act(async () => {
      fireEvent.press(screen.getByText('Next Question'))
    })

    // Wait for Question 2
    await waitFor(() => {
      expect(screen.getByText('Question 2 of 3')).toBeTruthy()
    })
    expect(screen.getByText('What is the correct spelling of Model?')).toBeTruthy()

    // Answer Q2 and advance to Q3
    await act(async () => {
      fireEvent.press(screen.getByText('Model'))
    })
    await act(async () => {
      fireEvent.press(screen.getByText('Next Question'))
    })

    // Wait for Question 3
    await waitFor(() => {
      expect(screen.getByText('Question 3 of 3')).toBeTruthy()
    })
    expect(screen.getByText('What is the title of our Topic?')).toBeTruthy()

    // Verify Submit Quiz button is present and Next Question is gone
    expect(screen.queryByText('Next Question')).toBeNull()
    const submitBtn = screen.getByText('Submit Quiz')
    expect(submitBtn).toBeTruthy()

    // Answer Q3
    await act(async () => {
      fireEvent.press(screen.getByText('Atomic Model'))
    })

    const alertSpy = jest.spyOn(Alert, 'alert')

    // Press Submit Quiz button
    await act(async () => {
      fireEvent.press(submitBtn)
    })

    expect(alertSpy).toHaveBeenCalledWith(
      'Submit Assessment',
      expect.any(String),
      expect.any(Array),
    )

    // Trigger the Submit confirmation
    const alertButtons = alertSpy.mock.calls[0][2]
    const confirmSubmit = alertButtons?.find((b: any) => b.text === 'Submit')
    expect(confirmSubmit).toBeTruthy()

    await act(async () => {
      confirmSubmit?.onPress?.()
    })

    // Verify successful submission and navigation to feedback screen
    const router = require('expo-router').useRouter()
    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledWith({
        pathname: '/student/quiz-feedback',
        params: { attemptId: 'att-1' },
      })
    })
  })
})
