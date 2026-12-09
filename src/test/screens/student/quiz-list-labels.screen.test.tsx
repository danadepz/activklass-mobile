/**
 * The class Quizzes tab, as a student reads it (2026-12-09 owner request):
 * a remediation quiz says which stage it is, and a quiz with unlimited
 * attempts shows no "Attempts 0/∞" counter.
 */
import React from 'react'
import { act, fireEvent, screen } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'
import StudentClassDetail from '../../../../app/student/class/[classId]'

describe('student Quizzes tab labels', () => {
  const firestore = require('firebase/firestore')
  const quizzes = [
    { id: 'q-unlimited', title: 'Open Practice', status: 'published', class_ids: ['class-1'], attempts_allowed: 0 },
    { id: 'q-two', title: 'Unit Test', status: 'published', class_ids: ['class-1'], attempts_allowed: 2 },
    { id: 'q-guided', title: 'Remediation · Cells · Guided Practice', status: 'published', class_ids: ['class-1'], attempts_allowed: 3 },
    { id: 'q-mastery', title: 'Remediation · Cells', status: 'published', class_ids: ['class-1'], attempts_allowed: 1 },
  ]

  beforeEach(() => {
    (globalThis as any).__searchParams = { classId: 'class-1' }
    firestore.collection.mockImplementation((_db: any, name: string) => ({ name }))
    firestore.query.mockImplementation((ref: any) => ref)
    firestore.doc.mockImplementation((_db: any, ...segments: string[]) => ({ path: segments.join('/') }))
    firestore.onSnapshot.mockImplementation((ref: any, next: any) => {
      if (ref?.path === 'classes/class-1') next({ exists: () => true, id: 'class-1', data: () => ({ teacher_id: 'teacher-1', student_ids: ['test-student'] }) })
      if (ref?.name === 'quizzes') next({ docs: quizzes.map((q) => ({ id: q.id, data: () => q })) })
      if (ref?.name === 'announcements') next({ docs: [] })
      return () => {}
    })
  })
  afterEach(() => {
    (globalThis as any).__searchParams = {}
    firestore.collection.mockImplementation(() => ({}))
    firestore.doc.mockImplementation(() => ({}))
    firestore.query.mockImplementation(() => ({}))
    firestore.onSnapshot.mockImplementation(() => () => {})
  })

  async function openQuizzesTab() {
    await renderScreen(<StudentClassDetail />)
    await act(async () => { fireEvent.press(await screen.findByText('Quizzes')) })
    await screen.findByText('Open Practice')
  }

  it('shows no attempt counter for unlimited attempts, and the counter otherwise', async () => {
    await openQuizzesTab()
    expect(screen.queryByText(/∞|Infinity/)).toBeNull()
    expect(screen.getByText(/Attempts 0\/2/)).toBeTruthy()
  })

  it('names the remediation stage of each remediation quiz', async () => {
    await openQuizzesTab()
    expect(screen.getByText('Guided Practice')).toBeTruthy()
    expect(screen.getByText('Mastery test')).toBeTruthy()
  })
})
