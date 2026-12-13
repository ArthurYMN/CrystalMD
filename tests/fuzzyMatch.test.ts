import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fuzzyMatch,
  parseQuickOpenQuery,
  rankQuickOpenFiles,
  type QuickOpenCandidate,
} from '../src/renderer/src/utils/fuzzyMatch.js';

test('fuzzyMatch matches subsequences case-insensitively and returns optimal indices', () => {
  const res = fuzzyMatch('apg', 'docs/api-guide.md');
  assert.equal(res.matched, true);
  assert.deepEqual(res.indices, [5, 6, 9]);

  const miss = fuzzyMatch('xyz', 'docs/api-guide.md');
  assert.equal(miss.matched, false);
  assert.deepEqual(miss.indices, []);
});

test('fuzzyMatch ranks boundary and consecutive matches above scattered matches', () => {
  const boundaryHit = fuzzyMatch('apmd', 'docs/api-guide.md');
  const scatteredHit = fuzzyMatch('apmd', 'axpymzd.txt');
  assert.equal(boundaryHit.matched, true);
  assert.equal(scatteredHit.matched, true);
  assert.ok(boundaryHit.score > scatteredHit.score);

  const exactSegment = fuzzyMatch('api', 'docs/api-guide.md');
  const gappedSegment = fuzzyMatch('api', 'docs/axpxi-guide.md');
  assert.ok(exactSegment.score > gappedSegment.score);
});

test('fuzzyMatch supports CJK titles cleanly', () => {
  const hit = fuzzyMatch('架构设计', '01-系统架构设计说明');
  assert.equal(hit.matched, true);
  assert.deepEqual(hit.indices, [5, 6, 7, 8]);
});

test('parseQuickOpenQuery parses :, @, ?, and file:line prefixes', () => {
  assert.deepEqual(parseQuickOpenQuery(':42'), { mode: 'line', lineNumber: 42, raw: ':42' });
  assert.deepEqual(parseQuickOpenQuery(':'), { mode: 'line', lineNumber: null, raw: ':' });
  assert.deepEqual(parseQuickOpenQuery('@系统架构'), { mode: 'heading', query: '系统架构' });
  assert.deepEqual(parseQuickOpenQuery('?keyword'), { mode: 'fulltext', query: 'keyword' });
  assert.deepEqual(parseQuickOpenQuery('readme:18'), {
    mode: 'files',
    query: 'readme',
    lineNumber: 18,
  });
  assert.deepEqual(parseQuickOpenQuery('notes/arch'), {
    mode: 'files',
    query: 'notes/arch',
    lineNumber: null,
  });
});

test('rankQuickOpenFiles prioritizes open tabs and recent files on empty query and supports multi-token search', () => {
  const candidates: QuickOpenCandidate[] = [
    {
      id: '/ws/docs/zebra.md',
      filePath: '/ws/docs/zebra.md',
      title: 'zebra',
      fileName: 'zebra.md',
      relativePath: 'docs/zebra.md',
      isOpenTab: false,
      isActiveTab: false,
      isDirty: false,
      recentIndex: -1,
    },
    {
      id: '/ws/notes/recent-plan.md',
      filePath: '/ws/notes/recent-plan.md',
      title: 'recent-plan',
      fileName: 'recent-plan.md',
      relativePath: 'notes/recent-plan.md',
      isOpenTab: false,
      isActiveTab: false,
      isDirty: false,
      recentIndex: 0,
    },
    {
      id: '/ws/notes/open-other.md',
      filePath: '/ws/notes/open-other.md',
      title: 'open-other',
      fileName: 'open-other.md',
      relativePath: 'notes/open-other.md',
      isOpenTab: true,
      isActiveTab: false,
      isDirty: true,
      recentIndex: 2,
    },
    {
      id: '/ws/docs/active-api.md',
      filePath: '/ws/docs/active-api.md',
      title: 'active-api',
      fileName: 'active-api.md',
      relativePath: 'docs/active-api.md',
      isOpenTab: true,
      isActiveTab: true,
      isDirty: false,
      recentIndex: 1,
    },
  ];

  const emptyRanked = rankQuickOpenFiles(candidates, '');
  assert.deepEqual(
    emptyRanked.map((r) => r.candidate.title),
    ['active-api', 'open-other', 'recent-plan', 'zebra']
  );

  const multiToken = rankQuickOpenFiles(candidates, 'docs api');
  assert.equal(multiToken.length, 1);
  assert.equal(multiToken[0].candidate.title, 'active-api');
  assert.ok(multiToken[0].titleIndices.length > 0);
  assert.ok(multiToken[0].pathIndices.length > 0);
});
