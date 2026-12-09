/**
 * A removed guardian can be let back in, and is told why they cannot connect
 * until then (2026-12-09, owner). Before this a revoked parent got "The code
 * may have expired or been revoked" and the student had no way to undo it.
 *
 * Mirrors activklass-web/src/lib/guardianReconnect.test.jsx for the student
 * half; the parent half (the message) is mobile-only. The rules half is in
 * activklass-web/src/lib/firestoreRules.test.js.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({
  docs: {} as Record<string, any>,
  listIds: [] as string[],
  listError: null as any,
  updates: [] as { path: string; data: any }[],
  sets: [] as { path: string; data: any }[],
  deletes: [] as string[],
  setDocError: null as any,
  uid: null as string | null,
}));

vi.mock('../config/firebase', () => ({
  auth: {
    get currentUser() {
      return fs.uid ? { uid: fs.uid } : null;
    },
  },
  db: {},
}));

vi.mock('firebase/firestore', () => ({
  Timestamp: class {},
  doc: (_db: unknown, col: string, id: string) => ({ path: `${col}/${id}` }),
  collection: () => ({}),
  query: () => ({}),
  where: () => ({}),
  getDoc: vi.fn(async (ref: { path: string }) => ({
    exists: () => ref.path in fs.docs,
    data: () => fs.docs[ref.path],
  })),
  getDocs: vi.fn(async () => {
    if (fs.listError) throw fs.listError;
    return { docs: fs.listIds.map((id) => ({ id, data: () => fs.docs[`guardian_links/${id}`] ?? {} })) };
  }),
  updateDoc: vi.fn(async (ref: { path: string }, data: any) => {
    fs.updates.push({ path: ref.path, data });
  }),
  setDoc: vi.fn(async (ref: { path: string }, data: any) => {
    if (fs.setDocError) throw fs.setDocError;
    fs.sets.push({ path: ref.path, data });
  }),
  deleteDoc: vi.fn(async (ref: { path: string }) => {
    fs.deletes.push(ref.path);
  }),
  arrayUnion: (v: unknown) => ({ op: 'union', v }),
  arrayRemove: (v: unknown) => ({ op: 'remove', v }),
  deleteField: () => ({ op: 'delete' }),
  serverTimestamp: () => ({ op: 'now' }),
}));

import {
  GuardianCodeError,
  allowGuardianReconnect,
  createGuardianLink,
  lookupGuardianCode,
  removedGuardiansFrom,
  revokeGuardianLink,
} from './guardianCodes';

const LINK = {
  student_uid: 'stu-1',
  guardian_uid: 'par-1',
  guardian_name: 'Rosa Dela Cruz',
  guardian_email: 'rosa@example.test',
  relationship_type: 'Mother',
  code: 'ABC234',
};

beforeEach(() => {
  fs.docs = {};
  fs.listIds = [];
  fs.listError = null;
  fs.updates = [];
  fs.sets = [];
  fs.deletes = [];
  fs.setDocError = null;
  fs.uid = null;
});

describe('the student side', () => {
  it('revoking records who was removed beside the uid, then deletes the link', async () => {
    fs.docs['guardian_links/L1'] = LINK;
    fs.docs['guardian_codes/ABC234'] = { student_uid: 'stu-1' };
    await revokeGuardianLink('L1');
    expect(fs.updates).toHaveLength(1);
    expect(fs.updates[0].path).toBe('guardian_codes/ABC234');
    expect(fs.updates[0].data.revoked_guardian_uids).toEqual({ op: 'union', v: 'par-1' });
    expect(fs.updates[0].data['revoked_guardians.par-1']).toMatchObject({
      name: 'Rosa Dela Cruz',
      relationship_type: 'Mother',
    });
    expect(fs.deletes).toEqual(['guardian_links/L1']);
  });

  it('records the block on the current code when the student rotated since', async () => {
    fs.docs['guardian_links/L1'] = LINK; // ABC234 no longer exists
    fs.listIds = ['XYZ789'];
    await revokeGuardianLink('L1');
    expect(fs.updates.map((u) => u.path)).toEqual(['guardian_codes/XYZ789']);
  });

  it('lists removed guardians newest first, nameless ones included', () => {
    const list = removedGuardiansFrom({
      revoked_guardian_uids: ['old', 'par-1'],
      revoked_guardians: { 'par-1': { name: 'Rosa', revoked_at: { seconds: 5 } } },
    });
    expect(list.map((r) => [r.uid, r.name])).toEqual([
      ['par-1', 'Rosa'],
      ['old', null],
    ]);
  });

  it('Allow to reconnect removes the uid and the name, nothing else', async () => {
    await allowGuardianReconnect('ABC234', 'par-1');
    expect(fs.updates).toEqual([
      {
        path: 'guardian_codes/ABC234',
        data: { revoked_guardian_uids: { op: 'remove', v: 'par-1' }, 'revoked_guardians.par-1': { op: 'delete' } },
      },
    ]);
  });
});

describe('the parent side: a removed guardian is told why', () => {
  const CODE_DOC = {
    student_uid: 'stu-1',
    student_name: 'Juan Dela Cruz',
    is_minor: false,
    revoked_guardian_uids: ['par-1'],
  };

  it('says so at the code screen, naming the student and how to get back in', async () => {
    fs.uid = 'par-1';
    fs.docs['guardian_codes/ABC234'] = CODE_DOC;
    const err = await lookupGuardianCode('ABC234').catch((e) => e);
    expect(err).toBeInstanceOf(GuardianCodeError);
    expect(err.code).toBe('removed');
    expect(err.message).toBe(
      'Juan Dela Cruz removed your access. Ask them to allow you to reconnect from their Profile, then enter their current code again.'
    );
  });

  it('points a minor\'s removed guardian at the teacher, not the child', async () => {
    fs.uid = 'par-1';
    fs.docs['guardian_codes/ABC234'] = { ...CODE_DOC, is_minor: true };
    const err = await lookupGuardianCode('ABC234').catch((e) => e);
    expect(err.code).toBe('removed');
    expect(err.message).toMatch(/removed by their school\. Contact their teacher/);
  });

  it('lets a different parent through the same code', async () => {
    fs.uid = 'par-2';
    fs.docs['guardian_codes/ABC234'] = CODE_DOC;
    await expect(lookupGuardianCode('ABC234')).resolves.toMatchObject({ student_uid: 'stu-1' });
  });

  it('names the block when the link write is refused after sign-up', async () => {
    fs.docs['guardian_codes/ABC234'] = CODE_DOC;
    fs.uid = 'par-1'; // signed up just now: the lookup ran before this account existed
    fs.setDocError = Object.assign(new Error('denied'), { code: 'permission-denied' });
    const codeDoc = {
      code: 'ABC234',
      student_uid: 'stu-1',
      student_name: 'Juan Dela Cruz',
      student_number: null,
      grade_level: null,
      is_minor: false,
    };
    const err = await createGuardianLink(codeDoc, { uid: 'par-1', name: 'Rosa', email: 'r@x.test' }).catch((e) => e);
    expect(err.code).toBe('removed');
    expect(err.message).toMatch(/^Juan Dela Cruz removed your access/);
  });
});
