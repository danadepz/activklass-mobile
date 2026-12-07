/**
 * Quiz taking (tester report, three asks):
 *   - full screen: no tab bar while sitting a quiz, and a confirmed way out;
 *   - a show/hide toggle on the quiz password;
 *   - one device per sitting: an attempt opened on the web is not resumed on
 *     the phone, and one submitted elsewhere stops being offered here.
 */
import React from 'react'
import { Alert, BackHandler } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { addDoc, getDoc, getDocs } from 'firebase/firestore'
import { renderScreen } from '../../renderScreen'
import QuizPlayer from '../../../../app/student/quiz-player'

const firestore = require('firebase/firestore')
const router = require('expo-router').useRouter()
const THIS_PHONE = 'm-this-phone'

const quiz = {
  title: 'Cells quiz', status: 'published', class_ids: ['class-1'],
  questions: [{ id: 'q1', text: 'Is a cell alive?', qtype: 'true_false', points: 1 }],
}
const openAttemptOn = (device_id: string, device_kind: string) => ({
  id: 'att-1', data: () => ({
    quiz_id: 'quiz-1', student_id: 'test-student', class_id: 'class-1', status: 'in_progress',
    attempt_number: 1, question_ids: ['q1'], device_id, device_kind,
  }),
})

beforeAll(async () => {
  // The id this phone already holds; the module keeps it for the whole file.
  await AsyncStorage.setItem('activklass.device_id', THIS_PHONE)
})

beforeEach(() => {
  ;(globalThis as any).__searchParams = { quizId: 'quiz-1', classId: 'class-1' }
  jest.restoreAllMocks()
  router.push.mockClear(); router.replace.mockClear(); router.back.mockClear()
  ;(getDoc as jest.Mock).mockReset().mockResolvedValue({ exists: () => false, data: () => undefined })
  ;(getDocs as jest.Mock).mockReset().mockResolvedValue({ empty: true, docs: [] })
  ;(addDoc as jest.Mock).mockClear()
})
afterEach(() => {
  firestore.doc.mockImplementation(() => ({}))
  firestore.onSnapshot.mockImplementation(() => () => {})
})

describe('password visibility', () => {
  it('hides the quiz password until the student asks to see it', async () => {
    ;(getDoc as jest.Mock).mockResolvedValueOnce({ exists: () => true, data: () => ({ ...quiz, password_required: true }) })
    await renderScreen(<QuizPlayer />)
    const field = await screen.findByLabelText('Quiz password')
    expect(field.props.secureTextEntry).toBe(true)
    fireEvent.press(screen.getByLabelText('Show password'))
    await waitFor(() => expect(screen.getByLabelText('Quiz password').props.secureTextEntry).toBe(false))
    fireEvent.press(screen.getByLabelText('Hide password'))
    await waitFor(() => expect(screen.getByLabelText('Quiz password').props.secureTextEntry).toBe(true))
  })
})

describe('one device per sitting', () => {
  it('records this phone on the attempt it starts', async () => {
    ;(getDoc as jest.Mock)
      .mockResolvedValueOnce({ exists: () => true, data: () => quiz })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ student_ids: ['test-student'] }) })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ status: 'in_progress', question_ids: ['q1'] }) })
    await renderScreen(<QuizPlayer />)
    await act(async () => { fireEvent.press(await screen.findByText('Start')) })
    await waitFor(() => expect(addDoc).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      device_id: THIS_PHONE, device_kind: 'mobile',
    })))
  })

  it('turns the phone away from an attempt opened in a web browser', async () => {
    ;(getDoc as jest.Mock).mockResolvedValueOnce({ exists: () => true, data: () => quiz })
    ;(getDocs as jest.Mock).mockResolvedValue({ docs: [openAttemptOn('w-browser', 'web')] })
    await renderScreen(<QuizPlayer />)
    expect(await screen.findByText('Open on another device')).toBeTruthy()
    expect(screen.getByText(/You started this quiz on a web browser\./)).toBeTruthy()
    expect(screen.queryByText('Is a cell alive?')).toBeNull()
    expect(screen.queryByText('Start')).toBeNull()
  })

  it('resumes an attempt this same phone opened', async () => {
    ;(getDoc as jest.Mock).mockResolvedValueOnce({ exists: () => true, data: () => quiz })
    ;(getDocs as jest.Mock).mockResolvedValue({ docs: [openAttemptOn(THIS_PHONE, 'mobile')] })
    await renderScreen(<QuizPlayer />)
    expect(await screen.findByText('Is a cell alive?')).toBeTruthy()
    expect(screen.queryByText('Open on another device')).toBeNull()
  })

  it('an attempt from before devices were recorded still resumes anywhere', async () => {
    ;(getDoc as jest.Mock).mockResolvedValueOnce({ exists: () => true, data: () => quiz })
    ;(getDocs as jest.Mock).mockResolvedValue({ docs: [{ id: 'att-1', data: () => ({
      quiz_id: 'quiz-1', student_id: 'test-student', status: 'in_progress', attempt_number: 1, question_ids: ['q1'],
    }) }] })
    await renderScreen(<QuizPlayer />)
    expect(await screen.findByText('Is a cell alive?')).toBeTruthy()
  })

  it('stops offering an attempt the moment it is submitted from elsewhere', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    firestore.doc.mockImplementation((_db: any, ...segments: string[]) => ({ path: segments.join('/') }))
    firestore.onSnapshot.mockImplementation((ref: any, next: any) => {
      if (ref?.path === 'quiz_attempts/att-1') next({ data: () => ({ status: 'graded' }) })
      return () => {}
    })
    ;(getDoc as jest.Mock).mockResolvedValueOnce({ exists: () => true, data: () => quiz })
    ;(getDocs as jest.Mock).mockResolvedValue({ docs: [openAttemptOn(THIS_PHONE, 'mobile')] })
    await renderScreen(<QuizPlayer />)
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/student/quiz-feedback', params: { attemptId: 'att-1' } }))
    expect(alert).toHaveBeenCalledWith('Already submitted', expect.stringMatching(/another device/))
  })
})

describe('full screen: a confirmed way out', () => {
  it('Android back mid-attempt asks before leaving instead of dropping the student out', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    let onBack: (() => boolean) | null = null
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e: any, handler: any) => {
      onBack = handler
      return { remove: () => {} } as any
    })
    ;(getDoc as jest.Mock).mockResolvedValueOnce({ exists: () => true, data: () => quiz })
    ;(getDocs as jest.Mock).mockResolvedValue({ docs: [openAttemptOn(THIS_PHONE, 'mobile')] })
    await renderScreen(<QuizPlayer />)
    await screen.findByText('Is a cell alive?')
    expect(onBack).not.toBeNull()
    expect(onBack!()).toBe(true) // handled: the screen does not pop on its own
    expect(alert).toHaveBeenCalledWith('Leave this quiz?', expect.any(String), expect.any(Array))
    expect(router.back).not.toHaveBeenCalled()
  })

  it('the briefing screen has its own Back, since the tab bar is hidden', async () => {
    ;(getDoc as jest.Mock).mockResolvedValueOnce({ exists: () => true, data: () => quiz })
    await renderScreen(<QuizPlayer />)
    fireEvent.press(await screen.findByText('Back'))
    expect(router.back).toHaveBeenCalled()
  })
})
