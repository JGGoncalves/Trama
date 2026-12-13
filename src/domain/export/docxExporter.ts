import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageOrientation,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  convertMillimetersToTwip
} from 'docx';
import {
  extractAssetUrisFromProjectTexts,
  readImageAssetBytes
} from '../../data/adapters/imageStorage';
import {
  buildDocumentNumericOrder,
  extractCitedReferencesFromTexts,
  formatBibliographyList,
  formatMediaCaption,
  formatSectionHeading,
  getCslStyleMeta,
  getMediaListHeadings,
  renderTextWithCitationStyle,
  type CitationStyle
} from '../citation/citationFormatter';
import {
  extractMediaListsFromSections,
  parseMarkdownLatexBlocks,
  resolveMediaCrossReferences,
  type InlineToken
} from '../editor/markdownLatex';
import type { ResearchProject } from '../entities/types';

function inlineTokensToTextRuns(
  tokens: InlineToken[],
  options: { size: number; bold?: boolean; italics?: boolean }
): TextRun[] {
  const runs: TextRun[] = [];
  for (const token of tokens) {
    switch (token.type) {
      case 'text':
        runs.push(
          new TextRun({
            text: token.value,
            font: 'Times New Roman',
            size: options.size,
            bold: options.bold,
            italics: options.italics
          })
        );
        break;
      case 'bold':
        runs.push(...inlineTokensToTextRuns(token.children, { ...options, bold: true }));
        break;
      case 'italic':
        runs.push(...inlineTokensToTextRuns(token.children, { ...options, italics: true }));
        break;
      case 'code':
        runs.push(
          new TextRun({
            text: token.value,
            font: 'Courier New',
            size: Math.max(18, options.size - 2),
            bold: options.bold
          })
        );
        break;
      case 'math':
        runs.push(
          new TextRun({
            text: token.display,
            font: 'Times New Roman',
            size: options.size,
            italics: true,
            bold: options.bold
          })
        );
        break;
      case 'link':
        runs.push(
          new TextRun({
            text: `${token.label} (${token.url})`,
            font: 'Times New Roman',
            size: options.size,
            bold: options.bold,
            italics: options.italics
          })
        );
        break;
      case 'footnote':
        runs.push(
          new TextRun({
            text: `[${token.number > 0 ? token.number : token.id}]`,
            font: 'Times New Roman',
            size: Math.max(16, options.size - 4),
            superScript: true
          })
        );
        break;
    }
  }
  return runs;
}

type DocxImageAsset = {
  data: Uint8Array;
  type: 'png' | 'jpg' | 'gif';
  width: number;
  height: number;
};

function readRasterDimensions(
  bytes: Uint8Array,
  kind: 'png' | 'jpg' | 'gif'
): { width: number; height: number } {
  const fallback = { width: 420, height: 260 };
  if (kind === 'png' && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const w = view.getUint32(16, false);
    const h = view.getUint32(20, false);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  if (kind === 'gif' && bytes.length >= 10) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const w = view.getUint16(6, true);
    const h = view.getUint16(8, true);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  if (kind === 'jpg') {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = bytes[i + 1]!;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        const h = (bytes[i + 5]! << 8) | bytes[i + 6]!;
        const w = (bytes[i + 7]! << 8) | bytes[i + 8]!;
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      const segLen = (bytes[i + 2]! << 8) | bytes[i + 3]!;
      if (segLen < 2) break;
      i += 2 + segLen;
    }
  }
  return fallback;
}

function fitImageBox(rawW: number, rawH: number, maxW = 450, maxH = 340) {
  const ratio = Math.min(maxW / rawW, maxH / rawH, 1);
  return {
    width: Math.max(40, Math.round(rawW * ratio)),
    height: Math.max(30, Math.round(rawH * ratio))
  };
}

function buildParagraphsForContent(
  rawContent: string,
  project: ResearchProject,
  style: CitationStyle,
  numericOrder: Map<string, number>,
  offsets: { figureOffset: number; tableOffset: number },
  mediaLists: ReturnType<typeof extractMediaListsFromSections>,
  imageMap?: Map<string, DocxImageAsset>
): Array<Paragraph | Table> {
  const resolved = resolveMediaCrossReferences(rawContent, mediaLists, style);
  const rendered = renderTextWithCitationStyle(resolved, project.references, style, numericOrder);
  const blocks = parseMarkdownLatexBlocks(rendered, offsets);
  const paragraphs: Array<Paragraph | Table> = [];

  for (const block of blocks) {
    switch (block.type) {
      case 'heading':
        paragraphs.push(
          new Paragraph({
            heading: block.level <= 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
            spacing: { before: 200, after: 100 },
            children: inlineTokensToTextRuns(block.tokens, { size: 24, bold: true })
          })
        );
        break;
      case 'blockquote':
        // Citação direta longa (ABNT: recuo 4 cm, fonte menor 10pt, espaçamento simples)
        paragraphs.push(
          new Paragraph({
            indent: { left: convertMillimetersToTwip(40) },
            spacing: { line: 240, after: 160 },
            alignment: AlignmentType.JUSTIFIED,
            children: inlineTokensToTextRuns(block.tokens, { size: 20 })
          })
        );
        break;
      case 'list':
        block.items.forEach((itemTokens, idx) => {
          const prefix = block.ordered ? `${idx + 1}. ` : '• ';
          paragraphs.push(
            new Paragraph({
              indent: { left: convertMillimetersToTwip(10) },
              spacing: { line: 360, after: 80 },
              children: [
                new TextRun({ text: prefix, font: 'Times New Roman', size: 24 }),
                ...inlineTokensToTextRuns(itemTokens, { size: 24 })
              ]
            })
          );
        });
        break;
      case 'math_block':
        paragraphs.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 160 },
            children: [
              new TextRun({
                text: block.display,
                font: 'Times New Roman',
                size: 24,
                italics: true
              })
            ]
          })
        );
        break;
      case 'code_block':
        paragraphs.push(
          new Paragraph({
            spacing: { before: 100, after: 140 },
            children: [
              new TextRun({
                text: block.code,
                font: 'Courier New',
                size: 20
              })
            ]
          })
        );
        break;
      case 'hr':
        break;
      case 'page_break':
        paragraphs.push(new Paragraph({ children: [new PageBreak()] }));
        break;
      case 'footnotes':
        for (const fn of block.items) {
          paragraphs.push(
            new Paragraph({
              spacing: { line: 240, after: 80 },
              children: [
                new TextRun({ text: `[${fn.number}] `, bold: true, font: 'Times New Roman', size: 20 }),
                ...inlineTokensToTextRuns(fn.tokens, { size: 20 })
              ]
            })
          );
        }
        break;
      case 'table': {
        const fmt = formatMediaCaption(
          'table',
          block.tableNumber,
          block.caption ?? '',
          block.note,
          style
        );
        paragraphs.push(
          new Paragraph({
            spacing: { before: 140, after: 80 },
            children: [
              new TextRun({
                text: fmt.inlineTitle ? `${fmt.label} ${style === 'abnt' ? `– ${fmt.title}` : fmt.title}` : fmt.label,
                bold: true,
                font: 'Times New Roman',
                size: 22
              })
            ]
          })
        );
        if (!fmt.inlineTitle) {
          paragraphs.push(
            new Paragraph({
              spacing: { after: 80 },
              children: [
                new TextRun({
                  text: fmt.title,
                  italics: fmt.italicTitle,
                  font: 'Times New Roman',
                  size: 22
                })
              ]
            })
          );
        }
        const alignMap = {
          left: AlignmentType.LEFT,
          center: AlignmentType.CENTER,
          right: AlignmentType.RIGHT
        } as const;
        const headerRow = new TableRow({
          children: block.headers.map(
            (cellTokens, colIdx) =>
              new TableCell({
                children: [
                  new Paragraph({
                    alignment: alignMap[block.alignments[colIdx] ?? 'left'],
                    children: inlineTokensToTextRuns(cellTokens, { size: 22, bold: true })
                  })
                ]
              })
          )
        });
        const bodyRows = block.rows.map(
          (row) =>
            new TableRow({
              children: block.headers.map(
                (_h, colIdx) =>
                  new TableCell({
                    children: [
                      new Paragraph({
                        alignment: alignMap[block.alignments[colIdx] ?? 'left'],
                        children: inlineTokensToTextRuns(row[colIdx] ?? [], { size: 22 })
                      })
                    ]
                  })
              )
            })
        );
        paragraphs.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [headerRow, ...bodyRows]
          })
        );
        if (fmt.noteText) {
          paragraphs.push(
            new Paragraph({
              spacing: { before: 60, after: 140 },
              children: [
                new TextRun({
                  text: `${fmt.notePrefix} `,
                  italics: style === 'apa',
                  bold: style !== 'apa',
                  font: 'Times New Roman',
                  size: 20
                }),
                new TextRun({
                  text: fmt.noteText,
                  font: 'Times New Roman',
                  size: 20
                })
              ]
            })
          );
        }
        break;
      }
      case 'figure': {
        const fmt = formatMediaCaption(
          'figure',
          block.figureNumber,
          block.caption,
          block.note,
          style
        );
        const embedded = imageMap?.get(block.src);
        if (embedded) {
          paragraphs.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 140, after: 60 },
              children: [
                new ImageRun({
                  data: embedded.data,
                  type: embedded.type,
                  transformation: { width: embedded.width, height: embedded.height }
                })
              ]
            })
          );
        }
        paragraphs.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: embedded ? 40 : 140, after: fmt.noteText ? 60 : 140 },
            children: [
              new TextRun({
                text: `${fmt.label} `,
                bold: true,
                font: 'Times New Roman',
                size: 22
              }),
              new TextRun({
                text: embedded
                  ? `${style === 'abnt' ? `– ${fmt.title}` : fmt.title}`
                  : `${style === 'abnt' ? `– ${fmt.title}` : fmt.title} [${block.src}]`,
                italics: fmt.italicTitle,
                font: 'Times New Roman',
                size: 22
              })
            ]
          })
        );
        if (fmt.noteText) {
          paragraphs.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 140 },
              children: [
                new TextRun({
                  text: `${fmt.notePrefix} ${fmt.noteText}`,
                  italics: style === 'apa',
                  font: 'Times New Roman',
                  size: 20
                })
              ]
            })
          );
        }
        break;
      }
      case 'paragraph':
        paragraphs.push(
          new Paragraph({
            spacing: { line: 360, after: 160 },
            alignment: AlignmentType.JUSTIFIED,
            children: inlineTokensToTextRuns(block.tokens, { size: 24 })
          })
        );
        break;
    }
  }

  return paragraphs;
}

export function buildDocxDocument(
  project: ResearchProject,
  style: CitationStyle = 'abnt',
  imageMap?: Map<string, DocxImageAsset>
): Document {
  const orderedSections = [...project.sections].sort((a, b) => a.order - b.order);
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 280 },
      children: [
        new TextRun({
          text: project.title,
          bold: true,
          font: 'Times New Roman',
          size: 28
        })
      ]
    })
  ];

  const cfg = project.documentConfig;
  const apaHalfPt = (cfg?.fontSizePt ?? 12) * 2;
  const h1Size = style === 'apa' ? apaHalfPt : 26;
  if (cfg?.subtitle?.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: cfg.subtitle.trim(),
            italics: true,
            font: 'Times New Roman',
            size: 24
          })
        ]
      })
    );
  }
  if (cfg && cfg.authors.length > 0) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 200 },
        children: [
          new TextRun({
            text: cfg.authors
              .map((a) => `${a.name}${a.corresponding ? '*' : ''}${a.affiliation ? ` (${a.affiliation})` : ''}`)
              .join(' • '),
            font: 'Times New Roman',
            size: 22
          })
        ]
      })
    );
  }
  if (project.description?.trim()) {
    children.push(
      new Paragraph({
        spacing: { line: 360, after: 240 },
        children: [
          new TextRun({
            text: project.description.trim(),
            italics: true,
            font: 'Times New Roman',
            size: 22
          })
        ]
      })
    );
  }

  const styleMeta = getCslStyleMeta(style);
  if (cfg?.abstractText?.trim()) {
    children.push(
      new Paragraph({
        spacing: { line: 280, after: 160 },
        children: [
          new TextRun({ text: 'Abstract: ', bold: true, font: 'Times New Roman', size: 22 }),
          new TextRun({ text: cfg.abstractText.trim(), font: 'Times New Roman', size: 22 })
        ]
      })
    );
    if (cfg.keywords?.trim()) {
      children.push(
        new Paragraph({
          spacing: { line: 280, after: 220 },
          children: [
            new TextRun({ text: 'Keywords: ', bold: true, font: 'Times New Roman', size: 22 }),
            new TextRun({ text: cfg.keywords.trim(), italics: true, font: 'Times New Roman', size: 22 })
          ]
        })
      );
    }
  }
  const allTexts = orderedSections.map((s) => s.content);
  const allLinkedIds = orderedSections.flatMap((s) => s.links.map((l) => l.referenceId));
  const numericOrder = buildDocumentNumericOrder(allTexts, project.references, allLinkedIds);
  const mediaLists = extractMediaListsFromSections(orderedSections);
  const mediaHeadings = getMediaListHeadings(style);

  let figOffset = 0;
  let tblOffset = 0;

  for (const section of orderedSections) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        alignment: styleMeta.centeredLevel1 ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { before: 260, after: 140 },
        children: [
          new TextRun({
            text: formatSectionHeading(section.title, section.order, style),
            bold: true,
            color: '111111',
            font: 'Times New Roman',
            size: h1Size
          })
        ]
      })
    );

    if (section.content.trim()) {
      children.push(
        ...buildParagraphsForContent(
          section.content,
          project,
          style,
          new Map(numericOrder),
          {
            figureOffset: figOffset,
            tableOffset: tblOffset
          },
          mediaLists,
          imageMap
        )
      );
      for (const blk of parseMarkdownLatexBlocks(section.content)) {
        if (blk.type === 'figure') figOffset += 1;
        else if (blk.type === 'table') tblOffset += 1;
      }
    }
  }

  if (mediaLists.figures.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: styleMeta.centeredLevel1 ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { before: 280, after: 120 },
        children: [
          new TextRun({
            text: mediaHeadings.figures,
            bold: true,
            font: 'Times New Roman',
            size: 24
          })
        ]
      })
    );
    for (const fig of mediaLists.figures) {
      const fmt = formatMediaCaption('figure', fig.number, fig.caption, fig.note, style);
      children.push(
        new Paragraph({
          spacing: { line: 240, after: 100 },
          children: [
            new TextRun({
              text: `${fmt.listEntry} (${fig.sectionTitle})`,
              font: 'Times New Roman',
              size: 22
            })
          ]
        })
      );
    }
  }

  if (mediaLists.tables.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: styleMeta.centeredLevel1 ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { before: 280, after: 120 },
        children: [
          new TextRun({
            text: mediaHeadings.tables,
            bold: true,
            font: 'Times New Roman',
            size: 24
          })
        ]
      })
    );
    for (const tbl of mediaLists.tables) {
      const fmt = formatMediaCaption('table', tbl.number, tbl.caption, tbl.note, style);
      children.push(
        new Paragraph({
          spacing: { line: 240, after: 100 },
          children: [
            new TextRun({
              text: `${fmt.listEntry} (${tbl.sectionTitle})`,
              font: 'Times New Roman',
              size: 22
            })
          ]
        })
      );
    }
  }

  const citedRefs = extractCitedReferencesFromTexts(allTexts, project.references, allLinkedIds);
  const refsForBib = citedRefs.length > 0 ? citedRefs : project.references;

  if (refsForBib.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        pageBreakBefore: style === 'apa' || style === 'abnt',
        alignment: styleMeta.centeredLevel1 ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { before: 320, after: 160 },
        children: [
          new TextRun({
            text: styleMeta.bibliographyHeading,
            bold: true,
            color: '111111',
            font: 'Times New Roman',
            size: h1Size
          })
        ]
      })
    );

    const formattedEntries = formatBibliographyList(refsForBib, style, numericOrder);
    for (const entry of formattedEntries) {
      children.push(
        new Paragraph({
          spacing: { line: 240, after: 160 },
          alignment: AlignmentType.LEFT,
          children: [
            new TextRun({
              text: entry,
              font: 'Times New Roman',
              size: 24
            })
          ]
        })
      );
    }
  }

  const marginMm =
    cfg?.margins === 'apa'
      ? { top: 25.4, left: 25.4, bottom: 25.4, right: 25.4 }
      : cfg?.margins === 'ieee'
        ? { top: 19, left: 16, bottom: 19, right: 16 }
        : cfg?.margins === 'compact'
          ? { top: 15, left: 15, bottom: 15, right: 15 }
          : cfg?.margins === 'wide'
            ? { top: 35, left: 35, bottom: 35, right: 35 }
            : cfg?.margins === 'standard'
              ? { top: 25, left: 25, bottom: 25, right: 25 }
              : { top: 30, left: 30, bottom: 20, right: 20 };

  const sizeMm =
    cfg?.pageSize === 'letter'
      ? { width: 215.9, height: 279.4 }
      : cfg?.pageSize === 'a5'
        ? { width: 148, height: 210 }
        : cfg?.pageSize === 'legal'
          ? { width: 215.9, height: 355.6 }
          : cfg?.pageSize === 'executive'
            ? { width: 184.15, height: 266.7 }
            : { width: 210, height: 297 };

  return new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              width: convertMillimetersToTwip(sizeMm.width),
              height: convertMillimetersToTwip(sizeMm.height),
              orientation:
                cfg?.orientation === 'landscape'
                  ? PageOrientation.LANDSCAPE
                  : PageOrientation.PORTRAIT
            },
            margin: {
              top: convertMillimetersToTwip(marginMm.top),
              left: convertMillimetersToTwip(marginMm.left),
              bottom: convertMillimetersToTwip(marginMm.bottom),
              right: convertMillimetersToTwip(marginMm.right)
            }
          }
        },
        children
      }
    ]
  });
}

async function resolveProjectDocxImages(
  project: ResearchProject
): Promise<Map<string, DocxImageAsset>> {
  const uris = extractAssetUrisFromProjectTexts(project.sections.map((s) => s.content));
  const map = new Map<string, DocxImageAsset>();
  for (const uri of uris) {
    const asset = await readImageAssetBytes(uri);
    if (!asset) continue;
    const mime = asset.mimeType.toLowerCase();
    const type: 'png' | 'jpg' | 'gif' | null =
      mime.includes('jpeg') || mime.includes('jpg')
        ? 'jpg'
        : mime.includes('gif')
          ? 'gif'
          : mime.includes('png')
            ? 'png'
            : null;
    if (!type) continue;
    const rawDims = readRasterDimensions(asset.bytes, type);
    const { width, height } = fitImageBox(rawDims.width, rawDims.height);
    map.set(uri, { data: asset.bytes, type, width, height });
  }
  return map;
}

export async function exportProjectToDocxBlob(
  project: ResearchProject,
  style: CitationStyle = 'abnt'
): Promise<Blob> {
  const imageMap = await resolveProjectDocxImages(project);
  const doc = buildDocxDocument(project, style, imageMap);
  return Packer.toBlob(doc);
}

export async function exportProjectToDocxBuffer(
  project: ResearchProject,
  style: CitationStyle = 'abnt'
): Promise<Uint8Array> {
  const imageMap = await resolveProjectDocxImages(project);
  const doc = buildDocxDocument(project, style, imageMap);
  return Packer.toBuffer(doc);
}
