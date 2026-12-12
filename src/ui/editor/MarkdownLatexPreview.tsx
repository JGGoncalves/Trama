import { useEffect, useState, type ReactNode } from 'react';
import { resolveImageAssetUrl } from '../../data/adapters/imageStorage';
import {
  formatMediaCaption,
  type CitationStyle
} from '../../domain/citation/citationFormatter';
import {
  parseMarkdownLatexBlocks,
  type InlineToken,
  type MarkdownBlock
} from '../../domain/editor/markdownLatex';

interface MarkdownLatexPreviewProps {
  text: string;
  emptyText?: string;
  citationStyle?: CitationStyle;
  figureOffset?: number;
  tableOffset?: number;
}

function renderInlineTokens(tokens: InlineToken[], keyPrefix: string): ReactNode[] {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case 'text':
        return <span key={key}>{token.value}</span>;
      case 'bold':
        return <strong key={key}>{renderInlineTokens(token.children, key)}</strong>;
      case 'italic':
        return <em key={key}>{renderInlineTokens(token.children, key)}</em>;
      case 'code':
        return (
          <code
            key={key}
            className="mono"
            style={{
              background: 'var(--bg-subtle)',
              padding: '1px 5px',
              borderRadius: 4,
              fontSize: '0.9em'
            }}
          >
            {token.value}
          </code>
        );
      case 'math':
        return (
          <span
            key={key}
            title={`LaTeX: $${token.latex}$`}
            style={{
              fontFamily: 'var(--font-serif)',
              fontStyle: 'italic',
              background: 'var(--accent-soft)',
              padding: '1px 5px',
              borderRadius: 4
            }}
          >
            {token.display}
          </span>
        );
      case 'link':
        return (
          <a
            key={key}
            href={token.url}
            target="_blank"
            rel="noreferrer"
            style={{ color: 'var(--accent-hover)', textDecoration: 'underline' }}
          >
            {token.label}
          </a>
        );
      case 'footnote':
        return (
          <sup
            key={key}
            style={{
              fontSize: '0.75em',
              color: 'var(--accent-hover)',
              fontWeight: 700,
              marginLeft: 1
            }}
          >
            [{token.number > 0 ? token.number : token.id}]
          </sup>
        );
    }
  });
}

function renderMediaHeader(
  kind: 'figure' | 'table',
  number: number,
  rawTitle: string,
  rawNote: string | undefined,
  style: CitationStyle
) {
  const fmt = formatMediaCaption(kind, number, rawTitle, rawNote, style);
  return {
    fmt,
    headerNode: (
      <div style={{ marginBottom: 6, textAlign: kind === 'figure' && style !== 'apa' ? 'center' : 'left' }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, textTransform: fmt.uppercaseLabel ? 'uppercase' : 'none' }}>
          {fmt.label}
          {fmt.inlineTitle && (
            <span style={{ fontWeight: 400 }}>
              {style === 'abnt' ? ` – ${fmt.title}` : ` ${fmt.title}`}
            </span>
          )}
        </div>
        {!fmt.inlineTitle && (
          <div style={{ fontSize: 13.5, fontStyle: fmt.italicTitle ? 'italic' : 'normal', marginTop: 2 }}>
            {fmt.title}
          </div>
        )}
      </div>
    ),
    noteNode: fmt.noteText ? (
      <div
        style={{
          fontSize: 12,
          color: 'var(--text-secondary)',
          marginTop: 5,
          textAlign: 'left'
        }}
      >
        <span style={{ fontStyle: style === 'apa' ? 'italic' : 'normal', fontWeight: style === 'apa' ? 400 : 600 }}>
          {fmt.notePrefix}
        </span>{' '}
        {fmt.noteText}
      </div>
    ) : null
  };
}

function AssetImage({ src, alt }: { src: string; alt: string }) {
  const [resolvedUrl, setResolvedUrl] = useState<string>(() =>
    src.startsWith('trama-asset://') ? '' : src
  );

  useEffect(() => {
    let active = true;
    if (!src.startsWith('trama-asset://')) {
      setResolvedUrl(src);
      return;
    }
    resolveImageAssetUrl(src)
      .then((url) => {
        if (active) setResolvedUrl(url);
      })
      .catch(() => {
        if (active) setResolvedUrl(src);
      });
    return () => {
      active = false;
    };
  }, [src]);

  if (!resolvedUrl) {
    return (
      <div style={{ padding: '20px 10px', fontSize: 12, color: 'var(--text-muted)' }}>
        Loading figure...
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      style={{
        maxWidth: '100%',
        maxHeight: 340,
        borderRadius: 6,
        objectFit: 'contain',
        display: 'block',
        margin: '0 auto 8px'
      }}
    />
  );
}

function renderBlock(block: MarkdownBlock, index: number, citationStyle: CitationStyle): ReactNode {
  const key = `blk-${index}`;
  switch (block.type) {
    case 'heading': {
      const sizes: Record<1 | 2 | 3 | 4, number> = { 1: 20, 2: 18, 3: 16, 4: 14.5 };
      return (
        <h3
          key={key}
          style={{
            margin: '10px 0 4px',
            fontFamily: 'var(--font-serif)',
            fontSize: sizes[block.level],
            fontWeight: 700
          }}
        >
          {renderInlineTokens(block.tokens, key)}
        </h3>
      );
    }
    case 'paragraph':
      return (
        <p key={key} style={{ margin: '0 0 10px', lineHeight: 1.75 }}>
          {renderInlineTokens(block.tokens, key)}
        </p>
      );
    case 'blockquote':
      return (
        <blockquote
          key={key}
          style={{
            margin: '8px 0 12px 24px',
            padding: '8px 14px',
            borderLeft: '3px solid var(--accent)',
            background: 'var(--bg-subtle)',
            borderRadius: '0 6px 6px 0',
            fontSize: '0.94em',
            lineHeight: 1.55,
            color: 'var(--text-secondary)'
          }}
        >
          {renderInlineTokens(block.tokens, key)}
        </blockquote>
      );
    case 'list': {
      const ListTag = block.ordered ? 'ol' : 'ul';
      return (
        <ListTag key={key} style={{ margin: '4px 0 12px', paddingLeft: 22, lineHeight: 1.7 }}>
          {block.items.map((itemTokens, itemIdx) => (
            <li key={`${key}-li-${itemIdx}`} style={{ marginBottom: 4 }}>
              {renderInlineTokens(itemTokens, `${key}-li-${itemIdx}`)}
            </li>
          ))}
        </ListTag>
      );
    }
    case 'table': {
      const { headerNode, noteNode } = renderMediaHeader(
        'table',
        block.tableNumber,
        block.caption ?? '',
        block.note,
        citationStyle
      );
      return (
        <div key={key} style={{ overflowX: 'auto', margin: '12px 0 16px' }}>
          {headerNode}
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: 13.5,
              borderTop: '2px solid var(--border-strong)',
              borderBottom: '2px solid var(--border-strong)'
            }}
          >
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-strong)' }}>
                {block.headers.map((cellTokens, colIdx) => (
                  <th
                    key={`${key}-th-${colIdx}`}
                    style={{
                      padding: '7px 10px',
                      textAlign: block.alignments[colIdx] ?? 'left',
                      fontWeight: 700
                    }}
                  >
                    {renderInlineTokens(cellTokens, `${key}-th-${colIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIdx) => (
                <tr key={`${key}-tr-${rowIdx}`} style={{ borderBottom: '1px solid var(--border)' }}>
                  {block.headers.map((_h, colIdx) => (
                    <td
                      key={`${key}-td-${rowIdx}-${colIdx}`}
                      style={{
                        padding: '6px 10px',
                        textAlign: block.alignments[colIdx] ?? 'left'
                      }}
                    >
                      {renderInlineTokens(row[colIdx] ?? [], `${key}-td-${rowIdx}-${colIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {noteNode}
        </div>
      );
    }
    case 'figure': {
      const { headerNode, noteNode } = renderMediaHeader(
        'figure',
        block.figureNumber,
        block.caption,
        block.note,
        citationStyle
      );
      const captionAbove = citationStyle === 'apa' || citationStyle === 'abnt';
      return (
        <figure
          key={key}
          style={{
            margin: '14px auto 18px',
            textAlign: 'center',
            padding: 12,
            background: 'var(--bg-subtle)',
            borderRadius: 8
          }}
        >
          {captionAbove && headerNode}
          <AssetImage src={block.src} alt={block.caption || `Figure ${block.figureNumber}`} />
          {!captionAbove && <figcaption>{headerNode}</figcaption>}
          {noteNode}
        </figure>
      );
    }
    case 'code_block':
      return (
        <pre
          key={key}
          className="mono"
          style={{
            margin: '8px 0 12px',
            padding: 12,
            background: 'var(--bg-subtle)',
            borderRadius: 6,
            overflowX: 'auto',
            fontSize: 12.5,
            lineHeight: 1.5
          }}
        >
          <code>{block.code}</code>
        </pre>
      );
    case 'math_block':
      return (
        <div
          key={key}
          title={`LaTeX:\n$$\n${block.latex}\n$$`}
          style={{
            margin: '10px 0 14px',
            padding: '10px 14px',
            background: 'var(--bg-subtle)',
            borderRadius: 6,
            textAlign: 'center',
            fontFamily: 'var(--font-serif)',
            fontSize: 16.5,
            fontStyle: 'italic'
          }}
        >
          {block.display}
        </div>
      );
    case 'hr':
      return (
        <hr
          key={key}
          style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '12px 0' }}
        />
      );
    case 'page_break':
      return <div key={key} className="page-break-marker" title="Page Break" />;
    case 'footnotes':
      return (
        <div
          key={key}
          style={{
            marginTop: 14,
            paddingTop: 10,
            borderTop: '1px solid var(--border)',
            fontSize: 12.5,
            color: 'var(--text-secondary)'
          }}
        >
          {block.items.map((fn) => (
            <div key={`${key}-fn-${fn.id}`} style={{ marginBottom: 4 }}>
              <strong>[{fn.number}]</strong> {renderInlineTokens(fn.tokens, `${key}-fn-${fn.id}`)}
            </div>
          ))}
        </div>
      );
  }
}

export function MarkdownLatexPreview({
  text,
  emptyText,
  citationStyle = 'apa',
  figureOffset = 0,
  tableOffset = 0
}: MarkdownLatexPreviewProps) {
  const trimmed = text.trim();
  if (!trimmed) {
    return emptyText ? <span className="topbar-meta">{emptyText}</span> : null;
  }

  const blocks = parseMarkdownLatexBlocks(trimmed, { figureOffset, tableOffset });
  return (
    <div className="markdown-latex-preview">
      {blocks.map((b, idx) => renderBlock(b, idx, citationStyle))}
    </div>
  );
}
