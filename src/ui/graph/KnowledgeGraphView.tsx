import { useMemo, useState } from 'react';
import { FilePlus2, GitCompareArrows } from 'lucide-react';
import type {
  GraphNode,
  GraphNodeKind,
  NoteRelationKind,
  ResearchProject
} from '../../domain/entities/types';
import {
  buildKnowledgeGraph,
  findResearchGaps,
  getConnectedNodeIds
} from '../../domain/graph/graph';

interface KnowledgeGraphViewProps {
  project: ResearchProject;
  onAddNoteRelation: (
    sourceCardId: string,
    targetCardId: string,
    kind: NoteRelationKind
  ) => Promise<void>;
  onCreateSectionFromGraph: (title: string, selectedCardIds: string[]) => Promise<void>;
  onInsertNotesIntoSection?: (sectionId: string, cardIds: string[]) => Promise<void>;
}

type GapFilterKind =
  | 'uncited_notes'
  | 'empty_sections'
  | 'single_ref_sections'
  | 'unannotated_refs'
  | 'quotes_missing_location'
  | 'underutilized_concepts';

interface PositionedNode extends GraphNode {
  x: number;
  y: number;
}

const NODE_COLORS: Record<GraphNodeKind, { fill: string; stroke: string; label: string }> = {
  reference: { fill: '#f7ead7', stroke: '#c97a1e', label: 'Reference' },
  note_card: { fill: '#e6f4ec', stroke: '#2d8659', label: 'Note' },
  concept: { fill: '#efeaf8', stroke: '#7459b8', label: 'Concept' },
  section: { fill: '#e7f0fb', stroke: '#3570b8', label: 'Section' }
};

function layoutNodes(nodes: GraphNode[], width: number, height: number): PositionedNode[] {
  const groups: Record<GraphNodeKind, GraphNode[]> = {
    reference: [],
    note_card: [],
    concept: [],
    section: []
  };

  for (const n of nodes) groups[n.kind].push(n);

  const cx = width / 2;
  const cy = height / 2;

  const placeRing = (
    items: GraphNode[],
    radiusX: number,
    radiusY: number,
    phase = 0
  ): PositionedNode[] => {
    if (items.length === 0) return [];
    return items.map((node, i) => {
      const angle = phase + (2 * Math.PI * i) / items.length;
      return {
        ...node,
        x: cx + Math.cos(angle) * radiusX,
        y: cy + Math.sin(angle) * radiusY
      };
    });
  };

  return [
    ...placeRing(groups.reference, 100, 75, 0.2),
    ...placeRing(groups.note_card, 205, 140, 0.5),
    ...placeRing(groups.concept, 305, 185, 0.1),
    ...placeRing(groups.section, 335, 205, 0.9)
  ];
}

export function KnowledgeGraphView({
  project,
  onAddNoteRelation,
  onCreateSectionFromGraph,
  onInsertNotesIntoSection
}: KnowledgeGraphViewProps) {
  const [conceptFilter, setConceptFilter] = useState('');
  const [sectionFilter, setSectionFilter] = useState('');
  const [includeSections, setIncludeSections] = useState(true);
  const [showAllLabels, setShowAllLabels] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeGapFilter, setActiveGapFilter] = useState<GapFilterKind | null>(null);
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [outlineTitle, setOutlineTitle] = useState('');

  const [relationTargetId, setRelationTargetId] = useState('');
  const [relationKind, setRelationKind] = useState<NoteRelationKind>('corrobora');

  const allConcepts = useMemo(() => {
    const set = new Set<string>();
    for (const ref of project.references) ref.tags.forEach((t) => set.add(t));
    for (const card of project.noteCards) card.concepts.forEach((c) => set.add(c));
    return Array.from(set).sort();
  }, [project]);

  const graph = useMemo(
    () =>
      buildKnowledgeGraph(project, {
        concept: conceptFilter || null,
        sectionId: sectionFilter || null,
        includeSections
      }),
    [project, conceptFilter, sectionFilter, includeSections]
  );

  const positioned = useMemo(() => layoutNodes(graph.nodes, 820, 540), [graph.nodes]);
  const posById = useMemo(() => new Map(positioned.map((n) => [n.id, n])), [positioned]);

  const selectedNode = selectedNodeId ? posById.get(selectedNodeId) ?? null : null;
  const effectiveSelectedNodeId = selectedNode ? selectedNode.id : null;
  const gaps = useMemo(() => findResearchGaps(project), [project]);

  const gapHighlightIds = useMemo(() => {
    if (!activeGapFilter) return null;
    const set = new Set<string>();
    if (activeGapFilter === 'uncited_notes') {
      for (const id of gaps.unusedNoteCards) set.add(id);
    } else if (activeGapFilter === 'empty_sections') {
      for (const id of gaps.sectionsWithoutCitations) set.add(id);
    } else if (activeGapFilter === 'single_ref_sections') {
      for (const id of gaps.singleReferenceSections) set.add(id);
    } else if (activeGapFilter === 'unannotated_refs') {
      for (const id of gaps.referencesWithoutNotes) set.add(id);
    } else if (activeGapFilter === 'quotes_missing_location') {
      for (const id of gaps.directQuotesMissingLocation) set.add(id);
    } else if (activeGapFilter === 'underutilized_concepts') {
      for (const concept of gaps.underutilizedConcepts) set.add(`concept:${concept}`);
    }
    return set;
  }, [activeGapFilter, gaps]);

  const highlightedIds = useMemo(() => {
    if (effectiveSelectedNodeId) return getConnectedNodeIds(graph, effectiveSelectedNodeId);
    return gapHighlightIds;
  }, [graph, effectiveSelectedNodeId, gapHighlightIds]);

  const groupedNeighbors = useMemo(() => {
    if (!selectedNode) return null;
    const neighborIds = new Set<string>();
    for (const e of graph.edges) {
      if (e.source === selectedNode.id) neighborIds.add(e.target);
      else if (e.target === selectedNode.id) neighborIds.add(e.source);
    }
    const groups: Record<GraphNodeKind, GraphNode[]> = {
      reference: [],
      note_card: [],
      concept: [],
      section: []
    };
    for (const node of graph.nodes) {
      if (neighborIds.has(node.id)) groups[node.kind].push(node);
    }
    return groups;
  }, [graph, selectedNode]);

  const suggestedConcepts = useMemo(() => {
    if (!selectedNode) return [];
    const tokens = selectedNode.label.toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
    if (tokens.length === 0) return [];
    return graph.nodes
      .filter(
        (n) =>
          n.id !== selectedNode.id &&
          (n.kind === 'concept' || n.kind === 'note_card') &&
          tokens.some((t) => n.label.toLowerCase().includes(t))
      )
      .slice(0, 4);
  }, [graph.nodes, selectedNode]);

  function toggleCardSelection(cardId: string) {
    setSelectedCardIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId]
    );
  }

  async function handleSendToSection() {
    if (selectedCardIds.length === 0) return;
    await onCreateSectionFromGraph(
      outlineTitle.trim() || 'Graph Outline',
      selectedCardIds
    );
    setSelectedCardIds([]);
    setOutlineTitle('');
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontFamily: 'var(--font-serif)' }}>Knowledge Graph</h2>
          <span className="topbar-meta">
            {graph.nodes.length} nodes • {graph.edges.length} connections
          </span>
        </div>

        <div className="row">
          <select
            className="select"
            style={{ width: 185 }}
            value={conceptFilter}
            onChange={(e) => {
              setConceptFilter(e.target.value);
              setSelectedNodeId(null);
            }}
          >
            <option value="">All concepts</option>
            {allConcepts.map((c) => (
              <option key={c} value={c}>
                #{c}
              </option>
            ))}
          </select>

          <select
            className="select"
            style={{ width: 195 }}
            value={sectionFilter}
            onChange={(e) => {
              setSectionFilter(e.target.value);
              setSelectedNodeId(null);
            }}
          >
            <option value="">All sections</option>
            {project.sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>

          <label className="row" style={{ gap: 6, cursor: 'pointer', fontSize: 13 }}>
            <input
              type="checkbox"
              checked={includeSections}
              onChange={(e) => setIncludeSections(e.target.checked)}
            />
            Show sections
          </label>

          <label
            className="row"
            style={{ gap: 6, cursor: graph.nodes.length > 60 ? 'not-allowed' : 'pointer', fontSize: 13 }}
            title={
              graph.nodes.length > 60
                ? 'Labels show on hover/selection when graph has more than 60 nodes'
                : undefined
            }
          >
            <input
              type="checkbox"
              disabled={graph.nodes.length > 60}
              checked={showAllLabels && graph.nodes.length <= 60}
              onChange={(e) => setShowAllLabels(e.target.checked)}
            />
            All labels{graph.nodes.length > 60 ? ' (hover >60)' : ''}
          </label>
        </div>
      </div>

      <div className="graph-layout">
        <div className="card" style={{ padding: 10 }}>
          <svg
            viewBox="0 0 820 540"
            style={{
              width: '100%',
              height: 'auto',
              display: 'block',
              background: 'var(--graph-bg)',
              borderRadius: 8
            }}
          >
            {graph.edges.map((edge) => {
              const src = posById.get(edge.source);
              const tgt = posById.get(edge.target);
              if (!src || !tgt) return null;
              const isHighlighted =
                !highlightedIds ||
                (highlightedIds.has(edge.source) && highlightedIds.has(edge.target));
              const isSemantic =
                edge.kind === 'corrobora' ||
                edge.kind === 'contradiz' ||
                edge.kind === 'aprofunda' ||
                edge.kind === 'exemplifica' ||
                edge.kind === 'antecede';

              return (
                <line
                  key={edge.id}
                  x1={src.x}
                  y1={src.y}
                  x2={tgt.x}
                  y2={tgt.y}
                  stroke={
                    edge.kind === 'contradiz'
                      ? 'var(--danger)'
                      : isSemantic
                        ? 'var(--success)'
                        : isHighlighted
                          ? 'var(--graph-edge-active)'
                          : 'var(--graph-edge)'
                  }
                  strokeWidth={isSemantic ? 2.2 : isHighlighted ? 1.6 : 1}
                  strokeDasharray={
                    isSemantic || edge.kind === 'has_concept' ? '4 3' : undefined
                  }
                />
              );
            })}

            {positioned.map((node) => {
              const style = NODE_COLORS[node.kind];
              const isDimmed = highlightedIds !== null && !highlightedIds.has(node.id);
              const isSelected = selectedNodeId === node.id;
              const isInOutline =
                node.kind === 'note_card' && selectedCardIds.includes(node.entityId);
              const radius = node.kind === 'reference' ? 16 : node.kind === 'section' ? 14 : 11;
              const showLabel =
                isSelected ||
                (highlightedIds !== null && highlightedIds.has(node.id)) ||
                (showAllLabels && graph.nodes.length <= 60) ||
                node.kind === 'reference' ||
                node.kind === 'section';

              const labelY =
                node.kind === 'section' && node.y < 140 ? -(radius + 8) : radius + 13;

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.kind}: ${node.label}`}
                  style={{ cursor: 'pointer', opacity: isDimmed ? 0.25 : 1, outline: 'none' }}
                  onClick={() => setSelectedNodeId((prev) => (prev === node.id ? null : node.id))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedNodeId((prev) => (prev === node.id ? null : node.id));
                    }
                  }}
                >
                  <circle
                    r={radius}
                    fill={style.fill}
                    stroke={isInOutline ? '#246a47' : style.stroke}
                    strokeWidth={isSelected || isInOutline ? 3 : 1.75}
                  />
                  {showLabel && (
                    <text
                      y={labelY}
                      textAnchor="middle"
                      fontSize={10.5}
                      fill="var(--graph-label)"
                      fontWeight={isSelected ? 700 : 500}
                    >
                      {node.label.length > 22 ? `${node.label.slice(0, 22)}…` : node.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          <div className="row" style={{ marginTop: 10, justifyContent: 'space-between' }}>
            <div className="row" style={{ gap: 12 }}>
              {Object.entries(NODE_COLORS).map(([kind, cfg]) => (
                <span key={kind} className="row" style={{ gap: 5, fontSize: 12 }}>
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      background: cfg.fill,
                      border: `2px solid ${cfg.stroke}`,
                      display: 'inline-block'
                    }}
                  />
                  {cfg.label}
                </span>
              ))}
              <span className="topbar-meta" style={{ fontSize: 11.5 }}>
                — Structural • -- Semantic
              </span>
            </div>
            {(selectedNodeId || activeGapFilter) && (
              <button
                className="btn btn-sm"
                onClick={() => {
                  setSelectedNodeId(null);
                  setActiveGapFilter(null);
                }}
              >
                Clear filter
              </button>
            )}
          </div>
        </div>

        <div className="stack">
          <div className="card stack" style={{ gap: 8 }}>
            <strong style={{ fontSize: 14 }}>Inspector</strong>
            {selectedNode ? (
              <>
                <span className="badge badge-accent">{NODE_COLORS[selectedNode.kind].label}</span>
                <strong>{selectedNode.label}</strong>
                {selectedNode.subtitle && (
                  <span className="topbar-meta">{selectedNode.subtitle}</span>
                )}
                <span className="topbar-meta">{selectedNode.degree} visible connection(s)</span>

                {groupedNeighbors && (
                  <div
                    className="stack"
                    style={{ gap: 6, paddingTop: 6, borderTop: '1px solid var(--border)' }}
                  >
                    {(Object.keys(groupedNeighbors) as GraphNodeKind[]).map((kind) => {
                      const items = groupedNeighbors[kind];
                      if (items.length === 0) return null;
                      return (
                        <div key={kind} className="stack" style={{ gap: 3 }}>
                          <span className="topbar-meta" style={{ fontWeight: 600 }}>
                            {NODE_COLORS[kind].label} ({items.length})
                          </span>
                          <div className="row" style={{ gap: 4 }}>
                            {items.slice(0, 5).map((n) => (
                              <button
                                key={n.id}
                                type="button"
                                className="badge"
                                style={{ cursor: 'pointer', border: '1px solid var(--border)' }}
                                onClick={() => setSelectedNodeId(n.id)}
                              >
                                {n.label.slice(0, 24)}
                                {n.label.length > 24 ? '…' : ''}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {selectedNode.kind === 'section' && onInsertNotesIntoSection && (
                  <div
                    className="stack"
                    style={{ gap: 6, paddingTop: 6, borderTop: '1px solid var(--border)' }}
                  >
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={(groupedNeighbors?.note_card.length ?? 0) === 0}
                      onClick={() => {
                        const cardIds = (groupedNeighbors?.note_card ?? []).map((n) => n.entityId);
                        if (cardIds.length > 0) {
                          void onInsertNotesIntoSection(selectedNode.entityId, cardIds);
                        }
                      }}
                    >
                      <FilePlus2 size={14} />
                      Insert linked notes into section
                    </button>
                  </div>
                )}

                {suggestedConcepts.length > 0 && (
                  <div
                    className="stack"
                    style={{ gap: 4, paddingTop: 6, borderTop: '1px solid var(--border)' }}
                  >
                    <span className="topbar-meta" style={{ fontWeight: 600 }}>
                      Suggested connections:
                    </span>
                    <div className="row" style={{ gap: 4 }}>
                      {suggestedConcepts.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          className="badge badge-accent"
                          style={{ cursor: 'pointer', border: 'none' }}
                          onClick={() => setSelectedNodeId(n.id)}
                        >
                          {n.label.slice(0, 24)}
                          {n.label.length > 24 ? '…' : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {selectedNode.kind === 'note_card' && (
                  <div
                    className="stack"
                    style={{ gap: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}
                  >
                    <button
                      className="btn btn-sm"
                      onClick={() => toggleCardSelection(selectedNode.entityId)}
                    >
                      <FilePlus2 size={14} />
                      {selectedCardIds.includes(selectedNode.entityId)
                        ? 'Remove from section outline'
                        : 'Add to section outline'}
                    </button>

                    <div className="stack" style={{ gap: 6 }}>
                      <span className="topbar-meta">Connect semantic relation:</span>
                      <select
                        className="select"
                        value={relationKind}
                        onChange={(e) => setRelationKind(e.target.value as NoteRelationKind)}
                      >
                        <option value="corrobora">Corroborates</option>
                        <option value="contradiz">Contradicts</option>
                        <option value="aprofunda">Expands on</option>
                        <option value="exemplifica">Exemplifies</option>
                        <option value="antecede">Precedes</option>
                      </select>
                      <select
                        className="select"
                        value={relationTargetId}
                        onChange={(e) => setRelationTargetId(e.target.value)}
                      >
                        <option value="">Target note...</option>
                        {project.noteCards
                          .filter((c) => c.id !== selectedNode.entityId)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.content.slice(0, 42)}…
                            </option>
                          ))}
                      </select>
                      <button
                        className="btn btn-sm btn-primary"
                        disabled={!relationTargetId}
                        onClick={async () => {
                          if (!relationTargetId) return;
                          await onAddNoteRelation(
                            selectedNode.entityId,
                            relationTargetId,
                            relationKind
                          );
                          setRelationTargetId('');
                        }}
                      >
                        <GitCompareArrows size={14} />
                        Connect Notes
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <span className="topbar-meta">
                Click any node to inspect connections, link notes, or assemble a section outline.
              </span>
            )}
          </div>

          {selectedCardIds.length > 0 && (
            <div className="card stack" style={{ gap: 8, borderColor: 'var(--success)' }}>
              <strong style={{ fontSize: 13 }}>
                Section Outline ({selectedCardIds.length} note(s))
              </strong>
              <input
                className="input"
                placeholder="New section title..."
                value={outlineTitle}
                onChange={(e) => setOutlineTitle(e.target.value)}
              />
              <button className="btn btn-primary btn-sm" onClick={handleSendToSection}>
                Send to Editor
              </button>
            </div>
          )}

          <div className="card stack" style={{ gap: 6 }}>
            <strong style={{ fontSize: 14 }}>Research Gaps (click to highlight)</strong>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={gaps.unusedNoteCards.length === 0}
              style={{
                justifyContent: 'flex-start',
                background: activeGapFilter === 'uncited_notes' ? 'var(--accent-soft)' : undefined
              }}
              onClick={() => {
                setSelectedNodeId(null);
                setActiveGapFilter((prev) => (prev === 'uncited_notes' ? null : 'uncited_notes'));
              }}
            >
              • <strong>{gaps.unusedNoteCards.length}</strong> uncited note(s)
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={gaps.sectionsWithoutCitations.length === 0}
              style={{
                justifyContent: 'flex-start',
                background: activeGapFilter === 'empty_sections' ? 'var(--accent-soft)' : undefined
              }}
              onClick={() => {
                setSelectedNodeId(null);
                setActiveGapFilter((prev) => (prev === 'empty_sections' ? null : 'empty_sections'));
                if (!includeSections) setIncludeSections(true);
              }}
            >
              • <strong>{gaps.sectionsWithoutCitations.length}</strong> section(s) without citations
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={gaps.singleReferenceSections.length === 0}
              style={{
                justifyContent: 'flex-start',
                background:
                  activeGapFilter === 'single_ref_sections' ? 'var(--accent-soft)' : undefined
              }}
              onClick={() => {
                setSelectedNodeId(null);
                setActiveGapFilter((prev) =>
                  prev === 'single_ref_sections' ? null : 'single_ref_sections'
                );
                if (!includeSections) setIncludeSections(true);
              }}
            >
              • <strong>{gaps.singleReferenceSections.length}</strong> single-source section(s)
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={gaps.directQuotesMissingLocation.length === 0}
              style={{
                justifyContent: 'flex-start',
                background:
                  activeGapFilter === 'quotes_missing_location' ? 'var(--accent-soft)' : undefined
              }}
              onClick={() => {
                setSelectedNodeId(null);
                setActiveGapFilter((prev) =>
                  prev === 'quotes_missing_location' ? null : 'quotes_missing_location'
                );
              }}
            >
              • <strong>{gaps.directQuotesMissingLocation.length}</strong> quote(s) missing page
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={gaps.underutilizedConcepts.length === 0}
              style={{
                justifyContent: 'flex-start',
                background:
                  activeGapFilter === 'underutilized_concepts' ? 'var(--accent-soft)' : undefined
              }}
              onClick={() => {
                setSelectedNodeId(null);
                setActiveGapFilter((prev) =>
                  prev === 'underutilized_concepts' ? null : 'underutilized_concepts'
                );
              }}
            >
              • <strong>{gaps.underutilizedConcepts.length}</strong> recurring concept(s) unused
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={gaps.referencesWithoutNotes.length === 0}
              style={{
                justifyContent: 'flex-start',
                background:
                  activeGapFilter === 'unannotated_refs' ? 'var(--accent-soft)' : undefined
              }}
              onClick={() => {
                setSelectedNodeId(null);
                setActiveGapFilter((prev) =>
                  prev === 'unannotated_refs' ? null : 'unannotated_refs'
                );
              }}
            >
              • <strong>{gaps.referencesWithoutNotes.length}</strong> reference(s) without notes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
