import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { FontId, Placement, PrintArea, TextLayer } from '../lib/api';
import { FONT_FAMILY, FONT_NAME } from '../lib/fonts';
import './PlacementEditor.css';
import './TextEditor.css';

type TextEditorProps = {
  productImageUrl: string;
  printArea: PrintArea;
  artworkUrl: string | null;
  placement: Placement;
  initialLayers: TextLayer[];
  /** The fonts that suit this design's purpose, best first. */
  fontOptions: FontId[];
  busy: boolean;
  onCancel: () => void;
  onSave: (layers: TextLayer[]) => void;
};

const BASE_COLORS = [
  '#111111',
  '#ffffff',
  '#1a6ea8',
  '#c0392b',
  '#b8862b',
  '#2e7d4f',
  '#7a3b8f',
  '#ff3fa4',
];

const MAX_LAYERS = 10;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/**
 * The two most common colours of the artwork, so text can match the design.
 * Colours are bucketed coarsely so near-identical shades count as one.
 */
function useArtworkColors(url: string | null): string[] {
  const [colors, setColors] = useState<string[]>([]);

  useEffect(() => {
    if (!url) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 48;
      canvas.height = 48;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(img, 0, 0, 48, 48);
      const { data } = ctx.getImageData(0, 0, 48, 48);
      const counts = new Map<string, number>();

      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! < 200) continue;
        const key = toHex(data[i]! & 0xf0, data[i + 1]! & 0xf0, data[i + 2]! & 0xf0);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }

      setColors(
        [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2)
          .map(([key]) => key),
      );
    };
    img.src = url;
  }, [url]);

  return colors;
}

let nextId = 0;
const newLayerId = () => `layer-${Date.now().toString(36)}-${(nextId += 1)}`;

export function TextEditor({
  productImageUrl,
  printArea,
  artworkUrl,
  placement,
  initialLayers,
  fontOptions,
  busy,
  onCancel,
  onSave,
}: TextEditorProps) {
  const [layers, setLayers] = useState<TextLayer[]>(initialLayers);
  const [selectedId, setSelectedId] = useState<string | null>(initialLayers[0]?.id ?? null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);

  const areaRef = useRef<HTMLDivElement>(null);
  const dragging = useRef<string | null>(null);
  const artworkColors = useArtworkColors(artworkUrl);

  const selected = layers.find((l) => l.id === selectedId) ?? null;
  const colors = [...new Set([...artworkColors, ...BASE_COLORS])];

  const pct = natural
    ? {
        left: (printArea.x / natural.w) * 100,
        top: (printArea.y / natural.h) * 100,
        width: (printArea.width / natural.w) * 100,
        height: (printArea.height / natural.h) * 100,
      }
    : null;

  function update(id: string, patch: Partial<TextLayer>) {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function addLayer() {
    const layer: TextLayer = {
      id: newLayerId(),
      content: 'הטקסט שלך',
      font: fontOptions[0] ?? 'rubik',
      color: artworkColors[0] ?? '#111111',
      x: 0.5,
      y: layers.length === 0 ? 0.85 : 0.15,
      size: 0.1,
    };

    setLayers((prev) => [...prev, layer]);
    setSelectedId(layer.id);
  }

  function removeSelected() {
    if (!selected) return;
    setLayers((prev) => prev.filter((l) => l.id !== selected.id));
    setSelectedId(null);
  }

  function moveTo(id: string, clientX: number, clientY: number) {
    const area = areaRef.current?.getBoundingClientRect();
    if (!area) return;

    update(id, {
      x: clamp((clientX - area.left) / area.width, 0, 1),
      y: clamp((clientY - area.top) / area.height, 0, 1),
    });
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>, id: string) {
    if (busy) return;
    event.stopPropagation();
    dragging.current = id;
    setSelectedId(id);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragging.current) moveTo(dragging.current, event.clientX, event.clientY);
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    dragging.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  const cleaned = layers
    .map((l) => ({ ...l, content: l.content.trim() }))
    .filter((l) => l.content.length > 0);

  return (
    <div className="placer" role="dialog" aria-label="עריכת טקסט">
      <div className="placer__panel texter__panel">
        <header className="placer__head">
          <h2 className="placer__title">טקסט</h2>
          <button className="placer__close" type="button" onClick={onCancel} aria-label="סגירה">
            ✕
          </button>
        </header>

        <p className="placer__hint">
          גררו את הטקסט לאן שתרצו. בחרו פונט, צבע וגודל למטה.
        </p>

        <div className="placer__stage texter__stage">
          <img
            className="placer__product"
            src={productImageUrl}
            alt=""
            draggable={false}
            onLoad={(e) =>
              setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
            }
          />

          {pct && (
            <div
              className="placer__area texter__area"
              ref={areaRef}
              style={{
                left: `${pct.left}%`,
                top: `${pct.top}%`,
                width: `${pct.width}%`,
                height: `${pct.height}%`,
              }}
            >
              {artworkUrl && (
                <img
                  className="texter__artwork"
                  src={artworkUrl}
                  alt=""
                  draggable={false}
                  style={{
                    width: `${placement.scale * 100}%`,
                    height: `${placement.scale * 100}%`,
                    left: `${placement.x * 100}%`,
                    top: `${placement.y * 100}%`,
                  }}
                />
              )}

              {layers.map((layer) => (
                <div
                  key={layer.id}
                  className={layer.id === selectedId ? 'texter__layer is-selected' : 'texter__layer'}
                  style={{
                    left: `${layer.x * 100}%`,
                    top: `${layer.y * 100}%`,
                    fontFamily: FONT_FAMILY[layer.font],
                    color: layer.color,
                    fontSize: `${layer.size * 100}cqh`,
                  }}
                  onPointerDown={(e) => handlePointerDown(e, layer.id)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                >
                  {layer.content || ' '}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="texter__controls">
          {selected ? (
            <>
              <label className="texter__field">
                <span>מה לכתוב</span>
                <input
                  id="text-editor-content"
                  value={selected.content}
                  maxLength={80}
                  disabled={busy}
                  onChange={(e) => update(selected.id, { content: e.target.value })}
                />
              </label>

              <div className="texter__fonts" role="group" aria-label="פונט">
                {fontOptions.map((font) => (
                  <button
                    key={font}
                    type="button"
                    className={selected.font === font ? 'texter__font is-active' : 'texter__font'}
                    style={{ fontFamily: FONT_FAMILY[font] }}
                    aria-pressed={selected.font === font}
                    title={FONT_NAME[font]}
                    disabled={busy}
                    onClick={() => update(selected.id, { font })}
                  >
                    {selected.content.trim() || 'הטקסט שלך'}
                  </button>
                ))}
              </div>

              <div className="texter__colors" role="group" aria-label="צבע">
                {colors.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={selected.color === color ? 'texter__swatch is-active' : 'texter__swatch'}
                    style={{ background: color }}
                    aria-label={`צבע ${color}`}
                    aria-pressed={selected.color === color}
                    disabled={busy}
                    onClick={() => update(selected.id, { color })}
                  />
                ))}
              </div>

              <label className="placer__slider">
                <span>גודל</span>
                <input
                  id="text-editor-size"
                  type="range"
                  min={3}
                  max={50}
                  value={Math.round(selected.size * 100)}
                  disabled={busy}
                  onChange={(e) => update(selected.id, { size: Number(e.target.value) / 100 })}
                />
                <span className="placer__value">{Math.round(selected.size * 100)}%</span>
              </label>
            </>
          ) : (
            <p className="texter__empty">
              {layers.length === 0 ? 'עוד אין טקסט. הוסיפו תיבה ראשונה.' : 'לחצו על טקסט כדי לערוך אותו.'}
            </p>
          )}

          <div className="texter__row">
            <button
              className="btn btn--ghost"
              type="button"
              onClick={addLayer}
              disabled={busy || layers.length >= MAX_LAYERS}
            >
              + תיבת טקסט
            </button>
            {selected && (
              <button className="btn btn--ghost texter__remove" type="button" onClick={removeSelected} disabled={busy}>
                מחיקה
              </button>
            )}
          </div>
        </div>

        <div className="placer__actions">
          <button className="btn btn--ghost" type="button" onClick={onCancel} disabled={busy}>
            ביטול
          </button>
          <button
            className="btn btn--primary"
            type="button"
            onClick={() => onSave(cleaned)}
            disabled={busy}
          >
            {busy ? 'שומר…' : 'שמירה'}
          </button>
        </div>
      </div>
    </div>
  );
}
