/**
 * Five-stage remediation on the phone (2026-12-09). The web showed Stage 1-5
 * with the stage's content and Mark Stage Complete; the app ignored
 * `progression_version` and drew the old single-quiz card, so a student on
 * mobile never saw the stages at all.
 */
import React from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react-native'
import { collection, getDocs, query } from 'firebase/firestore'
import { useRouter } from 'expo-router'
import { renderScreen } from '../../renderScreen'
import { api } from '../../../lib/api'
import StudentRemediationIndex from '../../../../app/student/remediation'

const ASSIGNMENT = {
  student_id: 'stu-1',
  class_id: 'cls-1',
  plan_id: 'plan-1',
  topic: 'Climate Change and the Global Energy Crisis',
  topic_id: 't3',
  progression_version: 1,
  guidance: 'OLD SINGLE-QUIZ GUIDANCE',
  guided_practice_quiz_id: 'q-guided',
  independent_practice_quiz_id: 'q-indep',
  recommended_quiz_id: 'q-reassess',
}

const STAGES = ['concept_review', 'worked_example', 'guided_practice', 'independent_practice', 'reassessment']

function progressAt(current: string, content: string | null) {
  const at = STAGES.indexOf(current)
  return {
    current_stage: current,
    content,
    stages: STAGES.map((id, i) => ({
      id,
      status: current === 'complete' || i < at ? 'complete' : i === at ? 'current' : 'locked',
    })),
  }
}

/** Firestore by collection name: the remediation, and nothing else. */
function seedFirestore() {
  jest.mocked(collection).mockImplementation(((_db: unknown, name: string) => ({ name })) as any)
  jest.mocked(query).mockImplementation(((ref: any) => ref) as any)
  jest.mocked(getDocs).mockImplementation((async (ref: any) => {
    const docs = ref?.name === 'remediations'
      ? [{ id: 'asg-1', data: () => ASSIGNMENT }]
      : []
    return { empty: docs.length === 0, docs, forEach: (fn: any) => docs.forEach(fn) }
  }) as any)
}

beforeEach(() => {
  jest.mocked(api).mockReset()
  globalThis.signedInAs({ id: 'stu-1', email: 'ana@example.test', role: 'student', first_name: 'Ana', last_name: 'R' })
  seedFirestore()
})

describe('five-stage remediation on mobile', () => {
  it('shows the five stages and the current stage content, not the old card', async () => {
    jest.mocked(api).mockImplementation((async (path: string) =>
      path.endsWith('/progress')
        ? progressAt('concept_review', 'Burning fossil fuels releases CO2.\n\n### Energy Transition Strategies\nUse solar and wind.')
        : {}) as any)

    await renderScreen(<StudentRemediationIndex />)

    await waitFor(() => expect(screen.getByText('Mark Stage Complete')).toBeTruthy())
    expect(screen.getByText('Stage 1')).toBeTruthy()
    expect(screen.getByText('Stage 5')).toBeTruthy()
    expect(screen.getAllByText('Concept Review').length).toBeGreaterThan(0)
    expect(screen.getByText('Reassessment')).toBeTruthy()
    expect(screen.getByText('Current')).toBeTruthy()
    expect(screen.getAllByText('Locked')).toHaveLength(4)
    expect(screen.getByText('Energy Transition Strategies')).toBeTruthy()
    expect(screen.getByText('Use solar and wind.')).toBeTruthy()
    expect(screen.queryByText('OLD SINGLE-QUIZ GUIDANCE')).toBeNull()
    expect(screen.queryByText('Take Test Mastery')).toBeNull()
    expect(api).toHaveBeenCalledWith('/api/remediations/asg-1/progress', { method: 'POST', body: {} })
  })

  it('Mark Stage Complete acknowledges the stage and reloads to the next one', async () => {
    let acknowledged = false
    jest.mocked(api).mockImplementation((async (path: string) => {
      if (path.endsWith('/acknowledge')) { acknowledged = true; return {} }
      if (path.endsWith('/progress')) {
        return acknowledged
          ? progressAt('worked_example', 'A worked example.')
          : progressAt('concept_review', 'Read this first.')
      }
      return {}
    }) as any)

    await renderScreen(<StudentRemediationIndex />)
    fireEvent.press(await screen.findByText('Mark Stage Complete'))

    await waitFor(() => expect(screen.getByText('A worked example.')).toBeTruthy())
    expect(api).toHaveBeenCalledWith('/api/remediations/asg-1/acknowledge', {
      method: 'POST', body: { stage: 'concept_review' },
    })
  })

  it('opens a stage assessment with the remediation context the server requires', async () => {
    jest.mocked(api).mockImplementation((async (path: string) => {
      if (path.endsWith('/progress')) return progressAt('guided_practice', 'Answer these.')
      if (path.endsWith('/assessment-content')) {
        return { quiz: { id: 'q-guided', title: 'Guided practice', status: 'published', attempts_allowed: 2, questions: [] } }
      }
      return {}
    }) as any)

    await renderScreen(<StudentRemediationIndex />)
    fireEvent.press(await screen.findByText('Start Assessment'))

    expect(api).toHaveBeenCalledWith('/api/remediations/assessment-content', {
      method: 'POST',
      body: { assignment_id: 'asg-1', stage: 'guided_practice', quiz_id: 'q-guided', class_id: 'cls-1' },
    })
    expect(useRouter().push).toHaveBeenCalledWith({
      pathname: '/student/quiz-player',
      params: { quizId: 'q-guided', classId: 'cls-1', assignmentId: 'asg-1', remediationStage: 'guided_practice' },
    })
  })

  it('says so when every stage is done', async () => {
    jest.mocked(api).mockImplementation((async () => progressAt('complete', null)) as any)
    await renderScreen(<StudentRemediationIndex />)
    await waitFor(() => expect(screen.getByText(/You completed all five learning stages/)).toBeTruthy())
    expect(screen.getAllByText('Complete')).toHaveLength(5)
  })

  it('tells the student when the progress could not be loaded', async () => {
    jest.mocked(api).mockRejectedValue(new Error('offline'))
    await renderScreen(<StudentRemediationIndex />)
    await waitFor(() => expect(screen.getByText(/Your stage progress could not be loaded/)).toBeTruthy())
  })
})
