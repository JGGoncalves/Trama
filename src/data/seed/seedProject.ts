import type { ResearchProject } from '../../domain/entities/types';

export function createSeedProject(): ResearchProject {
  const now = '2026-12-11T17:00:00.000Z';

  return {
    schemaVersion: 1,
    id: 'proj_trama_mvp',
    title: 'Knowledge Management and Structured Academic Writing',
    description:
      'Sample research project exploring how atomic notes, open innovation routines, and knowledge graphs reduce friction between critical reading and scholarly writing.',
    references: [
      {
        id: 'ref_chesbrough_2026',
        citeKey: 'chesbrough2026open',
        title: 'How to make open innovation work better? Leverage your competitors',
        authors: ['Henry Chesbrough', 'Sea Matilda Bez'],
        year: 2026,
        type: 'artigo',
        identifier: '10.37725/mgmt.2026.9967',
        pdfUrl: 'https://hal.science/hal-05543766v1/document',
        venue: 'M@n@gement, 29(1), 1–13',
        abstract:
          'Explores how corporations overcome Not Invented Here Syndrome (NIHS) in open innovation with start-ups through a three-step organizational routine (Refer, Monitor, Diffuse) involving competitors, based on an in-depth case study of Telefónica (Go Ignite and Alaian).',
        notes: 'Open Access article (HAL Id: hal-05543766v1).',
        tags: [
          'open innovation',
          'outside-in',
          'behavioral syndrome',
          'not invented here syndrome'
        ],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'ref_ahrens_2022',
        citeKey: 'ahrens2022smart',
        title: 'How to Take Smart Notes: One Simple Technique to Boost Writing, Learning and Thinking',
        authors: ['Sönke Ahrens'],
        year: 2022,
        type: 'livro',
        identifier: '978-3982438801',
        venue: 'Sönke Ahrens',
        abstract:
          'Introduces the Zettelkasten method applied to academic research and writing, emphasizing atomic notes and conceptual links.',
        notes: 'Foundational text for atomic note-taking.',
        tags: ['zettelkasten', 'atomic notes', 'academic writing'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'ref_eco_2015',
        citeKey: 'eco2015how',
        title: 'How to Write a Thesis',
        authors: ['Umberto Eco'],
        year: 2015,
        type: 'livro',
        identifier: '978-0262527132',
        venue: 'MIT Press',
        abstract:
          'Classic guide on topic scoping, systematic reading cards, and structuring thesis chapters.',
        tags: ['methodology', 'atomic notes', 'literature review'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'ref_silva_2024',
        citeKey: 'silva2024graphs',
        title: 'Personal knowledge graphs as support for graduate literature reviews',
        authors: ['Mariana Silva', 'Rafael Costa'],
        year: 2024,
        type: 'artigo',
        identifier: '10.1590/trama.2024.018',
        venue: 'Journal of Information Science',
        abstract:
          'Empirical study with 42 researchers analyzing how graph views surface orphan concepts and argumentative gaps.',
        tags: ['knowledge graph', 'literature review', 'academic ux'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'ref_nunes_2023',
        citeKey: 'nunes2023portability',
        title: 'Data sovereignty in scientific research: open formats and lock-in prevention',
        authors: ['Carlos Eduardo Nunes'],
        year: 2023,
        type: 'tese_dissertacao',
        identifier: 'https://repository.example.edu/handle/12345',
        venue: 'Federal University of Minas Gerais',
        abstract:
          'Discusses the role of open plain-text formats (Markdown, BibTeX, JSON) in preserving long-term research archives.',
        tags: ['portability', 'anti-lock-in', 'bibtex'],
        createdAt: now,
        updatedAt: now
      }
    ],
    noteCards: [
      {
        id: 'card_1',
        referenceId: 'ref_ahrens_2022',
        type: 'parafrase',
        content:
          'Writing does not begin on a blank page, but in the steady accumulation of contextually connected atomic notes.',
        location: 'ch. 2, p. 24',
        concepts: ['atomic notes', 'academic writing'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_2',
        referenceId: 'ref_ahrens_2022',
        type: 'nota_analitica',
        content:
          'Separating reference collection from idea elaboration prevents copying excerpts without critical digestion.',
        location: 'p. 58',
        concepts: ['atomic notes', 'zettelkasten'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_3',
        referenceId: 'ref_eco_2015',
        type: 'citacao_direta',
        content:
          'Reading cards exist to record with precision the exact location of every argument prior to final drafting.',
        location: 'p. 108',
        concepts: ['methodology', 'atomic notes'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_4',
        referenceId: 'ref_silva_2024',
        type: 'parafrase',
        content:
          'Researchers who visualize links between notes and sections spot orphan concepts lacking textual evidence much faster.',
        location: 'p. 12',
        concepts: ['knowledge graph', 'literature review'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_5',
        referenceId: 'ref_nunes_2023',
        type: 'nota_analitica',
        content:
          'Academic tools must guarantee full export in JSON, Markdown, and BibTeX to prevent platform lock-in.',
        location: 'sec. 4.1, p. 91',
        concepts: ['portability', 'anti-lock-in'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_chesbrough_1',
        referenceId: 'ref_chesbrough_2026',
        type: 'citacao_direta',
        content:
          'NIHS as a persistent decision-making error arising from an automatic rejection of external ideas or technology regardless of the material value that it may offer.',
        location: 'p. 2',
        concepts: ['not invented here syndrome', 'behavioral syndrome', 'open innovation'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_chesbrough_2',
        referenceId: 'ref_chesbrough_2026',
        type: 'parafrase',
        content:
          'Rather than trying to alter individual managers psychology, choice-architecture routines mitigate NIHS bias by supplying external signals of start-up value, use cases, and viability.',
        location: 'p. 3',
        concepts: ['not invented here syndrome', 'choice architecture', 'open innovation'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_chesbrough_3',
        referenceId: 'ref_chesbrough_2026',
        type: 'metodologia',
        content:
          'Revelatory single-case study at Telefónica (Wayra), comparing two competitor alliances (Go Ignite and Alaian) across 27 semistructured interviews between 2019 and 2025.',
        location: 'p. 4–5',
        concepts: ['case study', 'open innovation', 'telefonica'],
        createdAt: now,
        updatedAt: now
      },
      {
        id: 'card_chesbrough_4',
        referenceId: 'ref_chesbrough_2026',
        type: 'resultado_empirico',
        content:
          'The Refer–Monitor–Diffuse (RMD) routine exposes unused start-ups to competitors, tracks proofs of concept, and feeds validated signals back to internal business units, turning rivals into coopetitors.',
        location: 'p. 6',
        concepts: ['rmd routine', 'coopetition', 'open innovation'],
        createdAt: now,
        updatedAt: now
      }
    ],
    noteRelations: [
      {
        id: 'rel_chesbrough_1',
        sourceCardId: 'card_chesbrough_2',
        targetCardId: 'card_chesbrough_1',
        kind: 'aprofunda',
        createdAt: now
      },
      {
        id: 'rel_chesbrough_2',
        sourceCardId: 'card_chesbrough_4',
        targetCardId: 'card_chesbrough_2',
        kind: 'corrobora',
        createdAt: now
      }
    ],
    sections: [
      {
        id: 'sec_intro',
        title: 'Introduction',
        order: 0,
        content:
          'The transition from reading sources to scholarly drafting often suffers from fragmented notes [@ahrens2022smart, ch. 2, p. 24]. Furthermore, behavioral barriers in adopting external knowledge can trigger automatic rejection of promising ideas [@chesbrough2026open, p. 2].',
        links: [
          {
            id: 'link_1',
            referenceId: 'ref_ahrens_2022',
            noteCardId: 'card_1',
            insertedAt: now
          },
          {
            id: 'link_chesbrough_1',
            referenceId: 'ref_chesbrough_2026',
            noteCardId: 'card_chesbrough_1',
            insertedAt: now
          }
        ],
        updatedAt: now
      },
      {
        id: 'sec_revisao',
        title: 'Literature Review',
        order: 1,
        content:
          'Disciplined note-taking with exact page tracking [@eco2015how, p. 108] gains new power when paired with knowledge graphs that surface argumentative gaps [@silva2024graphs, p. 12]. From a choice-architecture perspective, supplying external validation signals reduces decision biases without extra cognitive effort [@chesbrough2026open, p. 3].',
        links: [
          {
            id: 'link_2',
            referenceId: 'ref_eco_2015',
            noteCardId: 'card_3',
            insertedAt: now
          },
          {
            id: 'link_3',
            referenceId: 'ref_silva_2024',
            noteCardId: 'card_4',
            insertedAt: now
          },
          {
            id: 'link_chesbrough_2',
            referenceId: 'ref_chesbrough_2026',
            noteCardId: 'card_chesbrough_2',
            insertedAt: now
          }
        ],
        updatedAt: now
      },
      {
        id: 'sec_metodologia',
        title: 'Methodology',
        order: 2,
        content:
          'As a methodological benchmark for a single-case study with internal replication across alliances and longitudinal semistructured interviews, we follow [@chesbrough2026open, p. 4–5].',
        links: [
          {
            id: 'link_chesbrough_3',
            referenceId: 'ref_chesbrough_2026',
            noteCardId: 'card_chesbrough_3',
            insertedAt: now
          }
        ],
        updatedAt: now
      },
      {
        id: 'sec_resultados',
        title: 'Results and Discussion',
        order: 3,
        content:
          'The three-step routine (Refer, Monitor, Diffuse) demonstrates how external competitor signals unlock internal knowledge adoption [@chesbrough2026open, p. 6].',
        links: [
          {
            id: 'link_chesbrough_4',
            referenceId: 'ref_chesbrough_2026',
            noteCardId: 'card_chesbrough_4',
            insertedAt: now
          }
        ],
        updatedAt: now
      },
      {
        id: 'sec_conclusao',
        title: 'Conclusion',
        order: 4,
        content: '',
        links: [],
        updatedAt: now
      }
    ],
    updatedAt: now
  };
}
