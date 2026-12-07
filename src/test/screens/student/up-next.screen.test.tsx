/**
 * Up Next on the mobile dashboard: the web's panel (quizzes + class tasks
 * across every class, in deadline sections or a month calendar), so quizzes
 * show on the phone's dashboard too.
 */
import React from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'
import UpNextPanel, { EMPTY_TEXT } from '../../../../src/components/upnext/UpNextPanel'

const firestore = require('firebase/firestore')
const router = require('expo-router').useRouter()
const ME = 'test-student'

// Pinned: Wednesday 4 Nov 2026, 10:00 local.
const NOW = new Date(2026, 10, 4, 10, 0).getTime()
const at = (d: number, h = 23, m = 59) => {
  const x = new Date(2026, 10, d, h, m)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`
}

const cls = { id: 'c1', subject_code: 'MATH10', subject: 'Mathematics 10', student_ids: [ME] }
const quizzes = [
  { id: 'q-late', title: 'Quiz 1', status: 'published', class_ids: ['c1'] },
  { id: 'q-past', title: 'Missed quiz', status: 'published', class_ids: ['c1'], closes_at: at(2) },
  { id: 'q-done', title: 'Quiz 2', status: 'published', class_ids: ['c1'] },
  { id: 'q-draft', title: 'Draft quiz', status: 'draft', class_ids: ['c1'] },
  { id: 'q-other', title: 'Not mine', status: 'published', class_ids: ['c1'], assigned_to: ['someone-else'] },
]
const tasks = [{ id: 't-today', class_id: 'c1', status: 'published', kind: 'assignment', title: 'Essay', due_at: at(4) }]
const attempts = [{ id: 'att-9', quiz_id: 'q-done', class_id: 'c1', student_id: ME, status: 'graded', attempt_number: 1 }]

function serve(over: Record<string, any> = {}) {
  const data: Record<string, any> = { classes: [cls], quizzes, class_tasks: tasks, quiz_attempts: attempts, task_submissions: [], ...over }
  firestore.collection.mockImplementation((_db: any, name: string) => ({ name }))
  firestore.query.mockImplementation((ref: any) => ref)
  firestore.getDocs.mockImplementation(async (ref: any) => {
    const rows = data[ref?.name]
    if (rows instanceof Error) throw rows
    return { docs: (rows ?? []).map(({ id, ...d }: any) => ({ id, data: () => d })) }
  })
}

beforeEach(() => {
  router.push.mockClear()
  serve()
})
afterEach(() => {
  firestore.collection.mockImplementation(() => ({}))
  firestore.query.mockImplementation(() => ({}))
  firestore.getDocs.mockImplementation(async () => ({ empty: true, docs: [], forEach: () => {} }))
})

describe('Up Next list', () => {
  it('lists quizzes and tasks in the web sections, without drafts or quizzes assigned to others', async () => {
    await renderScreen(<UpNextPanel studentId={ME} now={NOW} />)
    expect(await screen.findByText('Quiz 1')).toBeTruthy()
    expect(screen.getByText('Missed quiz')).toBeTruthy()
    expect(screen.getByText('Essay')).toBeTruthy()
    expect(screen.queryByText('Draft quiz')).toBeNull()
    expect(screen.queryByText('Not mine')).toBeNull()

    // Section headers with counts, and the chips' sentences from describeWindow().
    expect(screen.getByText('Overdue · 1')).toBeTruthy()
    expect(screen.getByText('Due today · 1')).toBeTruthy()
    expect(screen.getByText('Later · 1')).toBeTruthy()
    expect(screen.getByText('Closed 11-02-26')).toBeTruthy()
    expect(screen.getByText('Due today, 11:59 PM')).toBeTruthy()
    expect(screen.getByText('No deadline')).toBeTruthy()
    expect(screen.getAllByText(/QUIZ · MATH10 · Mathematics 10/i).length).toBeGreaterThan(0)
  })

  it('folds finished work under Finished until opened', async () => {
    await renderScreen(<UpNextPanel studentId={ME} now={NOW} />)
    expect(await screen.findByText(/^Finished/)).toBeTruthy()
    expect(screen.queryByText('Quiz 2')).toBeNull()
    fireEvent.press(screen.getByText(/^Finished/))
    expect(await screen.findByText('Quiz 2')).toBeTruthy()
  })

  it('a quiz not done opens the player in its class', async () => {
    await renderScreen(<UpNextPanel studentId={ME} now={NOW} />)
    fireEvent.press(await screen.findByText('Quiz 1'))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/quiz-player', params: { quizId: 'q-late', classId: 'c1' } })
  })

  it('a finished quiz opens its result', async () => {
    await renderScreen(<UpNextPanel studentId={ME} now={NOW} />)
    fireEvent.press(await screen.findByText(/^Finished/))
    fireEvent.press(await screen.findByText('Quiz 2'))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/quiz-feedback', params: { attemptId: 'att-9' } })
  })

  it('a task opens its class on the Modules tab', async () => {
    await renderScreen(<UpNextPanel studentId={ME} now={NOW} />)
    fireEvent.press(await screen.findByText('Essay'))
    expect(router.push).toHaveBeenCalledWith({ pathname: '/student/class/[classId]', params: { classId: 'c1', tab: 'syllabus' } })
  })

  it('says nothing is due when nothing is', async () => {
    serve({ quizzes: [], class_tasks: [] })
    await renderScreen(<UpNextPanel studentId={ME} now={NOW} />)
    expect(await screen.findByText(EMPTY_TEXT)).toBeTruthy()
  })

  it('a class the student was dropped from contributes nothing', async () => {
    serve({ classes: [{ ...cls, dropped_student_ids: [ME] }] })
    await renderScreen(<UpNextPanel studentId={ME} now={NOW} />)
    expect(await screen.findByText(EMPTY_TEXT)).toBeTruthy()
    expect(screen.queryByText('Quiz 1')).toBeNull()
  })

  it('a class whose quizzes could not load is named, and the rest still show', async () => {
    serve({ quizzes: new Error('refused') })
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {})
    await renderScreen(<UpNextPanel studentId={ME} now={NOW} />)
    expect(await screen.findByText(/Some of your classes could not be loaded \(MATH10 · Mathematics 10\)/)).toBeTruthy()
    expect(screen.getByText('Essay')).toBeTruthy()
    quiet.mockRestore()
  })
})

describe('Up Next calendar', () => {
  it('shows the month, and a tapped day lists what is due on it', async () => {
    await renderScreen(<UpNextPanel studentId={ME} now={NOW} />)
    await screen.findByText('Quiz 1')
    fireEvent.press(screen.getByText('Calendar'))
    expect(await screen.findByText('November 2026')).toBeTruthy()
    fireEvent.press(screen.getByLabelText('4 November, 1 due'))
    expect(await screen.findByText(/Today · 1 due/)).toBeTruthy()
    expect(screen.getByText('Essay')).toBeTruthy()
  })
})
