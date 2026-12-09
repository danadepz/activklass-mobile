import { describe, expect, it } from 'vitest';
import { remediationLabel } from './quizLabels';

describe('remediationLabel', () => {
  it('names the stage from remediation_stage', () => {
    expect(remediationLabel({ title: 'Anything', remediation_stage: 'reassessment' })).toBe('Reassessment');
    expect(remediationLabel({ title: 'Remediation · Cells', remediation_stage: 'legacy' })).toBe('Mastery test');
  });
  it('reads the stage from the scaffold title', () => {
    expect(remediationLabel({ title: 'Remediation · Cells · Guided Practice' })).toBe('Guided Practice');
    expect(remediationLabel({ title: 'Remediation · Cells · Independent Practice' })).toBe('Independent Practice');
  });
  it('a remediation quiz with no stage is the mastery test', () => {
    expect(remediationLabel({ title: 'Remediation · Cells' })).toBe('Mastery test');
  });
  it('an ordinary quiz gets no label, even if its topic says "Reassessment"', () => {
    expect(remediationLabel({ title: 'Unit 2 · Reassessment' })).toBeNull();
    expect(remediationLabel({ title: 'Atomic Models Quiz' })).toBeNull();
    expect(remediationLabel(null)).toBeNull();
  });
});
