/**
 * Files a teacher uploads to a module could not be seen on mobile. The web
 * Modules tab lists each sub-module's materials (topic.resources) and the
 * class tasks published under it with their attachments; the mobile tab drew
 * only titles and objectives and never read class_tasks at all.
 */
import React from 'react'
import { Linking } from 'react-native'
import { fireEvent, screen } from '@testing-library/react-native'
import { renderScreen } from '../../renderScreen'
import StudentClassDetail from '../../../../app/student/class/[classId]'

const firestore = require('firebase/firestore')

const CLASS_PATH = 'classes/class-1'
const SYLLABUS_PATH = 'classes/class-1/syllabus/current'
const classSnap = { exists: () => true, id: 'class-1', data: () => ({ teacher_id: 'teacher-1', student_ids: ['test-student'] }) }
const syllabus = {
  modules: [{
    id: 'm1',
    title: 'Cells',
    topics: [{
      id: 't1',
      title: 'Cell parts',
      learning_objectives: ['Name the organelles'],
      resources: [
        { id: 'r1', title: 'Cell diagram.pdf', resource_type: 'file', url: 'https://files.example/cell.pdf' },
        { id: 'r2', title: 'Cell video', resource_type: 'link', url: 'https://video.example/cells' },
        { id: 'r3', title: 'Reading notes', resource_type: 'rich_text', content_markdown: '# Notes\nThe **nucleus** holds DNA.' },
        { id: 'r4', title: 'Old handout', resource_type: 'file', url: null },
      ],
    }],
  }],
}
const task = {
  id: 'task-1', class_id: 'class-1', status: 'published', topic_id: 't1', kind: 'assignment',
  title: 'Label the cell', points: 10, instructions_markdown: 'Use the template.',
  attachments: [{ title: 'Template.docx', resource_type: 'file', url: 'https://files.example/template.docx' }],
}

beforeEach(() => {
  ;(globalThis as any).__searchParams = { classId: 'class-1', tab: 'syllabus' }
  firestore.collection.mockImplementation((_db: any, name: string) => ({ name }))
  firestore.query.mockImplementation((ref: any) => ref)
  firestore.doc.mockImplementation((_db: any, ...segments: string[]) => ({ path: segments.join('/') }))
  firestore.onSnapshot.mockImplementation((ref: any, next: any) => {
    if (ref?.path === CLASS_PATH) next(classSnap)
    if (ref?.path === SYLLABUS_PATH) next({ exists: () => true, data: () => syllabus })
    if (ref?.name === 'class_tasks') next({ docs: [{ id: task.id, data: () => task }] })
    if (ref?.name === 'announcements') next({ docs: [] })
    return () => {}
  })
})
afterEach(() => {
  ;(globalThis as any).__searchParams = {}
  firestore.collection.mockImplementation(() => ({}))
  firestore.doc.mockImplementation(() => ({}))
  firestore.query.mockImplementation(() => ({}))
  firestore.onSnapshot.mockImplementation(() => () => {})
  jest.restoreAllMocks()
})

describe('student Modules tab: uploaded files', () => {
  it('lists the sub-module materials and opens a file from its stored URL', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true)
    await renderScreen(<StudentClassDetail />)

    expect(await screen.findByText('Cell diagram.pdf')).toBeTruthy()
    expect(screen.getByText('Cell video')).toBeTruthy()
    expect(screen.getByText('Reading notes')).toBeTruthy()

    fireEvent.press(screen.getByText('Cell diagram.pdf'))
    expect(open).toHaveBeenCalledWith('https://files.example/cell.pdf')
  })

  it('says why a file with nothing uploaded cannot be opened', async () => {
    await renderScreen(<StudentClassDetail />)
    expect(await screen.findByText('Old handout')).toBeTruthy()
    expect(screen.getByText(/never uploaded/)).toBeTruthy()
  })

  it('opens a study note in the app, markup stripped', async () => {
    await renderScreen(<StudentClassDetail />)
    fireEvent.press(await screen.findByText('Reading notes'))
    expect(await screen.findByText(/The nucleus holds DNA\./)).toBeTruthy()
  })

  it('shows a published task under its sub-module with its attachment', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true)
    await renderScreen(<StudentClassDetail />)

    expect(await screen.findByText('Label the cell')).toBeTruthy()
    expect(screen.getByText('Assignment · 10 pts')).toBeTruthy()
    fireEvent.press(screen.getByText('Template.docx'))
    expect(open).toHaveBeenCalledWith('https://files.example/template.docx')
  })

  it('reads only published tasks for this class', async () => {
    await renderScreen(<StudentClassDetail />)
    await screen.findByText('Label the cell')
    expect(firestore.where).toHaveBeenCalledWith('class_id', '==', 'class-1')
    expect(firestore.where).toHaveBeenCalledWith('status', '==', 'published')
  })
})
