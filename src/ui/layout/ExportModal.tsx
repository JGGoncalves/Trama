import { useEffect, useState, type ChangeEvent } from 'react';
import { Download, FileText, FolderOpen, Printer, RotateCcw, Upload, X } from 'lucide-react';
import {
  compileDesktopLatexToPdf,
  getDesktopWorkspacePath,
  isTauriDesktop,
  openDesktopWorkspaceFolder
} from '../../data/adapters/desktopBridge';
import {
  CSL_STYLE_CATALOG,
  buildDocumentNumericOrder,
  exportReferencesToCslJson,
  extractCitedReferencesFromTexts,
  formatBibliographyList,
  formatMediaCaption,
  formatSectionHeading,
  getCslStyleMeta,
  getMediaListHeadings,
  renderTextWithCitationStyle,
  type CitationStyle
} from '../../domain/citation/citationFormatter';
import {
  extractMediaListsFromSections,
  parseMarkdownLatexBlocks
} from '../../domain/editor/markdownLatex';
import type { ResearchProject } from '../../domain/entities/types';
import { exportProjectToDocxBlob } from '../../domain/export/docxExporter';
import {
  TRAMA_ASSET_PREFIX,
  extractAssetUrisFromProjectTexts,
  readImageAssetBytes
} from '../../data/adapters/imageStorage';
import {
  exportNoteCardsToMarkdown,
  exportProjectToJson,
  exportProjectToLaTeX,
  exportProjectToMarkdown,
  exportReferencesToBibTeX
} from '../../domain/export/exporters';
import { buildZipBlob, type ZipEntryInput } from '../../domain/export/zipExporter';
import { exportReferencesToRis } from '../../domain/import/risImporter';
import { MarkdownLatexPreview } from '../editor/MarkdownLatexPreview';

interface ExportModalProps {
  project: ResearchProject;
  defaultCitationStyle?: CitationStyle;
  onClose: () => void;
  onImportJsonBackup: (rawJson: string) => Promise<void>;
  onResetToSeed: () => Promise<void>;
}

function triggerDownload(filename: string, content: string | Blob, mimeType: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExportModal({
  project,
  defaultCitationStyle = 'apa',
  onClose,
  onImportJsonBackup,
  onResetToSeed
}: ExportModalProps) {
  const [citationStyle, setCitationStyle] = useState<CitationStyle>(defaultCitationStyle);
  const [showPreview, setShowPreview] = useState(false);
  const [previewTab, setPreviewTab] = useState<'md' | 'bib' | 'json'>('md');
  const [docxBusy, setDocxBusy] = useState(false);
  const [latexBusy, setLatexBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workspacePath, setWorkspacePath] = useState<string | null>(null);
  const isDesktop = isTauriDesktop();

  useEffect(() => {
    if (isDesktop) {
      getDesktopWorkspacePath()
        .then((p) => setWorkspacePath(p))
        .catch(() => {});
    }
  }, [isDesktop]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const mdContent = exportProjectToMarkdown(project, citationStyle);
  const cardsMdContent = exportNoteCardsToMarkdown(project);
  const texContent = exportProjectToLaTeX(project, citationStyle);
  const bibContent = exportReferencesToBibTeX(project.references);
  const risContent = exportReferencesToRis(project.references);
  const cslJsonContent = exportReferencesToCslJson(project.references);
  const jsonContent = exportProjectToJson(project);
  const styleMeta = getCslStyleMeta(citationStyle);
  const orderedSections = [...project.sections].sort((a, b) => a.order - b.order);
  const allTexts = orderedSections.map((s) => s.content);
  const allLinkedIds = orderedSections.flatMap((s) => s.links.map((l) => l.referenceId));
  const docNumericOrder = buildDocumentNumericOrder(allTexts, project.references, allLinkedIds);
  const citedRefs = extractCitedReferencesFromTexts(
    allTexts,
    project.references,
    allLinkedIds
  );
  const formattedRefs = formatBibliographyList(citedRefs, citationStyle, docNumericOrder);
  const mediaLists = extractMediaListsFromSections(orderedSections);
  const mediaListHeadings = getMediaListHeadings(citationStyle);
  const sectionMediaOffsets = new Map<string, { figureOffset: number; tableOffset: number }>();
  let figOffset = 0;
  let tblOffset = 0;
  for (const sec of orderedSections) {
    sectionMediaOffsets.set(sec.id, { figureOffset: figOffset, tableOffset: tblOffset });
    for (const b of parseMarkdownLatexBlocks(sec.content)) {
      if (b.type === 'figure') figOffset += 1;
      else if (b.type === 'table') tblOffset += 1;
    }
  }

  const activeContent =
    previewTab === 'md' ? mdContent : previewTab === 'bib' ? bibContent : jsonContent;

  async function handleRestoreJson(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await onImportJsonBackup(text);
      setError(null);
      setStatus('JSON backup restored.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore JSON backup.');
    }
  }

  async function handleExportDocx() {
    setDocxBusy(true);
    try {
      const blob = await exportProjectToDocxBlob(project, citationStyle);
      triggerDownload(
        `trama-manuscript-${citationStyle}.docx`,
        blob,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      setStatus(`Word (.docx) exported in ${citationStyle.toUpperCase()} format.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate .docx.');
    } finally {
      setDocxBusy(false);
    }
  }

  async function handleExportZipBundle() {
    const encoder = new TextEncoder();
    const assetUris = extractAssetUrisFromProjectTexts(project.sections.map((s) => s.content));
    const rewriteAssets = (text: string) =>
      text.replace(new RegExp(`${TRAMA_ASSET_PREFIX}([a-zA-Z0-9_.-]+)`, 'g'), 'assets/$1');

    const entries: ZipEntryInput[] = [
      { name: 'trama-manuscript.md', data: encoder.encode(rewriteAssets(mdContent)) },
      { name: 'trama-manuscript.tex', data: encoder.encode(rewriteAssets(texContent)) },
      { name: 'trama-references.bib', data: encoder.encode(bibContent) },
      { name: 'trama-references.ris', data: encoder.encode(risContent) },
      { name: 'trama-references.csl.json', data: encoder.encode(cslJsonContent) },
      { name: 'trama-notes.md', data: encoder.encode(cardsMdContent) },
      { name: 'trama-project.json', data: encoder.encode(jsonContent) }
    ];

    for (const uri of assetUris) {
      const asset = await readImageAssetBytes(uri);
      if (asset) {
        entries.push({ name: `assets/${asset.fileName}`, data: asset.bytes });
      }
    }

    const zipBlob = buildZipBlob(entries);
    triggerDownload(`trama-bundle-${citationStyle}.zip`, zipBlob, 'application/zip');
    setStatus(`Portable bundle (.zip) exported with ${entries.length} file(s).`);
  }
  async function handleCompileLatexPdf() {
    setLatexBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await compileDesktopLatexToPdf(texContent, bibContent);
      if (!res) {
        setError('LaTeX compilation requires the Desktop app.');
      } else if (res.ok) {
        setStatus(res.message);
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compile LaTeX.');
    } finally {
      setLatexBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-panel stack" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>Export & Backup</h3>
          <button
            className="btn btn-sm btn-ghost"
            aria-label="Close export modal"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        {isDesktop && (
          <div
            className="card row"
            style={{ justifyContent: 'space-between', background: 'var(--bg-page)', padding: 10 }}
          >
            <div style={{ flex: 1 }}>
              <strong style={{ fontSize: 12.5 }}>Desktop Workspace (library / notes / editor)</strong>
              {workspacePath && <div className="topbar-meta mono">{workspacePath}</div>}
            </div>
            <button className="btn btn-sm" onClick={() => openDesktopWorkspaceFolder()}>
              <FolderOpen size={14} />
              Open Folder
            </button>
          </div>
        )}

        <div className="row">
          <select
            className="select"
            style={{ width: 135 }}
            value={citationStyle}
            onChange={(e) => setCitationStyle(e.target.value as CitationStyle)}
          >
            {CSL_STYLE_CATALOG.map((style) => (
              <option key={style.id} value={style.id}>
                {style.label}
              </option>
            ))}
          </select>
          <button className="btn btn-primary" disabled={docxBusy} onClick={handleExportDocx}>
            <FileText size={15} />
            {docxBusy ? 'Generating...' : 'Word (.docx)'}
          </button>
          <button
            className="btn"
            onClick={() => window.print()}
            title="Print or Save as PDF"
          >
            <Printer size={14} />
            PDF
          </button>
          <button
            className="btn"
            onClick={() => triggerDownload('trama-manuscript.md', mdContent, 'text/markdown')}
          >
            <Download size={14} />
            Markdown
          </button>
          <button
            className="btn"
            onClick={() => triggerDownload('trama-manuscript.tex', texContent, 'text/x-tex')}
          >
            <Download size={14} />
            LaTeX
          </button>
          <button
            className="btn"
            onClick={() => triggerDownload('trama-references.bib', bibContent, 'text/plain')}
          >
            <Download size={14} />
            BibTeX
          </button>
          <button
            className="btn"
            onClick={() =>
              triggerDownload('trama-references.csl.json', cslJsonContent, 'application/json')
            }
          >
            <Download size={14} />
            CSL-JSON
          </button>
          {isDesktop && (
            <button
              className="btn"
              disabled={latexBusy}
              onClick={handleCompileLatexPdf}
              title="Compile .tex + .bib using local tectonic / xelatex / pdflatex"
            >
              <FileText size={14} />
              {latexBusy ? 'Compiling...' : 'Compile LaTeX → PDF'}
            </button>
          )}
          <button
            className="btn"
            onClick={() => triggerDownload('trama-references.ris', risContent, 'text/plain')}
          >
            <Download size={14} />
            RIS
          </button>
          <button
            className="btn"
            onClick={handleExportZipBundle}
            title="Export manuscript, bibliography, notes, and embedded images in one .zip"
          >
            <Download size={14} />
            Bundle (.zip)
          </button>
          <button
            className="btn"
            onClick={() => triggerDownload('trama-notes.md', cardsMdContent, 'text/markdown')}
          >
            <Download size={14} />
            Notes (.md)
          </button>
        </div>

        <div>
          <button className="btn btn-sm btn-ghost" onClick={() => setShowPreview((v) => !v)}>
            {showPreview ? 'Hide raw preview' : 'Show raw preview'}
          </button>
        </div>

        {showPreview && (
          <div className="stack" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 6 }}>
              <button
                className={`btn btn-sm ${previewTab === 'md' ? 'btn-primary' : ''}`}
                onClick={() => setPreviewTab('md')}
              >
                Markdown
              </button>
              <button
                className={`btn btn-sm ${previewTab === 'bib' ? 'btn-primary' : ''}`}
                onClick={() => setPreviewTab('bib')}
              >
                BibTeX
              </button>
              <button
                className={`btn btn-sm ${previewTab === 'json' ? 'btn-primary' : ''}`}
                onClick={() => setPreviewTab('json')}
              >
                JSON
              </button>
            </div>
            <pre
              className="card mono"
              style={{
                maxHeight: 210,
                overflow: 'auto',
                margin: 0,
                background: 'var(--bg-page)',
                whiteSpace: 'pre-wrap'
              }}
            >
              {activeContent}
            </pre>
          </div>
        )}

        {status && <div className="alert alert-warning">{status}</div>}
        {error && <div className="alert alert-error">{error}</div>}

        <div
          className="row"
          style={{
            justifyContent: 'space-between',
            paddingTop: 10,
            borderTop: '1px solid var(--border)'
          }}
        >
          <div className="row">
            <button
              className="btn btn-sm"
              onClick={() => triggerDownload('trama-backup.json', jsonContent, 'application/json')}
            >
              <Download size={14} />
              Save JSON Backup
            </button>
            <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={14} />
              Restore JSON
              <input
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={handleRestoreJson}
              />
            </label>
          </div>
          <button
            className="btn btn-sm btn-danger"
            onClick={async () => {
              await onResetToSeed();
              setStatus('Workspace reset to sample data.');
            }}
          >
            <RotateCcw size={14} />
            Reset Sample Data
          </button>
        </div>
      </div>

      <div className="print-only-manuscript">
        <h1 style={{ textAlign: 'center', fontFamily: 'var(--font-serif)' }}>{project.title}</h1>
        {project.description && (
          <p style={{ textAlign: 'center', fontStyle: 'italic' }}>{project.description}</p>
        )}
        {orderedSections.map((sec) => {
          const offsets = sectionMediaOffsets.get(sec.id) ?? { figureOffset: 0, tableOffset: 0 };
          return (
            <section key={sec.id} style={{ marginTop: 18 }}>
              <h2
                style={{
                  fontFamily: 'var(--font-serif)',
                  textAlign: styleMeta.centeredLevel1 ? 'center' : 'left'
                }}
              >
                {formatSectionHeading(sec.title, sec.order, citationStyle)}
              </h2>
              <MarkdownLatexPreview
                text={renderTextWithCitationStyle(
                  sec.content,
                  project.references,
                  citationStyle,
                  new Map(docNumericOrder)
                )}
                citationStyle={citationStyle}
                figureOffset={offsets.figureOffset}
                tableOffset={offsets.tableOffset}
              />
            </section>
          );
        })}
        {mediaLists.figures.length > 0 && (
          <section style={{ marginTop: 22 }}>
            <h2
              style={{
                fontFamily: 'var(--font-serif)',
                textAlign: styleMeta.centeredLevel1 ? 'center' : 'left'
              }}
            >
              {mediaListHeadings.figures}
            </h2>
            {mediaLists.figures.map((fig) => (
              <p key={`p-lof-${fig.number}`} style={{ margin: '4px 0' }}>
                {
                  formatMediaCaption('figure', fig.number, fig.caption, fig.note, citationStyle)
                    .listEntry
                }{' '}
                ({fig.sectionTitle})
              </p>
            ))}
          </section>
        )}
        {mediaLists.tables.length > 0 && (
          <section style={{ marginTop: 22 }}>
            <h2
              style={{
                fontFamily: 'var(--font-serif)',
                textAlign: styleMeta.centeredLevel1 ? 'center' : 'left'
              }}
            >
              {mediaListHeadings.tables}
            </h2>
            {mediaLists.tables.map((tbl) => (
              <p key={`p-lot-${tbl.number}`} style={{ margin: '4px 0' }}>
                {
                  formatMediaCaption('table', tbl.number, tbl.caption, tbl.note, citationStyle)
                    .listEntry
                }{' '}
                ({tbl.sectionTitle})
              </p>
            ))}
          </section>
        )}
        {formattedRefs.length > 0 && (
          <section style={{ marginTop: 24 }}>
            <h2
              style={{
                fontFamily: 'var(--font-serif)',
                textAlign: styleMeta.centeredLevel1 ? 'center' : 'left'
              }}
            >
              {styleMeta.bibliographyHeading}
            </h2>
            {formattedRefs.map((entry, idx) => (
              <p key={idx} style={{ margin: '6px 0' }}>
                {entry}
              </p>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
