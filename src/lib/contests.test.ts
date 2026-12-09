import { describe, expect, it } from 'vitest';
import { ALREADY_CONTESTED, canContestScore, contestFilingError, contestLabel, contestsByItem } from './contests';

describe('contestsByItem', () => {
  const rows = [
    { id: '1', class_id: 'c1', assessment_id: 'a1', date: '2026-11-03', status: 'rejected' },
    { id: '2', class_id: 'c2', assessment_id: 'a1', status: 'pending' },
    { id: '3', class_id: 'c1', status: 'pending' },
  ];

  it('keys this class only, by the item field', () => {
    expect(Object.keys(contestsByItem(rows, 'c1', 'assessment_id'))).toEqual(['a1']);
    expect(contestsByItem(rows, 'c1', 'assessment_id').a1.id).toBe('1');
    expect(Object.keys(contestsByItem(rows, 'c1', 'date'))).toEqual(['2026-11-03']);
    expect(contestsByItem(rows, 'c3', 'assessment_id')).toEqual({});
  });
});

describe('contestLabel', () => {
  it('names each status, pending when unknown', () => {
    expect(contestLabel('rejected')).toBe('Contest rejected');
    expect(contestLabel('approved')).toBe('Contest approved');
    expect(contestLabel(undefined)).toBe('Contest pending');
  });
});

describe('canContestScore', () => {
  it('graded or missing only, as on the web', () => {
    expect(canContestScore({ status: 'graded' })).toBe(true);
    expect(canContestScore({ status: 'missing' })).toBe(true);
    expect(canContestScore({ status: 'excused' })).toBe(false);
    expect(canContestScore({})).toBe(false);
  });
});

describe('contestFilingError', () => {
  it('never shows the database wording for a refused write', () => {
    expect(contestFilingError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }, 'x'))
      .toBe(ALREADY_CONTESTED);
    expect(contestFilingError(new Error('Missing or insufficient permissions.'), 'x')).toBe(ALREADY_CONTESTED);
  });

  it('falls back for anything else', () => {
    expect(contestFilingError(new Error('Failed to fetch'), 'Check your connection.')).toBe('Check your connection.');
  });
});
