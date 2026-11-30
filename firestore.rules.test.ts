/**
 * Security Rules Verification Suite (Dirty Dozen Adversarial Payloads)
 * Designed for use with @firebase/rules-unit-testing against firestore.rules.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  actorUid: string | null;
  emailVerified: boolean;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Cross-user library read',
    actorUid: 'userB',
    emailVerified: true,
    operation: 'get',
    path: 'users/userA/library/curated_ashen_blade',
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Identity spoofing on library create',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/library/curated_ashen_blade',
    payload: { uid: 'userB', seriesId: 'curated_ashen_blade', sourceId: 'curated' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified email user profile write',
    actorUid: 'userA',
    emailVerified: false,
    operation: 'create',
    path: 'users/userA',
    payload: { uid: 'userA', defaultReadingMode: 'long_strip' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow ghost field injection',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA',
    payload: {
      uid: 'userA',
      defaultReadingMode: 'long_strip',
      defaultZoomFit: 'fit_width',
      dataSaver: false,
      notificationsEnabled: true,
      isAdmin: true,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Document ID poisoning',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/library/bad$id..traversal',
    payload: { uid: 'userA', seriesId: 'bad$id' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client-forged timestamp',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA',
    payload: {
      uid: 'userA',
      defaultReadingMode: 'long_strip',
      defaultZoomFit: 'fit_width',
      dataSaver: false,
      notificationsEnabled: true,
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Immutable seriesId mutation on update',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA/library/curated_ashen_blade',
    payload: { seriesId: 'hijacked_series' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Invalid enum value injection',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA/library/curated_ashen_blade',
    payload: { shelf: 'invalid_shelf_value' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Oversized genres list flood',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA/library/curated_ashen_blade',
    payload: { genres: Array.from({ length: 25 }, (_, i) => `g_${i}`) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized title denial-of-wallet',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/library/curated_ashen_blade',
    payload: { uid: 'userA', title: 'A'.repeat(2000) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Orphaned subcollection write without parent user doc',
    actorUid: 'newUserWithoutRoot',
    emailVerified: true,
    operation: 'create',
    path: 'users/newUserWithoutRoot/library/curated_ashen_blade',
    payload: { uid: 'newUserWithoutRoot', seriesId: 'curated_ashen_blade' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Blanket users collection enumeration',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'list',
    path: 'users',
    expectedOutcome: 'PERMISSION_DENIED',
  },
];
