export interface FuzzyMatchResult {
  matched: boolean;
  score: number;
  indices: number[];
}

export interface QuickOpenCandidate {
  id: string;
  filePath: string | null;
  title: string;
  fileName: string;
  relativePath: string;
  isOpenTab: boolean;
  isActiveTab: boolean;
  isDirty: boolean;
  recentIndex: number; // -1 if not in recentFiles, 0 = most recent
}

export interface ScoredQuickOpenItem {
  candidate: QuickOpenCandidate;
  score: number;
  titleIndices: number[];
  pathIndices: number[];
}

export type QuickOpenParsedQuery =
  | { mode: 'files'; query: string; lineNumber: number | null }
  | { mode: 'line'; lineNumber: number | null; raw: string }
  | { mode: 'heading'; query: string }
  | { mode: 'fulltext'; query: string };

const SEPARATORS = new Set(['/', '\\', '-', '_', '.', ' ']);

function isWordBoundary(target: string, index: number): number {
  if (index === 0) return 16;
  const prev = target[index - 1];
  if (SEPARATORS.has(prev)) return 14;
  const curr = target[index];
  if (prev >= 'a' && prev <= 'z' && curr >= 'A' && curr <= 'Z') return 10;
  return 0;
}

/**
 * Boundary-aware subsequence fuzzy matcher (VS Code Quick Open style).
 * Returns match status, relevance score, and matched character indices in `target`.
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatchResult {
  const qLen = query.length;
  const tLen = target.length;

  if (qLen === 0) {
    return { matched: true, score: 0, indices: [] };
  }
  if (qLen > tLen) {
    return { matched: false, score: -Infinity, indices: [] };
  }

  const qLower = query.toLowerCase();
  const tLower = target.toLowerCase();

  // Fast O(tLen) subsequence pre-check
  let qi = 0;
  for (let ti = 0; ti < tLen && qi < qLen; ti++) {
    if (tLower[ti] === qLower[qi]) qi++;
  }
  if (qi < qLen) {
    return { matched: false, score: -Infinity, indices: [] };
  }

  // DP tables:
  // M[i * tLen + j] = best score matching q[0..i] ending with q[i] at target[j]
  // D[i * tLen + j] = best score matching q[0..i] within target[0..j] (with gap penalty -1 per skipped char)
  const size = qLen * tLen;
  const M = new Float64Array(size).fill(-Infinity);
  const D = new Float64Array(size).fill(-Infinity);
  const prevMatchJ = new Int32Array(size).fill(-1);
  const bestDIndex = new Int32Array(size).fill(-1);

  const MATCH_BASE = 10;
  const BONUS_CONSECUTIVE = 12;
  const BONUS_EXACT_CASE = 2;

  for (let i = 0; i < qLen; i++) {
    const qCh = qLower[i];
    const qOrig = query[i];
    const rowOff = i * tLen;
    const prevRowOff = (i - 1) * tLen;

    for (let j = i; j < tLen; j++) {
      const idx = rowOff + j;
      if (tLower[j] === qCh) {
        const boundary = isWordBoundary(target, j);
        const exactCase = target[j] === qOrig ? BONUS_EXACT_CASE : 0;

        if (i === 0) {
          const startPenalty = j === 0 ? 0 : -0.4 * j;
          M[idx] = MATCH_BASE + boundary + exactCase + startPenalty;
          prevMatchJ[idx] = -1;
        } else {
          const consecScore = M[prevRowOff + (j - 1)];
          const gapScore = D[prevRowOff + (j - 1)];

          const fromConsec =
            consecScore > -Infinity
              ? consecScore + MATCH_BASE + BONUS_CONSECUTIVE + exactCase
              : -Infinity;
          const fromGap =
            gapScore > -Infinity
              ? gapScore + MATCH_BASE + boundary + exactCase
              : -Infinity;

          if (fromConsec >= fromGap && fromConsec > -Infinity) {
            M[idx] = fromConsec;
            prevMatchJ[idx] = j - 1;
          } else if (fromGap > -Infinity) {
            M[idx] = fromGap;
            prevMatchJ[idx] = bestDIndex[prevRowOff + (j - 1)];
          }
        }
      }

      const prevD = j > i ? D[idx - 1] - 1 : -Infinity;
      if (M[idx] >= prevD) {
        D[idx] = M[idx];
        bestDIndex[idx] = M[idx] > -Infinity ? j : -1;
      } else {
        D[idx] = prevD;
        bestDIndex[idx] = bestDIndex[idx - 1];
      }
    }
  }

  const lastRowOff = (qLen - 1) * tLen;
  let endJ = -1;
  let bestScore = -Infinity;
  for (let j = qLen - 1; j < tLen; j++) {
    const s = M[lastRowOff + j];
    if (s > bestScore) {
      bestScore = s;
      endJ = j;
    }
  }

  if (endJ === -1 || bestScore === -Infinity) {
    return { matched: false, score: -Infinity, indices: [] };
  }

  const indices = new Array<number>(qLen);
  let curJ = endJ;
  for (let i = qLen - 1; i >= 0; i--) {
    indices[i] = curJ;
    curJ = prevMatchJ[i * tLen + curJ];
  }

  // Slight preference for shorter targets on ties
  const finalScore = bestScore - tLen * 0.1;
  return { matched: true, score: finalScore, indices };
}

/**
 * Parses VS Code-style Quick Open input prefixes (`:`, `@`, `?`, and `file:42`).
 */
export function parseQuickOpenQuery(raw: string): QuickOpenParsedQuery {
  const trimmed = raw.trim();
  if (trimmed.startsWith(':')) {
    const numStr = trimmed.slice(1).trim();
    const parsed = /^\d+$/.test(numStr) ? Number(numStr) : NaN;
    return {
      mode: 'line',
      lineNumber: Number.isFinite(parsed) && parsed >= 1 ? parsed : null,
      raw: trimmed,
    };
  }
  if (trimmed.startsWith('@')) {
    return { mode: 'heading', query: trimmed.slice(1).trim() };
  }
  if (trimmed.startsWith('?')) {
    return { mode: 'fulltext', query: trimmed.slice(1).trim() };
  }

  // Trailing `:line` suffix on file queries (e.g., `architecture:42`)
  const lineSuffix = /^(.*?):(\d+)$/.exec(trimmed);
  if (lineSuffix) {
    const lineNum = Number(lineSuffix[2]);
    return {
      mode: 'files',
      query: lineSuffix[1].trim(),
      lineNumber: Number.isFinite(lineNum) && lineNum >= 1 ? lineNum : null,
    };
  }

  return { mode: 'files', query: trimmed, lineNumber: null };
}

function mergeSortedUnique(sets: number[][]): number[] {
  const seen = new Set<number>();
  for (const list of sets) {
    for (const idx of list) seen.add(idx);
  }
  return Array.from(seen).sort((a, b) => a - b);
}

/**
 * Ranks Quick Open file candidates using multi-token fuzzy matching and recency/open-tab boosts.
 */
export function rankQuickOpenFiles(
  candidates: QuickOpenCandidate[],
  query: string,
  limit = 60
): ScoredQuickOpenItem[] {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) {
    const ordered = [...candidates].sort((a, b) => {
      if (a.isActiveTab !== b.isActiveTab) return a.isActiveTab ? -1 : 1;
      if (a.isOpenTab !== b.isOpenTab) return a.isOpenTab ? -1 : 1;
      const aRecent = a.recentIndex >= 0 ? a.recentIndex : Number.MAX_SAFE_INTEGER;
      const bRecent = b.recentIndex >= 0 ? b.recentIndex : Number.MAX_SAFE_INTEGER;
      if (aRecent !== bRecent) return aRecent - bRecent;
      return a.title.localeCompare(b.title, 'zh-CN', { numeric: true });
    });
    return ordered.slice(0, limit).map((candidate) => ({
      candidate,
      score: 0,
      titleIndices: [],
      pathIndices: [],
    }));
  }

  const scored: ScoredQuickOpenItem[] = [];
  for (const candidate of candidates) {
    let totalScore = 0;
    let allMatched = true;
    const titleIndexSets: number[][] = [];
    const pathIndexSets: number[][] = [];

    for (const token of tokens) {
      const titleHit = fuzzyMatch(token, candidate.title);
      const pathHit = fuzzyMatch(token, candidate.relativePath);
      if (!titleHit.matched && !pathHit.matched) {
        allMatched = false;
        break;
      }
      const weightedTitleScore = titleHit.matched ? titleHit.score * 1.45 : -Infinity;
      const pathScore = pathHit.matched ? pathHit.score : -Infinity;

      if (weightedTitleScore >= pathScore) {
        totalScore += weightedTitleScore;
        titleIndexSets.push(titleHit.indices);
        // Also highlight path match if token also matches in path cleanly
        if (pathHit.matched) pathIndexSets.push(pathHit.indices);
      } else {
        totalScore += pathScore;
        pathIndexSets.push(pathHit.indices);
      }
    }

    if (!allMatched) continue;

    // Modest tie-breaker boosts for currently open & recently visited files
    if (candidate.isOpenTab) totalScore += 6;
    if (candidate.recentIndex >= 0) {
      totalScore += Math.max(1, 5 - candidate.recentIndex * 0.35);
    }

    scored.push({
      candidate,
      score: totalScore,
      titleIndices: mergeSortedUnique(titleIndexSets),
      pathIndices: mergeSortedUnique(pathIndexSets),
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.candidate.isOpenTab !== b.candidate.isOpenTab) return a.candidate.isOpenTab ? -1 : 1;
    return a.candidate.title.localeCompare(b.candidate.title, 'zh-CN', { numeric: true });
  });

  return scored.slice(0, limit);
}
