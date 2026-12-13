import { useEffect, useMemo, useState } from 'react';
import { Command, X } from 'lucide-react';

export interface CommandItem {
  id: string;
  label: string;
  category: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  commands: CommandItem[];
  onClose: () => void;
}

export function CommandPalette({ commands, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.category.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' && filtered.length > 0) {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % filtered.length);
      } else if (e.key === 'ArrowUp' && filtered.length > 0) {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
      } else if (e.key === 'Enter' && filtered.length > 0) {
        const chosen = filtered[Math.min(activeIndex, filtered.length - 1)];
        if (chosen) {
          e.preventDefault();
          chosen.onSelect();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, filtered, activeIndex]);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-panel stack" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            <Command size={16} />
            <strong>Command Palette</strong>
          </div>
          <button
            className="btn btn-sm btn-ghost"
            aria-label="Close command palette"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        <input
          className="input"
          autoFocus
          placeholder="Search commands, views, or actions... (↑↓ Enter)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className="stack" style={{ maxHeight: 280, overflowY: 'auto', gap: 6 }}>
          {filtered.map((cmd, idx) => (
            <button
              key={cmd.id}
              className="card"
              style={{
                textAlign: 'left',
                cursor: 'pointer',
                padding: 10,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderColor: idx === activeIndex ? 'var(--accent)' : undefined,
                background: idx === activeIndex ? 'var(--accent-soft)' : undefined
              }}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => {
                cmd.onSelect();
                onClose();
              }}
            >
              <span>{cmd.label}</span>
              <span className="badge">{cmd.category}</span>
            </button>
          ))}
          {filtered.length === 0 && (
            <span className="topbar-meta">No matching commands.</span>
          )}
        </div>
      </div>
    </div>
  );
}
