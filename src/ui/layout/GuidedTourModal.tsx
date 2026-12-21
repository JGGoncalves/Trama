import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { TramaLogo } from './TramaLogo';

interface TourStep {
  title: string;
  description: string;
  items?: string[];
  tip?: string;
  targetLabel?: string;
  tab?: 'discover' | 'library' | 'reader' | 'notes' | 'graph' | 'editor';
}

const TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to Trama',
    description:
      'Trama is your local-first academic workspace: find papers, highlight PDFs, organize atomic notes, and compile ABNT or APA 7 PDFs via Typst.',
    items: [
      'Everything stays local in your workspace (or browser storage in web mode).',
      'We will walk through every screen and its main buttons.'
    ],
    tip: 'Use Back / Next to explore, or Skip anytime (and reopen from Settings → Guided Tour).'
  },
  {
    title: 'Discover',
    targetLabel: 'Discover',
    tab: 'discover',
    description: 'Find open-access papers across multiple academic databases before importing.',
    items: [
      'Search bar: supports free text, author:, doi:, and year:.',
      'Filters & Sort: narrow by OA / PDF only, year range, or citation count.',
      'Card Preview: click any result to read the abstract, open the article page, or import reference + PDF.'
    ],
    tip: 'Already imported papers show an "In Library" badge to prevent duplicates.'
  },
  {
    title: 'Library',
    targetLabel: 'Library',
    tab: 'library',
    description: 'Your curated bibliography and screening hub.',
    items: [
      'Import PDF: creates a reference directly from a local PDF file.',
      'New Reference: add a paper manually or inspect/edit BibTeX fields.',
      'Reading Status & Duplicate Merge: track To Read / Reading / Noted / Cited and merge duplicates cleanly.'
    ],
    tip: 'Every citation in your manuscript links straight back to a Library entry.'
  },
  {
    title: 'PDF Reader',
    targetLabel: 'reader',
    tab: 'reader',
    description: 'Read, highlight, and turn passages into atomic notes linked to exact pages.',
    items: [
      'Select text to highlight and save as Direct Quote, Paraphrase, or Analytical Note.',
      'Area tool (or hold Alt + drag): crop figures, tables, and equations.',
      'Zoom / Fit / Fullscreen: use Fit for narrow panes and Esc to exit Fullscreen.',
      'Bidirectional jump: click a highlight to focus its note, or click a note to jump to that page.'
    ],
    tip: 'Use + Append to combine two passages into one note separated by [...].'
  },
  {
    title: 'Notes & Synthesis Matrix',
    targetLabel: 'Notes',
    tab: 'notes',
    description: 'Organize atomic evidence before drafting your paper.',
    items: [
      'Note types: Direct Quote, Paraphrase, Analytical Note, Methodology, Empirical Finding, Counter-Argument.',
      'Filters: toggle Uncited only or Cited in paper to spot unused evidence.',
      'Synthesis Matrix: switch to table view to compare sources side-by-side and copy as Markdown.'
    ],
    tip: 'Add #concepts to connect notes automatically in the Knowledge Graph.'
  },
  {
    title: 'Knowledge Graph',
    targetLabel: 'Graph',
    tab: 'graph',
    description: 'See the structure of your research at a glance.',
    items: [
      'Nodes: References, Notes, Concepts, and Manuscript Sections.',
      'Research Gaps: spot under-connected concepts that need more evidence or citations.',
      'Click any node to inspect its links and jump straight to related notes.'
    ],
    tip: 'Great for checking whether every section has balanced evidence.'
  },
  {
    title: 'Editor — Layout & Modes',
    targetLabel: 'Editor',
    tab: 'editor',
    description: 'The writing workspace is split into Sections (left) and your active section (right).',
    items: [
      'Sections sidebar: create, reorder, rename, or open raw trama-custom.typ (Desktop).',
      'Document Setup: configure paper size, margins, font, spacing, authors, TOC, and ABNT / APA 7 style.',
      'Write / Split / Full Paper: focus on prose, view Live Preview side-by-side, or inspect the full manuscript.'
    ],
    tip: 'Typst compiles from editor/trama-references.bib; trama-custom.typ is protected against overwrites.'
  },
  {
    title: 'Editor — Toolbar & Citations',
    targetLabel: 'Editor',
    tab: 'editor',
    description: 'Use the formatting toolbar inside the Editor to insert structured academic elements:',
    items: [
      'Heading (H2–H5): inserts Typst-compatible headings.',
      'Cite button (or type [@): search references/notes and insert reference only or direct quote + reference.',
      'Math ($x$ / $$), Table, Figure (trama-asset://), Footnote ([^1]), and Page Break.',
      'Undo / Redo & Find/Replace: safe editing with automatic debounced saves.'
    ],
    tip: 'In APA 7, tables and figures automatically place bold labels + italic titles above.'
  },
  {
    title: 'Export & Backup',
    targetLabel: 'Export',
    description: 'Turn your draft into publication-ready files or safe backups.',
    items: [
      'Preview Typst PDF / Compile PDF (Desktop): generates exports/trama-typst-output.pdf.',
      'Word (.docx), Typst (.typ), Markdown (.md), LaTeX (.tex), BibTeX (.bib), Hayagriva (.yml), RIS, and Notes (.md).',
      'Backup JSON / Bundle (.zip): keep portable copies of your entire project.'
    ],
    tip: 'You are all set — click Finish to start researching!'
  }
];

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findSidebarTarget(label?: string): TargetRect | null {
  if (!label || typeof document === 'undefined') return null;
  const target = label.toLowerCase();
  const byAttr = document.querySelector(`.sidebar button[data-tour-id="${target}"]`);
  const buttons = Array.from(document.querySelectorAll('.sidebar button'));
  const match =
    byAttr ??
    buttons.find((btn) => (btn.textContent ?? '').trim().toLowerCase() === target) ??
    buttons.find((btn) => (btn.textContent ?? '').trim().toLowerCase().startsWith(target));
  if (!match) return null;
  const r = match.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

interface GuidedTourModalProps {
  onNavigate?: (tab: 'discover' | 'library' | 'reader' | 'notes' | 'graph' | 'editor') => void;
  onClose: () => void;
}

export function GuidedTourModal({ onNavigate, onClose }: GuidedTourModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const step = TOUR_STEPS[stepIndex]!;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  useEffect(() => {
    if (step.tab && onNavigate) {
      onNavigate(step.tab);
    }
    const update = () => setTargetRect(findSidebarTarget(step.targetLabel));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [step.tab, step.targetLabel, onNavigate]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const isAnchored = Boolean(targetRect);
  const cardTop = targetRect
    ? Math.max(16, Math.min(window.innerHeight - 460, targetRect.top - 12))
    : undefined;
  const cardLeft = targetRect
    ? Math.min(window.innerWidth - 380, targetRect.left + targetRect.width + 18)
    : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: isAnchored ? 'transparent' : 'rgba(12, 10, 8, 0.55)',
        backdropFilter: isAnchored ? undefined : 'blur(6px)',
        display: isAnchored ? 'block' : 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20
      }}
      onClick={onClose}
    >
      {targetRect && (
        <div
          style={{
            position: 'fixed',
            top: targetRect.top - 4,
            left: targetRect.left - 4,
            width: targetRect.width + 8,
            height: targetRect.height + 8,
            borderRadius: 10,
            border: '2px solid var(--accent)',
            boxShadow: '0 0 0 9999px rgba(12, 10, 8, 0.55)',
            pointerEvents: 'none',
            transition: 'all 0.18s ease'
          }}
        />
      )}

      <div
        className="modal-panel stack"
        style={
          isAnchored
            ? {
                position: 'fixed',
                top: cardTop,
                left: cardLeft,
                width: 'min(360px, calc(100vw - 32px))',
                maxHeight: 'calc(100vh - 32px)',
                overflowY: 'auto',
                gap: 12,
                padding: 18
              }
            : { width: 'min(480px, 100%)', gap: 14 }
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            {!step.targetLabel && <TramaLogo size={26} />}
            <span className="topbar-meta">
              Guided Tour · Step {stepIndex + 1} of {TOUR_STEPS.length}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onClose}
            aria-label="Skip tour"
          >
            <X size={15} />
          </button>
        </div>

        <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>{step.title}</h3>
        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          {step.description}
        </p>
        {step.items && step.items.length > 0 && (
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
              fontSize: 12.5,
              lineHeight: 1.45,
              color: 'var(--text-primary)'
            }}
          >
            {step.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
        {step.tip && (
          <div className="card topbar-meta" style={{ padding: '8px 12px' }}>
            <strong>Tip:</strong> {step.tip}
          </div>
        )}

        <div className="row" style={{ justifyContent: 'space-between', marginTop: 4 }}>
          <div className="row" style={{ gap: 5 }}>
            {TOUR_STEPS.map((s, idx) => (
              <span
                key={s.title}
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: idx === stepIndex ? 'var(--accent)' : 'var(--border-strong)'
                }}
              />
            ))}
          </div>

          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
              Skip
            </button>
            {!isFirst && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              >
                <ArrowLeft size={14} />
                Back
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => (isLast ? onClose() : setStepIndex((i) => i + 1))}
            >
              {isLast ? 'Finish' : 'Next'}
              {!isLast && <ArrowRight size={14} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
