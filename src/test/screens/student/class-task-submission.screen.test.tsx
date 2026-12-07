/**
 * Handing in work from mobile: the web class page's submission bin
 * (SubmitBox) on the mobile Modules tab. The row it writes must be the one
 * the web writes -- same id, same fields -- because the teacher's
 * submissions view and the task_submissions rule read exactly those.
 */
import React from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'

const mockGetDocument = jest.fn()
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: (...a: any[]) => mockGetDocument(...a),
}))
const mockUploadBytes = jest.fn(async () => ({}))
const mockStorageRef = jest.fn((_s: any, path: string) => ({ path }))
const UPLOADED = 'https://firebasestorage.googleapis.com/v0/b/demo/o/essay.pdf?alt=media&token=t'
jest.mock('firebase/storage', () => ({
  ref: (...a: any[]) => mockStorageRef(...(a as [any, string])),
  uploadBytes: (...a: any[]) => (mockUploadBytes as any)(...a),
  getDownloadURL: jest.fn(async () => UPLOADED),
}))

import StudentClassDetail from '../../../../app/student/class/[classId]'

const firestore = require('firebase/firestore')
const CLASS_PATH = 'classes/class-1'
const SYLLABUS_PATH = 'classes/class-1/syllabus/current'
const classSnap = { exists: () => true, id: 'class-1', data: () => ({ teacher_id: 'teacher-1', student_ids: ['test-student'] }) }
const syllabus = { modules: [{ id: 'm1', title: 'Cells', topics: [{ id: 't1', title: 'Cell parts' }] }] }
const baseTask = {
  id: 'task-1', class_id: 'class-1', status: 'published', topic_id: 't1', kind: 'assignment',
  title: 'Label the cell', accepts_submissions: true, due_at: '2099-01-01T23:59',
}

function serve({ task = baseTask, submissions = [] as any[] } = {}) {
  firestore.collection.mockImplementation((_db: any, name: string) => ({ name }))
  firestore.query.mockImplementation((ref: any) => ref)
  firestore.doc.mockImplementation((_db: any, ...segments: string[]) => ({ path: segments.join('/') }))
  firestore.onSnapshot.mockImplementation((ref: any, next: any) => {
    if (ref?.path === CLASS_PATH) next(classSnap)
    if (ref?.path === SYLLABUS_PATH) next({ exists: () => true, data: () => syllabus })
    if (ref?.name === 'class_tasks') next({ docs: [{ id: task.id, data: () => task }] })
    if (ref?.name === 'task_submissions') next({ docs: submissions.map((s) => ({ id: `${s.task_id}_test-student`, data: () => s })) })
    if (ref?.name === 'announcements') next({ docs: [] })
    return () => {}
  })
}

beforeEach(() => {
  ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'syllabus' }
  ;(globalThis as any).fetch = jest.fn(async () => ({ blob: async () => ({ size: 1000 }) }))
  mockGetDocument.mockReset()
  mockUploadBytes.mockClear()
  mockStorageRef.mockClear()
  firestore.setDoc.mockClear()
})
afterEach(() => {
  ;(globalThis as any).__searchParams = {}
  firestore.collection.mockImplementation(() => ({}))
  firestore.doc.mockImplementation(() => ({}))
  firestore.query.mockImplementation(() => ({}))
  firestore.onSnapshot.mockImplementation(() => () => {})
})

describe('student task submission on mobile', () => {
  it('uploads a picked file under the student\'s own folder and writes the web\'s submission row', async () => {
    serve()
    mockGetDocument.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/Essay draft.pdf', name: 'Essay draft.pdf', mimeType: 'application/pdf', size: 2048 }],
    })
    await renderScreen(<StudentClassDetail />)

    expect(await screen.findByText('Hand in your work')).toBeTruthy()
    fireEvent.press(screen.getByText('Choose file'))
    expect(await screen.findByText(/Essay draft\.pdf/)).toBeTruthy()
    expect(mockStorageRef.mock.calls[0][1]).toMatch(
      /^task_files\/class-1\/task-1\/submissions\/test-student\/\d+-Essay-draft\.pdf$/,
    )

    fireEvent.changeText(screen.getByPlaceholderText('A note for your teacher (optional)'), 'Page 2 is the diagram.')
    expect(await screen.findByDisplayValue('Page 2 is the diagram.')).toBeTruthy()
    fireEvent.press(screen.getByText('Submit'))

    await waitFor(() => expect(firestore.setDoc).toHaveBeenCalled())
    const [ref, row] = firestore.setDoc.mock.calls[0]
    expect(ref.path).toBe('task_submissions/task-1_test-student')
    expect(row).toMatchObject({
      task_id: 'task-1',
      class_id: 'class-1',
      student_id: 'test-student',
      attachment: { title: 'Essay draft.pdf', resource_type: 'file', url: UPLOADED },
      note: 'Page 2 is the diagram.',
      resubmitted_count: 0,
    })
    expect(await screen.findByText(/^Submitted/)).toBeTruthy()
  })

  it('hands in a link instead of a file', async () => {
    serve()
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Paste a link'))
    fireEvent.changeText(await screen.findByPlaceholderText('https://…'), 'https://docs.example/my-essay')
    expect(await screen.findByDisplayValue('https://docs.example/my-essay')).toBeTruthy()
    fireEvent.press(screen.getByText('Submit'))

    await waitFor(() => expect(firestore.setDoc).toHaveBeenCalled())
    expect(firestore.setDoc.mock.calls[0][1].attachment).toEqual({
      title: 'https://docs.example/my-essay', resource_type: 'link', url: 'https://docs.example/my-essay',
    })
    expect(mockUploadBytes).not.toHaveBeenCalled()
  })

  it('asks for work before submitting nothing', async () => {
    serve()
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Submit'))
    expect(await screen.findByText(/Attach your work first/)).toBeTruthy()
    expect(firestore.setDoc).not.toHaveBeenCalled()
  })

  it('refuses a file over 25 MB before uploading it', async () => {
    serve()
    mockGetDocument.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/video.mp4', name: 'video.mp4', mimeType: 'video/mp4', size: 30 * 1024 * 1024 }],
    })
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Choose file'))
    expect(await screen.findByText(/too large/)).toBeTruthy()
    expect(mockUploadBytes).not.toHaveBeenCalled()
  })

  it('shows an existing hand-in read-only once the teacher closes submissions', async () => {
    serve({
      task: { ...baseTask, accepts_submissions: false },
      submissions: [{
        task_id: 'task-1', class_id: 'class-1', student_id: 'test-student', note: '',
        attachment: { title: 'essay.pdf', resource_type: 'file', url: UPLOADED },
        submitted_at: new Date('2026-11-01T10:00:00'),
      }],
    })
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText(/Submissions are closed\. Your work above/)).toBeTruthy()
    expect(screen.getByText(/essay\.pdf/)).toBeTruthy()
    expect(screen.queryByText('Submit')).toBeNull()
    expect(screen.queryByText('Replace')).toBeNull()
  })

  it('offers no bin on a task that does not take submissions', async () => {
    serve({ task: { ...baseTask, accepts_submissions: false } })
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText('Label the cell')).toBeTruthy()
    expect(screen.queryByText('Hand in your work')).toBeNull()
    expect(screen.queryByText(/Submissions are closed/)).toBeNull()
  })

  it('replacing counts the re-submit, as the web does', async () => {
    serve({
      submissions: [{
        task_id: 'task-1', class_id: 'class-1', student_id: 'test-student', note: 'first',
        attachment: { title: 'old.pdf', resource_type: 'file', url: UPLOADED },
        submitted_at: new Date('2026-11-01T10:00:00'), resubmitted_count: 0,
      }],
    })
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Replace'))
    fireEvent.press(await screen.findByText('Paste a link'))
    fireEvent.changeText(await screen.findByPlaceholderText('https://…'), 'https://docs.example/v2')
    expect(await screen.findByDisplayValue('https://docs.example/v2')).toBeTruthy()
    fireEvent.press(screen.getByText('Submit replacement'))
    await waitFor(() => expect(firestore.setDoc).toHaveBeenCalled())
    expect(firestore.setDoc.mock.calls[0][1].resubmitted_count).toBe(1)
  })
})
