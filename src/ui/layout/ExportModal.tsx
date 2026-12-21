import { useEffect, useState, type ChangeEvent } from 'react';
import { Download, FileText, FolderOpen, RotateCcw, Upload, X } from 'lucide-react';
import {
  compileDesktopTypstToPdf,
  formatDesktopBibliographyHayagriva,
  getDesktopPublishingEngines,
  getDesktopWorkspacePath,
  isTauriDesktop,
  openDesktopWorkspaceFolder,
  previewDesktopTypstPdf,
  printDesktopOrWebWindow,
  saveDesktopFileWithDialog,
  type PublishingEnginesStatus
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
  readImageAssetBytes,
  syncProjectImageAssetsToDesktop
} from '../../data/adapters/imageStorage';
import {
  exportNoteCardsToMarkdown,
  exportProjectToJson,
  exportProjectToLaTeX,
  exportProjectToMarkdown,
  exportProjectToTypst,
  exportReferencesToBibTeX,
  getLayoutDefaultsForTypstStyle,
  mapCitationStyleToTypstBibStyle,
  mapTypstBibStyleToCitationStyle
} from '../../domain/export/exporters';
import abntCslRaw from '../../../src-tauri/resources/abnt.csl?raw';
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

async function triggerDownload(
  filename: string,
  content: string | Blob,
  mimeType: string,
  onStatus?: (msg: string) => void,
  onError?: (msg: string) => void
): Promise<boolean> {
  if (isTauriDesktop()) {
    try {
      const savedPath = await saveDesktopFileWithDialog(filename, content);
      if (savedPath) {
        onStatus?.(`Saved to ${savedPath}`);
        return true;
      }
      onStatus?.('Save cancelled.');
      return false;
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to save file.');
      return false;
    }
  }
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  onStatus?.(`Exported ${filename}`);
  return true;
}

export function ExportModal({
  project,
  defaultCitationStyle = 'apa',
  onClose,
  onImportJsonBackup,
  onResetToSeed
}: ExportModalProps) {
  const [citationStyle, setCitationStyle] = useState<CitationStyle>(() =>
    mapTypstBibStyleToCitationStyle(project.documentConfig?.typstBibStyle, defaultCitationStyle)
  );
  const [styleOverriddenInModal, setStyleOverriddenInModal] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showMoreFormats, setShowMoreFormats] = useState(false);
  const [previewTab, setPreviewTab] = useState<'typ' | 'md' | 'bib' | 'json'>('typ');
  const [docxBusy, setDocxBusy] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workspacePath, setWorkspacePath] = useState<string | null>(null);
  const [engines, setEngines] = useState<PublishingEnginesStatus | null>(null);
  const isDesktop = isTauriDesktop();

  useEffect(() => {
    if (isDesktop) {
      getDesktopWorkspacePath()
        .then((p) => setWorkspacePath(p))
        .catch(() => {});
      getDesktopPublishingEngines()
        .then((e) => setEngines(e))
        .catch(() => {});
    }
  }, [isDesktop]);

  useEffect(() => {
    setCitationStyle(
      mapTypstBibStyleToCitationStyle(project.documentConfig?.typstBibStyle, defaultCitationStyle)
    );
    setStyleOverriddenInModal(false);
  }, [project.documentConfig?.typstBibStyle, defaultCitationStyle]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const effectiveTypstProject: ResearchProject = styleOverriddenInModal
    ? {
        ...project,
        documentConfig: {
          pageSize: 'a4',
          columns: 1,
          fontSizePt: 12,
          lineSpacing: 1.5,
          margins: 'standard',
          authors: [],
          ...project.documentConfig,
          ...getLayoutDefaultsForTypstStyle(mapCitationStyleToTypstBibStyle(citationStyle)),
          typstBibStyle: mapCitationStyleToTypstBibStyle(citationStyle)
        }
      }
    : project;

  const useCustomTypst = project.documentConfig?.typstMode === 'custom';
  const mdContent = exportProjectToMarkdown(effectiveTypstProject, citationStyle);
  const cardsMdContent = exportNoteCardsToMarkdown(effectiveTypstProject);
  const texContent = exportProjectToLaTeX(effectiveTypstProject, citationStyle);
  const typContent = exportProjectToTypst(effectiveTypstProject, citationStyle);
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
    previewTab === 'typ'
      ? typContent
      : previewTab === 'md'
        ? mdContent
        : previewTab === 'bib'
          ? bibContent
          : jsonContent;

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
    setError(null);
    setStatus(null);
    try {
      const blob = await exportProjectToDocxBlob(effectiveTypstProject, citationStyle);
      const saved = await triggerDownload(
        `trama-manuscript-${citationStyle}.docx`,
        blob,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        setStatus,
        setError
      );
      if (saved && !isTauriDesktop()) {
        setStatus(`Word (.docx) exported in ${citationStyle.toUpperCase()} format.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate .docx.');
    } finally {
      setDocxBusy(false);
    }
  }

  async function handleExportZipBundle() {
    setZipBusy(true);
    setError(null);
    setStatus(null);
    try {
      const encoder = new TextEncoder();
      const assetUris = extractAssetUrisFromProjectTexts(project.sections.map((s) => s.content));
      const rewriteAssets = (text: string) =>
        text.replace(new RegExp(`${TRAMA_ASSET_PREFIX}([a-zA-Z0-9_.-]+)`, 'g'), 'assets/$1');

      const entries: ZipEntryInput[] = [
        { name: 'trama-manuscript.typ', data: encoder.encode(typContent) },
        { name: 'trama-manuscript.md', data: encoder.encode(rewriteAssets(mdContent)) },
        { name: 'trama-manuscript.tex', data: encoder.encode(rewriteAssets(texContent)) },
        { name: 'trama-references.bib', data: encoder.encode(bibContent) },
        { name: 'abnt.csl', data: encoder.encode(abntCslRaw) },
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
      const saved = await triggerDownload(
        `trama-bundle-${citationStyle}.zip`,
        zipBlob,
        'application/zip',
        setStatus,
        setError
      );
      if (saved && !isTauriDesktop()) {
        setStatus(`Portable bundle (.zip) exported with ${entries.length} file(s).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate .zip bundle.');
    } finally {
      setZipBusy(false);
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
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: 12.5 }}>Desktop Workspace (library / notes / editor)</strong>
              {workspacePath && (
                <div
                  className="topbar-meta mono"
                  style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  title={workspacePath}
                >
                  {workspacePath}
                </div>
              )}
            </div>
            <button className="btn btn-sm" onClick={() => openDesktopWorkspaceFolder()}>
              <FolderOpen size={14} />
              Open Folder
            </button>
          </div>
        )}

        {(() => {
          const refKeys = new Set(project.references.map((r) => r.citeKey));
          const uncitedSections = project.sections.filter(
            (s) => s.links.length === 0 && !/\[@/.test(s.content)
          );
          const unresolvedKeys = new Set<string>();
          for (const sec of project.sections) {
            const matches = sec.content.matchAll(/\[@([a-zA-Z0-9_:-]+)/g);
            for (const m of matches) {
              const key = m[1];
              if (!key || /^(?:fig|tbl|eq):/i.test(key)) continue;
              if (!refKeys.has(key)) unresolvedKeys.add(key);
            }
          }
          const totalWords = project.sections.reduce(
            (acc, s) => acc + s.content.trim().split(/\s+/).filter(Boolean).length,
            0
          );
          let syntaxWarnings = 0;
          for (const sec of project.sections) {
            const stripped = sec.content.replace(/```[\s\S]*?```/g, '');
            const blockMathCount = (stripped.match(/\$\$/g) ?? []).length;
            if (blockMathCount % 2 !== 0) syntaxWarnings += 1;
            const withoutBlockMath = stripped.replace(/\$\$/g, '');
            const inlineMathCount = (withoutBlockMath.match(/(?<!\\)\$/g) ?? []).length;
            if (inlineMathCount % 2 !== 0) syntaxWarnings += 1;
            const openBraces = (stripped.match(/\{/g) ?? []).length;
            const closeBraces = (stripped.match(/\}/g) ?? []).length;
            if (openBraces !== closeBraces) syntaxWarnings += 1;
          }
          return (
            <div
              className="card stack"
              style={{ background: 'var(--bg-page)', padding: '10px 12px', gap: 6 }}
            >
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 12.5 }}>Submission Readiness</strong>
                <span className="topbar-meta">
                  {totalWords} words • {project.references.length} refs
                </span>
              </div>
              <div className="row" style={{ gap: 8, fontSize: 12 }}>
                <span
                  className={`badge ${uncitedSections.length === 0 ? 'badge-success' : 'badge-warning'}`}
                >
                  {uncitedSections.length === 0
                    ? 'All sections cited'
                    : `${uncitedSections.length} section(s) without citations`}
                </span>
                <span
                  className={`badge ${unresolvedKeys.size === 0 ? 'badge-success' : 'badge-danger'}`}
                >
                  {unresolvedKeys.size === 0
                    ? '0 broken @citeKeys'
                    : `${unresolvedKeys.size} unresolved @citeKey(s)`}
                </span>
                <span
                  className={`badge ${syntaxWarnings === 0 ? 'badge-success' : 'badge-warning'}`}
                >
                  {syntaxWarnings === 0
                    ? 'Math & braces OK'
                    : `${syntaxWarnings} math/brace warning(s)`}
                </span>
              </div>
            </div>
          );
        })()}

        <div className="row">
          <select
            className="select"
            style={{ width: 135 }}
            value={citationStyle}
            onChange={(e) => {
              setCitationStyle(e.target.value as CitationStyle);
              setStyleOverriddenInModal(true);
            }}
          >
            {CSL_STYLE_CATALOG.map((style) => (
              <option key={style.id} value={style.id}>
                {style.label}
              </option>
            ))}
          </select>
          <button
            className="btn btn-primary"
            onClick={async () => {
              setError(null);
              setStatus(null);
              if (isDesktop && engines?.typst) {
                try {
                  await syncProjectImageAssetsToDesktop(allTexts);
                  const res = await compileDesktopTypstToPdf(
                    typContent,
                    bibContent,
                    `trama-manuscript-${citationStyle}.pdf`,
                    useCustomTypst
                  );
                  if (res?.ok) setStatus(res.message);
                  else if (res) setError(res.message);
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                }
              } else {
                await printDesktopOrWebWindow();
              }
            }}
            title={
              isDesktop && engines?.typst
                ? 'Compile PDF via bundled Typst engine with exact Document Setup margins & CSL'
                : 'Print or Save as PDF'
            }
          >
            <FileText size={15} />
            PDF (Typst)
          </button>
          {isDesktop && engines?.typst && (
            <button
              className="btn"
              onClick={async () => {
                setError(null);
                setStatus(null);
                try {
                  await syncProjectImageAssetsToDesktop(allTexts);
                  const res = await previewDesktopTypstPdf(typContent, bibContent, useCustomTypst);
                  if (res?.ok) setStatus(res.message);
                  else if (res) setError(res.message);
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                }
              }}
              title="Compile and open Typst PDF preview in your system PDF viewer"
            >
              <FileText size={14} />
              {useCustomTypst ? 'Preview Custom Typst' : 'Preview Typst PDF'}
            </button>
          )}
          <button className="btn" disabled={docxBusy} onClick={handleExportDocx}>
            <FileText size={14} />
            {docxBusy ? 'Generating...' : 'Word (.docx)'}
          </button>
          <button
            className="btn"
            onClick={() => void triggerDownload('trama-manuscript.typ', typContent, 'text/plain', setStatus, setError)}
          >
            <Download size={14} />
            Typst (.typ)
          </button>
          <button
            className="btn"
            onClick={() => void triggerDownload('trama-manuscript.md', mdContent, 'text/markdown', setStatus, setError)}
          >
            <Download size={14} />
            Markdown (.md)
          </button>
        </div>

        <div>
          <p className="topbar-meta" style={{ margin: '0 0 8px' }}>
            Typst compiles from <span className="mono">editor/trama-references.bib</span>.{' '}
            <span className="mono">library/references.bib</span> is a conditional mirror — manual edits there are not read during compile.
          </p>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setShowMoreFormats((v) => !v)}
          >
            {showMoreFormats
              ? 'Hide extra formats'
              : 'More formats (BibTeX, LaTeX, RIS, Notes, Bundle .zip)'}
          </button>
          {showMoreFormats && (
            <div className="row" style={{ marginTop: 8, gap: 6 }}>
              <button
                className="btn btn-sm"
                onClick={() => void triggerDownload('trama-references.bib', bibContent, 'text/plain', setStatus, setError)}
              >
                <Download size={13} />
                BibTeX
              </button>
              {isDesktop && (
                <button
                  className="btn btn-sm"
                  title="Export bibliography in Hayagriva YAML (.yml) format (Typst native)"
                  onClick={async () => {
                    setError(null);
                    setStatus(null);
                    try {
                      const res = await formatDesktopBibliographyHayagriva(
                        bibContent,
                        project.documentConfig?.typstBibStyle || citationStyle,
                        []
                      );
                      if (res?.ok && res.yaml) {
                        await triggerDownload(
                          'trama-references.yml',
                          res.yaml,
                          'text/yaml',
                          setStatus,
                          setError
                        );
                      } else if (res) {
                        setError(res.message);
                      }
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                    }
                  }}
                >
                  <Download size={13} />
                  Hayagriva (.yml)
                </button>
              )}
              <button
                className="btn btn-sm"
                onClick={() => void triggerDownload('trama-manuscript.tex', texContent, 'text/x-tex', setStatus, setError)}
              >
                <Download size={13} />
                LaTeX (.tex)
              </button>
              <button
                className="btn btn-sm"
                onClick={() => void triggerDownload('trama-references.ris', risContent, 'text/plain', setStatus, setError)}
              >
                <Download size={13} />
                RIS
              </button>
              <button
                className="btn btn-sm"
                onClick={() =>
                  void triggerDownload('trama-references.csl.json', cslJsonContent, 'application/json', setStatus, setError)
                }
              >
                <Download size={13} />
                CSL-JSON
              </button>
              <button
                className="btn btn-sm"
                onClick={() => void triggerDownload('trama-notes.md', cardsMdContent, 'text/markdown', setStatus, setError)}
              >
                <Download size={13} />
                Notes (.md)
              </button>
              <button
                className="btn btn-sm"
                disabled={zipBusy}
                onClick={handleExportZipBundle}
                title="Export manuscript, bibliography, notes, and embedded images in one .zip"
              >
                <Download size={13} />
                {zipBusy ? 'Packing...' : 'Bundle (.zip)'}
              </button>
            </div>
          )}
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
                className={`btn btn-sm ${previewTab === 'typ' ? 'btn-primary' : ''}`}
                onClick={() => setPreviewTab('typ')}
              >
                Typst
              </button>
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
              onClick={() => void triggerDownload('trama-backup.json', jsonContent, 'application/json', setStatus, setError)}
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
          <div className="row" style={{ gap: 6 }}>
            {confirmReset ? (
              <>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={async () => {
                    setConfirmReset(false);
                    await onResetToSeed();
                    setStatus('Workspace reset to sample data.');
                  }}
                >
                  Confirm Reset
                </button>
                <button className="btn btn-sm" onClick={() => setConfirmReset(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button
                className="btn btn-sm btn-danger"
                onClick={() => setConfirmReset(true)}
              >
                <RotateCcw size={14} />
                Reset Sample Data
              </button>
            )}
          </div>
        </div>
      </div>

      {(() => {
        const cfg = effectiveTypstProject.documentConfig;
        const paddingCss =
          cfg?.margins === 'abnt'
            ? '30mm 20mm 20mm 30mm'
            : cfg?.margins === 'apa'
              ? '25.4mm'
              : cfg?.margins === 'ieee'
                ? '19mm 16mm'
                : cfg?.margins === 'compact'
                  ? '15mm'
                  : cfg?.margins === 'wide'
                    ? '35mm'
                    : '25mm';
        const fontCss =
          cfg?.fontFamily === 'sans'
            ? 'var(--font-sans)'
            : cfg?.fontFamily === 'palatino'
              ? '"Palatino Linotype", Palatino, Georgia, serif'
              : cfg?.fontFamily === 'garamond'
                ? 'Garamond, Georgia, serif'
                : '"Times New Roman", Georgia, serif';
        return (
          <div
            className="print-only-manuscript"
            style={{
              padding: paddingCss,
              fontFamily: fontCss,
              fontSize: `${cfg?.fontSizePt ?? 12}pt`,
              lineHeight: cfg?.lineSpacing ?? 1.5
            }}
          >
            <h1 style={{ textAlign: 'center', fontFamily: 'inherit' }}>{project.title}</h1>
            {cfg?.subtitle?.trim() && (
              <div style={{ textAlign: 'center', fontSize: '1.08em' }}>{cfg.subtitle}</div>
            )}
            {cfg && cfg.authors.length > 0 && (
              <div style={{ textAlign: 'center', fontSize: '0.92em', marginTop: 6 }}>
                {cfg.authors
                  .map(
                    (a) =>
                      `${a.name}${a.corresponding ? '*' : ''}${a.affiliation ? ` (${a.affiliation})` : ''}`
                  )
                  .join(' • ')}
              </div>
            )}
            {project.description && (
              <p style={{ textAlign: 'center', fontStyle: 'italic' }}>{project.description}</p>
            )}
            {cfg?.abstractText?.trim() && (
              <div style={{ marginTop: 12, marginBottom: 12, fontSize: '0.92em' }}>
                <strong>Abstract: </strong>
                {cfg.abstractText}
                {cfg.keywords?.trim() && (
                  <div style={{ marginTop: 4 }}>
                    <strong>Keywords: </strong>
                    {cfg.keywords}
                  </div>
                )}
              </div>
            )}
            <div style={{ columnCount: cfg?.columns ?? 1, columnGap: 24 }}>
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
            </div>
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
        );
      })()}
    </div>
  );
}
