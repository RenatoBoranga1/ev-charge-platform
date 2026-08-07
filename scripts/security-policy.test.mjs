import assert from 'node:assert/strict';
import test from 'node:test';

import { evaluateAudit, evaluateLicenses } from './security-policy.mjs';

const advisory = {
  id: 1,
  github_advisory_id: 'GHSA-example',
  module_name: 'example',
  severity: 'high',
  patched_versions: '>=2.0.0',
  findings: [{ paths: ['apps__admin-web>example'] }],
};

test('audit policy accepts only a current, path-scoped exception', () => {
  const result = evaluateAudit(
    { advisories: { 1: advisory } },
    {
      exceptions: [
        {
          advisoryId: 'GHSA-example',
          package: 'example',
          severity: 'high',
          allowedPaths: ['apps__admin-web>example'],
          expiresOn: '2026-09-07',
          owner: 'Platform Engineering',
        },
      ],
    },
    new Date('2026-08-07T12:00:00Z'),
  );

  assert.equal(result.accepted.length, 1);
  assert.equal(result.blocked.length, 0);
});

test('audit policy blocks expired and broadened exceptions', () => {
  const expired = evaluateAudit(
    { advisories: { 1: advisory } },
    {
      exceptions: [
        {
          advisoryId: 'GHSA-example',
          package: 'example',
          severity: 'high',
          allowedPaths: ['apps__admin-web>example'],
          expiresOn: '2026-08-01',
        },
      ],
    },
    new Date('2026-08-07T12:00:00Z'),
  );
  const broadened = evaluateAudit(
    {
      advisories: {
        1: { ...advisory, findings: [{ paths: ['apps__backend>example'] }] },
      },
    },
    {
      exceptions: [
        {
          advisoryId: 'GHSA-example',
          package: 'example',
          severity: 'high',
          allowedPaths: ['apps__admin-web>example'],
          expiresOn: '2026-09-07',
        },
      ],
    },
    new Date('2026-08-07T12:00:00Z'),
  );

  assert.equal(expired.blocked[0].reason, 'exception is invalid or expired');
  assert.equal(broadened.blocked[0].reason, 'dependency path is outside the approved scope');
});

test('audit policy always blocks unexcepted critical findings', () => {
  const result = evaluateAudit(
    { advisories: { 1: { ...advisory, severity: 'critical' } } },
    { exceptions: [] },
  );

  assert.equal(result.blocked.length, 1);
  assert.equal(result.blocked[0].reason, 'no approved exception');
});

test('license policy rejects unknown or denied expressions', () => {
  const result = evaluateLicenses(
    {
      MIT: [{ name: 'safe' }],
      'AGPL-3.0-only': [{ name: 'blocked' }],
      Custom: [{ name: 'unknown' }],
    },
    { allowed: ['MIT'], deniedFamilies: ['AGPL', 'SSPL'] },
  );

  assert.deepEqual(
    result.accepted.map(({ license }) => license),
    ['MIT'],
  );
  assert.equal(result.blocked[0].reason, 'explicitly denied license family');
  assert.equal(result.blocked[1].reason, 'license is not on the reviewed allowlist');
});
