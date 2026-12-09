import { describe, expect, it } from 'vitest';
import {
  assessmentView,
  attemptRemediationStage,
  contentBlocks,
  isProgressive,
  stageQuizId,
} from './remediationStages';

const ASSIGNMENT = {
  id: 'asg-1',
  class_id: 'cls-1',
  progression_version: 1,
  guided_practice_quiz_id: 'q-guided',
  independent_practice_quiz_id: 'q-indep',
  recommended_quiz_id: 'q-reassess',
};

const graded = (score: number, of: number, seconds: number, stage = 'guided_practice', assignment = 'asg-1') => ({
  status: 'graded',
  total_score: score,
  total_possible: of,
  submitted_at: { seconds },
  attempt_number: seconds,
  remediation_context: { assignment_id: assignment, stage },
});

describe('which assignments are five-stage', () => {
  it('only progression_version 1', () => {
    expect(isProgressive({ progression_version: 1 })).toBe(true);
    expect(isProgressive({ progression_version: null })).toBe(false);
    expect(isProgressive({})).toBe(false);
  });
});

describe('stageQuizId', () => {
  it('maps each assessment stage to its own quiz field', () => {
    expect(stageQuizId(ASSIGNMENT, 'guided_practice')).toBe('q-guided');
    expect(stageQuizId(ASSIGNMENT, 'independent_practice')).toBe('q-indep');
    expect(stageQuizId(ASSIGNMENT, 'reassessment')).toBe('q-reassess');
  });

  it('has no quiz for a reading stage or a missing field', () => {
    expect(stageQuizId(ASSIGNMENT, 'concept_review')).toBeNull();
    expect(stageQuizId({ id: 'x' }, 'guided_practice')).toBeNull();
  });
});

describe('attemptRemediationStage', () => {
  it('reads the stage wherever it was recorded', () => {
    expect(attemptRemediationStage({ remediation_context: { stage: 'reassessment' } })).toBe('reassessment');
    expect(attemptRemediationStage({ remediation_context_request: { stage: 'legacy' } })).toBe('legacy');
    expect(attemptRemediationStage({ remediation_stage: 'guided_practice' })).toBe('guided_practice');
    expect(attemptRemediationStage({ quiz_id: 'q' })).toBeNull();
  });
});

describe('assessmentView', () => {
  const quiz = { id: 'q-guided', status: 'published', attempts_allowed: 2 };

  it('offers Start before any attempt', () => {
    const view = assessmentView({ assignmentId: 'asg-1', stage: 'guided_practice', quiz, attempts: [], studentId: 's' });
    expect(view.canTake).toBe(true);
    expect(view.label).toBe('Start Assessment');
  });

  it('says the latest score is below the pass mark and offers Try Again', () => {
    const view = assessmentView({
      assignmentId: 'asg-1', stage: 'guided_practice', quiz, studentId: 's',
      attempts: [graded(6, 10, 1)],
    });
    expect(view.latestPercent).toBe(60);
    expect(view.belowPass).toBe(true);
    expect(view.label).toBe('Try Again');
    expect(view.canTake).toBe(true);
  });

  it('ignores attempts taken for another assignment or stage', () => {
    const view = assessmentView({
      assignmentId: 'asg-1', stage: 'guided_practice', quiz, studentId: 's',
      attempts: [graded(2, 10, 1, 'reassessment'), graded(2, 10, 2, 'guided_practice', 'asg-other')],
    });
    expect(view.latestPercent).toBeNull();
    expect(view.label).toBe('Start Assessment');
  });

  it('runs out of attempts', () => {
    const view = assessmentView({
      assignmentId: 'asg-1', stage: 'guided_practice', quiz, studentId: 's',
      attempts: [graded(5, 10, 1), graded(6, 10, 2)],
    });
    expect(view.canTake).toBe(false);
    expect(view.outOfAttempts).toBe(true);
  });

  it('is not available until the teacher publishes', () => {
    const view = assessmentView({
      assignmentId: 'asg-1', stage: 'guided_practice', quiz: undefined, attempts: [], studentId: 's',
    });
    expect(view.available).toBe(false);
    expect(view.canTake).toBe(false);
    expect(view.outOfAttempts).toBe(false);
  });

  it('waits for grading on a submitted attempt', () => {
    const view = assessmentView({
      assignmentId: 'asg-1', stage: 'guided_practice', quiz, studentId: 's',
      attempts: [{ ...graded(0, 10, 3), status: 'submitted' }],
    });
    expect(view.waitingForGrading).toBe(true);
    expect(view.latestPercent).toBeNull();
  });
});

describe('contentBlocks', () => {
  it('splits headings, paragraphs and bullets, and drops inline marks', () => {
    const blocks = contentBlocks(
      'The **energy crisis** and climate change\nare linked.\n\n### Fossil Fuel Reliance\nEvery kWh releases CO2.\n\n- Solar\n- Wind\n2. Hydro',
    );
    expect(blocks).toEqual([
      { kind: 'paragraph', text: 'The energy crisis and climate change are linked.' },
      { kind: 'heading', text: 'Fossil Fuel Reliance' },
      { kind: 'paragraph', text: 'Every kWh releases CO2.' },
      { kind: 'bullet', text: 'Solar', marker: '•' },
      { kind: 'bullet', text: 'Wind', marker: '•' },
      { kind: 'bullet', text: 'Hydro', marker: '2.' },
    ]);
  });

  it('is empty for no content', () => {
    expect(contentBlocks('')).toEqual([]);
    expect(contentBlocks(null)).toEqual([]);
  });
});
