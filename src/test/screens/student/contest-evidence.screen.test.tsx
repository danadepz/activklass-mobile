/**
 * Score & attendance contests: file attachment (tester report, "not working").
 * Mobile had no picker at all and always filed excuse_url: null. Evidence
 * must land where storage.rules lets a student write -- ONE level under their
 * uid in contest_files/ or excuse_letters/ -- typed as a PDF, Word file or
 * image, and its URL must reach the contest document the teacher reads.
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
const UPLOADED = 'https://firebasestorage.googleapis.com/v0/b/demo/o/evidence?alt=media&token=t'
jest.mock('firebase/storage', () => ({
  ref: (...a: any[]) => mockStorageRef(...(a as [any, string])),
  uploadBytes: (...a: any[]) => (mockUploadBytes as any)(...a),
  getDownloadURL: jest.fn(async () => UPLOADED),
}))

import StudentClassDetail from '../../../../app/student/class/[classId]'

const firestore = require('firebase/firestore')
const CLASS_PATH = 'classes/class-1'
const ENTRY_PATH = 'gradebooks/class-1/entries/test-student'
const classSnap = { exists: () => true, id: 'class-1', data: () => ({ teacher_id: 'teacher-1', student_ids: ['test-student'] }) }
const entry = {
  mode: 'deped_k12',
  assessments: [{ id: 'asm-1', title: 'Quiz 3', component_id: 'ww', raw_score: 4, total_points: 10, status: 'graded' }],
}

function serve() {
  firestore.collection.mockImplementation((_db: any, ...segments: string[]) => ({ name: segments.join('/') }))
  firestore.query.mockImplementation((ref: any) => ref)
  firestore.doc.mockImplementation((_db: any, ...segments: string[]) => ({ path: segments.join('/') }))
  firestore.onSnapshot.mockImplementation((ref: any, next: any) => {
    if (ref?.path === CLASS_PATH) next(classSnap)
    if (ref?.path === ENTRY_PATH) next({ exists: () => true, data: () => entry })
    if (ref?.name === 'classes/class-1/attendance') {
      next({ docs: [{ id: '2026-11-03', data: () => ({ records: { 'test-student': { status: 'absent' } } }) }] })
    }
    if (ref?.name === 'announcements') next({ docs: [] })
    return () => {}
  })
}

const pick = (asset: any) => mockGetDocument.mockResolvedValue({ canceled: false, assets: [asset] })

beforeEach(() => {
  ;(globalThis as any).fetch = jest.fn(async () => ({ blob: async () => ({ size: 1000 }) }))
  mockGetDocument.mockReset()
  mockUploadBytes.mockClear()
  mockStorageRef.mockClear()
  firestore.setDoc.mockClear()
  serve()
})
afterEach(() => {
  ;(globalThis as any).__searchParams = {}
  firestore.collection.mockImplementation(() => ({}))
  firestore.doc.mockImplementation(() => ({}))
  firestore.query.mockImplementation(() => ({}))
  firestore.onSnapshot.mockImplementation(() => () => {})
})

async function openScoreContest() {
  ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'grades' }
  await renderScreen(<StudentClassDetail />)
  fireEvent.press(await screen.findByText('Contest'))
  await screen.findByText('Attach supporting evidence (optional)')
}

async function fileContest(reasonPlaceholder: string, submitLabel: string) {
  fireEvent.changeText(screen.getByPlaceholderText(reasonPlaceholder), 'My score was entered wrong.')
  expect(await screen.findByDisplayValue('My score was entered wrong.')).toBeTruthy()
  fireEvent.press(screen.getByText(submitLabel))
  await waitFor(() => expect(firestore.setDoc).toHaveBeenCalled())
  return firestore.setDoc.mock.calls[0]
}

describe('score contest evidence', () => {
  it('uploads into the student\'s own contest_files folder, one level deep, and files its URL', async () => {
    pick({ uri: 'file:///cache/answer sheet.pdf', name: 'answer sheet.pdf', mimeType: 'application/pdf', size: 5000 })
    await openScoreContest()
    fireEvent.press(screen.getByText('Attach supporting evidence (optional)'))
    expect(await screen.findByText(/answer sheet\.pdf/)).toBeTruthy()

    // contest_files/{classId}/{studentId}/{fileName} -- the only shape the rule matches.
    expect(mockStorageRef.mock.calls[0][1]).toMatch(/^contest_files\/class-1\/test-student\/\d+-answer-sheet\.pdf$/)
    expect((mockUploadBytes.mock.calls[0] as any[])[2]).toMatchObject({ contentType: 'application/pdf' })

    const [ref, row] = await fileContest('Justification details here...', 'Submit Contest')
    expect(ref.path).toBe('grade_contests/class-1_asm-1_test-student')
    expect(row.excuse_url).toBe(UPLOADED)
  })

  it('still files without evidence, with no URL', async () => {
    await openScoreContest()
    const [, row] = await fileContest('Justification details here...', 'Submit Contest')
    expect(row.excuse_url).toBeNull()
    expect(mockUploadBytes).not.toHaveBeenCalled()
  })

  it('refuses a file type the rules would refuse, before uploading', async () => {
    pick({ uri: 'file:///cache/stuff.zip', name: 'stuff.zip', mimeType: 'application/zip', size: 5000 })
    await openScoreContest()
    fireEvent.press(screen.getByText('Attach supporting evidence (optional)'))
    expect(await screen.findByText('Attach a PDF, a Word document or a photo.')).toBeTruthy()
    expect(mockUploadBytes).not.toHaveBeenCalled()
  })

  it('refuses a file of 10 MB or more, before uploading', async () => {
    pick({ uri: 'file:///cache/scan.pdf', name: 'scan.pdf', mimeType: 'application/pdf', size: 10 * 1024 * 1024 })
    await openScoreContest()
    fireEvent.press(screen.getByText('Attach supporting evidence (optional)'))
    expect(await screen.findByText(/too large/)).toBeTruthy()
    expect(mockUploadBytes).not.toHaveBeenCalled()
  })

  it('types a file the picker could not label from its extension, since the rule refuses untyped uploads', async () => {
    pick({ uri: 'file:///cache/letter.docx', name: 'letter.docx', mimeType: null, size: 5000 })
    await openScoreContest()
    fireEvent.press(screen.getByText('Attach supporting evidence (optional)'))
    expect(await screen.findByText(/letter\.docx/)).toBeTruthy()
    expect((mockUploadBytes.mock.calls[0] as any[])[2]).toMatchObject({
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    })
  })
})

describe('attendance contest evidence', () => {
  it('uploads an excuse letter into excuse_letters, one level deep, and files its URL', async () => {
    pick({ uri: 'file:///cache/medcert.jpg', name: 'medcert.jpg', mimeType: 'image/jpeg', size: 80000 })
    ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'attendance' }
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Contest'))
    fireEvent.press(await screen.findByText('Attach excuse document (optional)'))
    expect(await screen.findByText(/medcert\.jpg/)).toBeTruthy()
    expect(mockStorageRef.mock.calls[0][1]).toMatch(/^excuse_letters\/class-1\/test-student\/\d+-medcert\.jpg$/)

    const [ref, row] = await fileContest('Reason and any supporting detail...', 'File Contest')
    expect(ref.path).toBe('attendance_contests/class-1_2026-11-03_test-student')
    expect(row.excuse_url).toBe(UPLOADED)
  })
})
