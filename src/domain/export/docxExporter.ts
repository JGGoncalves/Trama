import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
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

type DocxImageAsset = { data: Uint8Array; type: 'png' | 'jpg' | 'gif' };

function buildParagraphsForContent(
  rawContent: string,
  project: ResearchProject,
  style: CitationStyle,
  numericOrder: Map<string, number>,
  offsets: { figureOffset: number; tableOffset: number },
  imageMap?: Map<string, DocxImageAsset>
): Array<Paragraph | Table> {
  const rendered = renderTextWithCitationStyle(rawContent, project.references, style, numericOrder);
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
                  transformation: { width: 420, height: 260 }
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
  const allTexts = orderedSections.map((s) => s.content);
  const allLinkedIds = orderedSections.flatMap((s) => s.links.map((l) => l.referenceId));
  const numericOrder = buildDocumentNumericOrder(allTexts, project.references, allLinkedIds);
  let figOffset = 0;
  let tblOffset = 0;

  for (const section of orderedSections) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: styleMeta.centeredLevel1 ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { before: 260, after: 140 },
        children: [
          new TextRun({
            text: formatSectionHeading(section.title, section.order, style),
            bold: true,
            font: 'Times New Roman',
            size: 26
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
          imageMap
        )
      );
      for (const blk of parseMarkdownLatexBlocks(section.content)) {
        if (blk.type === 'figure') figOffset += 1;
        else if (blk.type === 'table') tblOffset += 1;
      }
    }
  }

  const mediaLists = extractMediaListsFromSections(orderedSections);
  const mediaHeadings = getMediaListHeadings(style);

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
        alignment: styleMeta.centeredLevel1 ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { before: 320, after: 160 },
        children: [
          new TextRun({
            text: styleMeta.bibliographyHeading,
            bold: true,
            font: 'Times New Roman',
            size: 26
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

  return new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: convertMillimetersToTwip(30),
              left: convertMillimetersToTwip(30),
              bottom: convertMillimetersToTwip(20),
              right: convertMillimetersToTwip(20)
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
    const type: 'png' | 'jpg' | 'gif' = asset.mimeType.includes('jpeg') || asset.mimeType.includes('jpg')
      ? 'jpg'
      : asset.mimeType.includes('gif')
        ? 'gif'
        : 'png';
    map.set(uri, { data: asset.bytes, type });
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
  const doc = buildDocxDocument(project, style);
  return Packer.toBuffer(doc);
}
