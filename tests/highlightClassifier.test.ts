import { describe, expect, it } from 'vitest';
import { classifyHighlightedText } from '../src/domain/assistant/highlightClassifier';

describe('Highlight classifier for PDF selections', () => {
  it('detects methodology excerpts', () => {
    const res = classifyHighlightedText(
      'Our analysis is based on 27 semistructured interviews with 11 key informants.'
    );
    expect(res.suggestedType).toBe('metodologia');
  });

  it('detects empirical findings excerpts', () => {
    const res = classifyHighlightedText(
      'Our findings reveal that external perspectives offset internal biases (Table 2).'
    );
    expect(res.suggestedType).toBe('resultado_empirico');
  });

  it('detects counter-arguments or limitations', () => {
    const res = classifyHighlightedText(
      'However, changing an individual psychology is costly and time-consuming.'
    );
    expect(res.suggestedType).toBe('contra_argumento');
  });

  it('defaults to direct quote for general literal excerpts', () => {
    const res = classifyHighlightedText(
      'NIHS is an individual attitude that disfavors external knowledge.'
    );
    expect(res.suggestedType).toBe('citacao_direta');
  });
});
