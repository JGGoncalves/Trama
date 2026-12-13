import {
  NOTE_CARD_TYPE_LABELS,
  createId,
  type GraphEdge,
  type GraphNode,
  type KnowledgeGraph,
  type ResearchProject,
  type Section
} from '../entities/types';

export interface GraphFilterOptions {
  concept?: string | null;
  sectionId?: string | null;
  includeSections?: boolean;
}

function conceptNodeId(concept: string): string {
  return `concept:${concept}`;
}

export function buildKnowledgeGraph(
  project: ResearchProject,
  options: GraphFilterOptions = {}
): KnowledgeGraph {
  const nodesMap = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();

  const addNode = (node: Omit<GraphNode, 'degree'>) => {
    if (!nodesMap.has(node.id)) {
      nodesMap.set(node.id, { ...node, degree: 0 });
    }
  };

  const addEdge = (source: string, target: string, kind: GraphEdge['kind']) => {
    const key = `${source}->${target}:${kind}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ id: `edge_${edges.length + 1}`, source, target, kind });
  };

  // Optional section filter: restrict to references/cards linked in that section (and their concepts)
  const targetSection = options.sectionId
    ? project.sections.find((s) => s.id === options.sectionId)
    : undefined;

  const allowedRefIds = new Set<string>();
  const allowedCardIds = new Set<string>();
  const targetConcept = options.concept?.trim().toLowerCase() || null;

  if (targetSection) {
    for (const link of targetSection.links) {
      allowedRefIds.add(link.referenceId);
      if (link.noteCardId) allowedCardIds.add(link.noteCardId);
    }
    if (targetConcept) {
      const refMatchesConcept = new Set(
        project.references
          .filter((r) => r.tags.some((t) => t.toLowerCase() === targetConcept))
          .map((r) => r.id)
      );
      const cardMatchesConcept = new Set(
        project.noteCards
          .filter((c) => c.concepts.some((x) => x.toLowerCase() === targetConcept))
          .map((c) => c.id)
      );
      for (const cardId of Array.from(allowedCardIds)) {
        const card = project.noteCards.find((c) => c.id === cardId);
        if (!cardMatchesConcept.has(cardId) && !(card && refMatchesConcept.has(card.referenceId))) {
          allowedCardIds.delete(cardId);
        }
      }
      for (const refId of Array.from(allowedRefIds)) {
        const hasMatchedCard = Array.from(allowedCardIds).some((cid) => {
          const c = project.noteCards.find((nc) => nc.id === cid);
          return c?.referenceId === refId;
        });
        if (!refMatchesConcept.has(refId) && !hasMatchedCard) {
          allowedRefIds.delete(refId);
        }
      }
    }
  } else if (targetConcept) {
    for (const ref of project.references) {
      if (ref.tags.some((t) => t.toLowerCase() === targetConcept)) allowedRefIds.add(ref.id);
    }
    for (const card of project.noteCards) {
      if (card.concepts.some((c) => c.toLowerCase() === targetConcept)) {
        allowedCardIds.add(card.id);
        if (card.referenceId) allowedRefIds.add(card.referenceId);
      }
    }
  } else {
    for (const ref of project.references) allowedRefIds.add(ref.id);
    for (const card of project.noteCards) allowedCardIds.add(card.id);
  }

  for (const ref of project.references) {
    if (!allowedRefIds.has(ref.id)) continue;
    addNode({
      id: ref.id,
      kind: 'reference',
      label: ref.citeKey,
      subtitle: `${ref.title} (${ref.year})`,
      entityId: ref.id
    });

    for (const tag of ref.tags) {
      if (targetConcept && tag.toLowerCase() !== targetConcept) continue;
      const cId = conceptNodeId(tag);
      addNode({ id: cId, kind: 'concept', label: tag, entityId: tag });
      addEdge(ref.id, cId, 'has_concept');
    }
  }

  for (const card of project.noteCards) {
    if (!allowedCardIds.has(card.id)) continue;
    const shortPreview =
      card.content.length > 48 ? `${card.content.slice(0, 48).trim()}…` : card.content;
    addNode({
      id: card.id,
      kind: 'note_card',
      label: shortPreview,
      subtitle: card.location
        ? `${NOTE_CARD_TYPE_LABELS[card.type]} • ${card.location}`
        : NOTE_CARD_TYPE_LABELS[card.type],
      entityId: card.id
    });

    if (nodesMap.has(card.referenceId)) {
      addEdge(card.referenceId, card.id, 'authored_note');
    }

    for (const concept of card.concepts) {
      if (targetConcept && concept.toLowerCase() !== targetConcept) continue;
      const cId = conceptNodeId(concept);
      addNode({ id: cId, kind: 'concept', label: concept, entityId: concept });
      addEdge(card.id, cId, 'has_concept');
    }
  }

  if (options.includeSections) {
    const sections = targetSection ? [targetSection] : project.sections;
    for (const sec of sections) {
      const hasVisibleLink = sec.links.some(
        (link) =>
          (link.noteCardId && nodesMap.has(link.noteCardId)) || nodesMap.has(link.referenceId)
      );
      if (targetConcept && !hasVisibleLink) continue;
      addNode({
        id: sec.id,
        kind: 'section',
        label: sec.title,
        subtitle: `${sec.links.length} link(s)`,
        entityId: sec.id
      });
      for (const link of sec.links) {
        if (link.noteCardId && nodesMap.has(link.noteCardId)) {
          addEdge(link.noteCardId, sec.id, 'cited_in');
        } else if (nodesMap.has(link.referenceId)) {
          addEdge(link.referenceId, sec.id, 'cited_in');
        }
      }
    }
  }

  for (const rel of project.noteRelations ?? []) {
    if (nodesMap.has(rel.sourceCardId) && nodesMap.has(rel.targetCardId)) {
      addEdge(rel.sourceCardId, rel.targetCardId, rel.kind);
    }
  }

  for (const edge of edges) {
    const src = nodesMap.get(edge.source);
    const tgt = nodesMap.get(edge.target);
    if (src) src.degree += 1;
    if (tgt) tgt.degree += 1;
  }

  return {
    nodes: Array.from(nodesMap.values()),
    edges
  };
}

export function getConnectedNodeIds(graph: KnowledgeGraph, nodeId: string): Set<string> {
  const connected = new Set<string>([nodeId]);
  for (const edge of graph.edges) {
    if (edge.source === nodeId) connected.add(edge.target);
    if (edge.target === nodeId) connected.add(edge.source);
  }
  return connected;
}

export interface ResearchGapsSummary {
  referencesWithoutNotes: string[];
  unusedNoteCards: string[];
  sectionsWithoutCitations: string[];
  singleReferenceSections: string[];
  directQuotesMissingLocation: string[];
  underutilizedConcepts: string[];
}

export function findResearchGaps(project: ResearchProject): ResearchGapsSummary {
  const refsWithNotes = new Set(project.noteCards.map((c) => c.referenceId).filter(Boolean));
  const usedCards = new Set<string>();
  const singleReferenceSections: string[] = [];
  const sectionsWithoutCitations: string[] = [];
  const usedConcepts = new Set<string>();
  const cardById = new Map(project.noteCards.map((c) => [c.id, c]));
  const refByCiteKey = new Map(project.references.map((r) => [r.citeKey.toLowerCase(), r]));

  for (const sec of project.sections) {
    const distinctRefs = new Set<string>();
    for (const link of sec.links) {
      distinctRefs.add(link.referenceId);
      if (link.noteCardId) {
        usedCards.add(link.noteCardId);
        const card = cardById.get(link.noteCardId);
        card?.concepts.forEach((c) => usedConcepts.add(c));
      }
    }
    const inlineCiteMatches = sec.content.matchAll(/(?<![A-Za-z0-9_])@([A-Za-z][A-Za-z0-9_:-]*)/g);
    for (const match of inlineCiteMatches) {
      const key = match[1]?.toLowerCase() ?? '';
      if (!key || key.startsWith('fig:') || key.startsWith('tbl:') || key.startsWith('eq:')) {
        continue;
      }
      const ref = refByCiteKey.get(key);
      if (ref) distinctRefs.add(ref.id);
    }
    if (distinctRefs.size === 0) {
      sectionsWithoutCitations.push(sec.id);
    } else if (distinctRefs.size === 1) {
      singleReferenceSections.push(sec.id);
    }
  }

  const conceptCounts = new Map<string, number>();
  for (const card of project.noteCards) {
    for (const concept of card.concepts) {
      conceptCounts.set(concept, (conceptCounts.get(concept) ?? 0) + 1);
    }
  }

  const underutilizedConcepts = Array.from(conceptCounts.entries())
    .filter(([concept, count]) => count >= 2 && !usedConcepts.has(concept))
    .map(([concept]) => concept);

  return {
    referencesWithoutNotes: project.references
      .filter((r) => !refsWithNotes.has(r.id))
      .map((r) => r.id),
    unusedNoteCards: project.noteCards
      .filter((c) => !usedCards.has(c.id))
      .map((c) => c.id),
    sectionsWithoutCitations,
    singleReferenceSections,
    directQuotesMissingLocation: project.noteCards
      .filter((c) => c.type === 'citacao_direta' && !c.location?.trim())
      .map((c) => c.id),
    underutilizedConcepts
  };
}

export function generateSectionOutlineFromCards(
  title: string,
  selectedCardIds: string[],
  project: ResearchProject
): Section {
  const now = new Date().toISOString();
  const refById = new Map(project.references.map((r) => [r.id, r]));
  const cardById = new Map(project.noteCards.map((c) => [c.id, c]));

  const lines: string[] = [];
  const links: Section['links'] = [];

  for (const cardId of selectedCardIds) {
    const card = cardById.get(cardId);
    if (!card) continue;
    const ref = refById.get(card.referenceId);
    const marker = ref
      ? card.location
        ? `[@${ref.citeKey}, ${card.location}]`
        : `[@${ref.citeKey}]`
      : '';

    lines.push(`- **(${NOTE_CARD_TYPE_LABELS[card.type]})** ${card.content} ${marker}`.trim());
    if (ref) {
      links.push({
        id: createId('link'),
        referenceId: ref.id,
        noteCardId: card.id,
        insertedAt: now
      });
    }
  }

  return {
    id: createId('sec'),
    title: title.trim() || 'New Section (from Graph)',
    order: project.sections.length,
    content: lines.join('\n\n'),
    links,
    revisions: [],
    updatedAt: now
  };
}
