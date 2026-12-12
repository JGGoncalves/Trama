import type { NoteCard, Reference, Section } from '../entities/types';

export interface SuggestedCardMatch {
  card: NoteCard;
  sharedConcepts: string[];
  score: number;
}

export function suggestRelatedNoteCards(
  target: NoteCard,
  allCards: NoteCard[],
  limit = 3
): SuggestedCardMatch[] {
  const targetConcepts = new Set(target.concepts);
  const targetWords = new Set(
    target.content
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length >= 5)
  );

  const scored: SuggestedCardMatch[] = [];
  for (const candidate of allCards) {
    if (candidate.id === target.id) continue;
    const sharedConcepts = candidate.concepts.filter((c) => targetConcepts.has(c));
    let wordOverlap = 0;
    for (const w of candidate.content.toLowerCase().split(/\W+/)) {
      if (w.length >= 5 && targetWords.has(w)) wordOverlap += 1;
    }

    const score = sharedConcepts.length * 3 + Math.min(wordOverlap, 3);
    if (score > 0) {
      scored.push({ card: candidate, sharedConcepts, score });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

export interface CoherenceFinding {
  severity: 'info' | 'warning';
  message: string;
}

export function checkSectionCoherence(
  section: Section,
  references: Reference[]
): CoherenceFinding[] {
  const findings: CoherenceFinding[] = [];
  const knownKeys = new Set(references.map((r) => r.citeKey.toLowerCase()));

  const markerRegex = /\[@([a-zA-Z0-9_-]+)(?:,\s*[^\]]+)?\]/g;
  let match: RegExpExecArray | null = markerRegex.exec(section.content);
  const citedKeysInText = new Set<string>();

  while (match !== null) {
    const key = (match[1] ?? '').toLowerCase();
    citedKeysInText.add(key);
    if (!knownKeys.has(key)) {
      findings.push({
        severity: 'warning',
        message: `Citation [@${match[1]}] does not match any reference in your library.`
      });
    }
    match = markerRegex.exec(section.content);
  }

  const paragraphs = section.content
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  let consecutiveQuotes = 0;
  for (const p of paragraphs) {
    if (p.startsWith('>')) {
      consecutiveQuotes += 1;
      if (consecutiveQuotes >= 2) {
        findings.push({
          severity: 'warning',
          message: 'Two or more consecutive block quotes lack authorial synthesis between them.'
        });
        break;
      }
    } else {
      consecutiveQuotes = 0;
    }
  }

  if (paragraphs.length > 0 && section.links.length === 0 && citedKeysInText.size === 0) {
    findings.push({
      severity: 'info',
      message: 'This section has drafted text without any linked notes or citations yet.'
    });
  }

  return findings;
}
