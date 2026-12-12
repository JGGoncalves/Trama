import type { ResearchProject } from '../../domain/entities/types';

export function createOpenAccessSampleProject(): ResearchProject {
  const now = '2026-12-11T17:00:00.000Z';

  return {
    schemaVersion: 1,
    id: 'proj_sample_attention_2017',
    title: 'Sample Research: Attention Is All You Need',
    description:
      'Open-access sample project demonstrating Library PDF download, Atomic Notes with observations, Knowledge Graph, and structured academic writing.',
    references: [
      {
        id: 'ref_vaswani_2017',
        citeKey: 'vaswani2017attention',
        title: 'Attention Is All You Need',
        authors: [
          'Ashish Vaswani',
          'Noam Shazeer',
          'Niki Parmar',
          'Jakob Uszkoreit',
          'Llion Jones',
          'Aidan N. Gomez',
          'Lukasz Kaiser',
          'Illia Polosukhin'
        ],
        year: 2017,
        type: 'artigo',
        identifier: 'arXiv:1706.03762',
        pdfUrl: 'https://arxiv.org/pdf/1706.03762.pdf',
        venue: 'Advances in Neural Information Processing Systems (NeurIPS)',
        abstract:
          'Proposes the Transformer, a network architecture based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.',
        notes: 'Open Access arXiv paper — direct PDF download supported.',
        tags: ['transformers', 'self-attention', 'deep learning', 'nlp'],
        createdAt: now,
        updatedAt: now
      }
    ],
    noteCards: [
      {
        id: 'card_vaswani_1',
        referenceId: 'ref_vaswani_2017',
        type: 'citacao_direta',
        content:
          'We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.',
        observation: 'Use in Introduction to frame the architectural shift away from RNNs.',
        location: 'p. 1',
        concepts: ['transformers', 'self-attention'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_vaswani_2',
        referenceId: 'ref_vaswani_2017',
        type: 'parafrase',
        content:
          'By replacing sequential recurrent layers with parallelizable self-attention, the Transformer significantly reduces training time while improving translation quality.',
        sourceQuote:
          'This inherently sequential nature precludes parallelization within training examples, which becomes critical at longer sequence lengths, as memory constraints limit batching across examples.',
        location: 'p. 2',
        concepts: ['self-attention', 'deep learning'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_vaswani_3',
        referenceId: 'ref_vaswani_2017',
        type: 'metodologia',
        content:
          'The model uses scaled dot-product attention with multi-head projections (h = 8 parallel attention layers) and sinusoidal positional encodings.',
        sourceQuote:
          'Multi-Head Attention consists of several attention layers running in parallel.',
        observation: 'Detail multi-head attention dimensions when describing the architecture.',
        location: 'p. 4',
        concepts: ['self-attention', 'transformers'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_vaswani_4',
        referenceId: 'ref_vaswani_2017',
        type: 'resultado_empirico',
        content:
          'The Transformer achieves 28.4 BLEU on the WMT 2014 English-to-German translation task, improving over existing best results by over 2 BLEU.',
        sourceQuote:
          'The Transformer achieves better BLEU scores than previous state-of-the-art models on the English-to-German and English-to-French newstest2014 tests at a fraction of the training cost.',
        location: 'p. 8',
        concepts: ['transformers', 'nlp'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_vaswani_5',
        referenceId: 'ref_vaswani_2017',
        type: 'contra_argumento',
        content:
          'Self-attention has O(n^2) complexity with respect to sequence length, which can become a memory bottleneck for very long sequences compared to recurrent models.',
        sourceQuote:
          'Maximum path lengths, per-layer complexity and minimum number of sequential operations for different layer types.',
        observation: 'Mention as a limitation in Discussion and future work.',
        location: 'p. 6',
        concepts: ['self-attention', 'deep learning'],
        createdAt: now,
        updatedAt: now
      }
    ],
    sections: [
      {
        id: 'sec_intro',
        title: 'Introduction',
        order: 0,
        content:
          'Sequence transduction models have historically relied on recurrent or convolutional neural networks. Addressing the sequential computation bottleneck, the Transformer architecture relies solely on attention mechanisms [@vaswani2017attention, p. 1].',
        links: [
          {
            id: 'link_vaswani_1',
            referenceId: 'ref_vaswani_2017',
            noteCardId: 'card_vaswani_1',
            insertedAt: now
          }
        ],
        updatedAt: now
      },
      {
        id: 'sec_lit',
        title: 'Literature Review',
        order: 1,
        content:
          'Prior recurrent architectures processed tokens sequentially, limiting parallelization within training examples. Replacing recurrence with parallelizable self-attention enables global dependencies to be modeled in constant path length [@vaswani2017attention, p. 2].',
        links: [
          {
            id: 'link_vaswani_2',
            referenceId: 'ref_vaswani_2017',
            noteCardId: 'card_vaswani_2',
            insertedAt: now
          }
        ],
        updatedAt: now
      },
      {
        id: 'sec_method',
        title: 'Methodology',
        order: 2,
        content:
          'The encoder-decoder stack employs scaled dot-product attention with eight parallel attention heads and sinusoidal positional encodings to inject sequence order [@vaswani2017attention, p. 4].',
        links: [
          {
            id: 'link_vaswani_3',
            referenceId: 'ref_vaswani_2017',
            noteCardId: 'card_vaswani_3',
            insertedAt: now
          }
        ],
        updatedAt: now
      },
      {
        id: 'sec_results',
        title: 'Results and Discussion',
        order: 3,
        content:
          'On the WMT 2014 English-to-German benchmark, the Transformer achieved 28.4 BLEU while requiring substantially less training compute [@vaswani2017attention, p. 8]. Nevertheless, quadratic attention complexity remains a trade-off for very long sequences [@vaswani2017attention, p. 6].',
        links: [
          {
            id: 'link_vaswani_4',
            referenceId: 'ref_vaswani_2017',
            noteCardId: 'card_vaswani_4',
            insertedAt: now
          },
          {
            id: 'link_vaswani_5',
            referenceId: 'ref_vaswani_2017',
            noteCardId: 'card_vaswani_5',
            insertedAt: now
          }
        ],
        updatedAt: now
      },
      {
        id: 'sec_conclusion',
        title: 'Conclusion',
        order: 4,
        content:
          'By demonstrating that attention alone suffices for state-of-the-art sequence modeling [@vaswani2017attention, p. 1], this work established the foundation for modern large-scale language architectures.',
        links: [
          {
            id: 'link_vaswani_6',
            referenceId: 'ref_vaswani_2017',
            noteCardId: 'card_vaswani_1',
            insertedAt: now
          }
        ],
        updatedAt: now
      }
    ],
    updatedAt: now
  };
}
