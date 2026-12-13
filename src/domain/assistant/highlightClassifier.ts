import type { NoteCardType } from '../entities/types';

export interface HighlightClassification {
  suggestedType: NoteCardType;
  reason: string;
}

const METHODOLOGY_RE =
  /\b(method|methodology|sample|interview|interviews|case study|survey|data collection|protocol|metodologia|entrevista|amostra|estudo de caso|questionário|coleta de dados)\b/i;

const EMPIRICAL_RE =
  /\b(finding|findings|result|results|evidence|we found|our data|table \d|figure \d|statistically|achado|achados|resultado|resultados|evidência|evidências|constatamos|tabela \d|figura \d)\b/i;

const COUNTER_RE =
  /\b(limitation|limitations|however|contrary|contradicts|although|nevertheless|despite|caveat|drawback|limitação|limitações|entretanto|contudo|contradiz|apesar de)\b/i;

export function classifyHighlightedText(text: string): HighlightClassification {
  const clean = text.trim();

  if (COUNTER_RE.test(clean)) {
    return {
      suggestedType: 'contra_argumento',
      reason: 'Excerpt indicates a caveat, limitation, or counter-argument.'
    };
  }

  if (EMPIRICAL_RE.test(clean)) {
    return {
      suggestedType: 'resultado_empirico',
      reason: 'Excerpt reports empirical findings, evidence, or results.'
    };
  }

  if (METHODOLOGY_RE.test(clean)) {
    return {
      suggestedType: 'metodologia',
      reason: 'Excerpt describes methods, sampling, interviews, or data collection.'
    };
  }

  return {
    suggestedType: 'citacao_direta',
    reason: 'Verbatim excerpt selected directly from the PDF.'
  };
}
