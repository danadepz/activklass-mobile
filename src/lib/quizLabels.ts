/**
 * What kind of remediation quiz this is, for the student's quiz list -- or
 * null for an ordinary quiz.
 *
 * The teacher's scaffold tool (activklass-web scaffolds.jsx) titles these
 * "Remediation · <topic>" and, for a stage, " · Guided Practice" etc.; a
 * stage quiz may also carry remediation_stage. The stage field wins, then the
 * title's last part; a remediation quiz with neither is the single mastery
 * test (the web labels it the same way).
 */
const STAGE_LABEL: Record<string, string> = {
  guided_practice: 'Guided Practice',
  independent_practice: 'Independent Practice',
  reassessment: 'Reassessment',
  legacy: 'Mastery test',
};
const TITLE_LABELS = ['Guided Practice', 'Independent Practice', 'Reassessment'];

export function remediationLabel(quiz: { title?: unknown; remediation_stage?: unknown } | null | undefined): string | null {
  const stage = typeof quiz?.remediation_stage === 'string' ? STAGE_LABEL[quiz.remediation_stage] : undefined;
  if (stage) return stage;
  const title = typeof quiz?.title === 'string' ? quiz.title : '';
  if (!title.startsWith('Remediation ·')) return null;
  const last = title.split('·').pop()?.trim() ?? '';
  return TITLE_LABELS.includes(last) ? last : 'Mastery test';
}
