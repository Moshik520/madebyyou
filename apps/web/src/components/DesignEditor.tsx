import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { FontId, Placement, PrintArea, TextEffect, TextLayer } from '../lib/api';
import { FONT_FAMILY, FONT_NAME } from '../lib/fonts';
import './Dialog.css';
import './DesignEditor.css';

type DesignEditorProps = {
  productImageUrl: string;
  printArea: PrintArea;
  artworkUrl: string | null;
  initialPlacement: Placement;
  initialLayers: TextLayer[];
  /** The fonts that suit this design's purpose, best first. */
  fontOptions: FontId[];
  busy: boolean;
  onCancel: () => void;
  onSave: (edit: { placement: Placement; layers: TextLayer[] }) => void;
};

/** The selection id of the picture, next to the text boxes' own ids. */
const ARTWORK = 'artwork';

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

const EFFECTS: { effect: TextEffect; label: string }[] = [
  { effect: 'none', label: 'ללא' },
  { effect: 'outline', label: 'קו מתאר' },
  { effect: 'shadow', label: 'צל' },
  { effect: 'glow', label: 'זוהר' },
];

/** Whether a colour is light, judged by its perceived brightness. */
function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

/** An effect colour that sets the text apart: dark around light text, and back. */
function contrastFor(effect: TextEffect, textColor: string): string {
  if (effect === 'shadow') return '#000000';
  return isLight(textColor) ? '#111111' : '#ffffff';
}

/**
 * The browser's version of the effects the API draws. Sizes are in em, the
 * same proportions of the font size the server uses, so the preview matches.
 */
function effectStyle(layer: TextLayer): CSSProperties {
  const c = layer.effectColor;

  switch (layer.effect) {
    case 'outline':
      return { WebkitTextStroke: `0.12em ${c}`, paintOrder: 'stroke fill' };
    case 'shadow':
      return { textShadow: `0.05em 0.06em 0.04em ${c}8c` };
    case 'glow':
      return { textShadow: `0 0 0.06em ${c}, 0 0 0.14em ${c}, 0 0 0.24em ${c}` };
    default:
      return {};
  }
}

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

/** One canvas for measuring text widths, shared by every editor. */
const measurer = document.createElement('canvas');

/**
 * The picture's size as fractions of the print area. It is fitted, without
 * cropping, into a box `scale` times the area, so a tall picture in a wide
 * area fills the height and leaves room at the sides. This is what the server
 * draws, so it is also what must stay inside the area.
 */
function fittedSize(scale: number, artRatio: number, areaRatio: number) {
  const boxRatio = areaRatio; // the box keeps the area's shape
  return artRatio > boxRatio
    ? { w: scale, h: (scale * areaRatio) / artRatio }
    : { w: (scale * artRatio) / areaRatio, h: scale };
}

/**
 * Keeps the picture's own edges inside the print area: its centre may move
 * only as far as half its fitted size from each edge. The server clamps the
 * same way, so the preview and the print file agree.
 */
function keepArtworkInside(p: Placement, artRatio: number, areaRatio: number): Placement {
  const { w, h } = fittedSize(p.scale, artRatio, areaRatio);
  return { ...p, x: clamp(p.x, w / 2, 1 - w / 2), y: clamp(p.y, h / 2, 1 - h / 2) };
}

let nextId = 0;
const newLayerId = () => `layer-${Date.now().toString(36)}-${(nextId += 1)}`;

/**
 * Everything the customer can change by hand, in one place: move and resize
 * the picture, and add, move and style text boxes. Saving makes one new version.
 */
export function DesignEditor({
  productImageUrl,
  printArea,
  artworkUrl,
  initialPlacement,
  initialLayers,
  fontOptions,
  busy,
  onCancel,
  onSave,
}: DesignEditorProps) {
  const [layers, setLayers] = useState<TextLayer[]>(initialLayers);
  const [placement, setPlacement] = useState<Placement>(initialPlacement);
  // Width over height of the picture, known once it has loaded.
  const [artRatio, setArtRatio] = useState<number | null>(null);
  const areaRatio = printArea.width / printArea.height;

  /** Clamps by the picture's real shape once known, by its box until then. */
  const keepArt = (p: Placement) => keepArtworkInside(p, artRatio ?? areaRatio, areaRatio);
  const [selectedId, setSelectedId] = useState<string | null>(
    artworkUrl ? ARTWORK : (initialLayers[0]?.id ?? null),
  );
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);

  const areaRef = useRef<HTMLDivElement>(null);
  const dragging = useRef<string | null>(null);
  const artworkColors = useArtworkColors(artworkUrl);

  const selected = layers.find((l) => l.id === selectedId) ?? null;
  const artworkSelected = selectedId === ARTWORK && Boolean(artworkUrl);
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
    setLayers((prev) => prev.map((l) => (l.id === id ? keepInside({ ...l, ...patch }) : l)));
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
      effect: 'none',
      effectColor: '#ffffff',
    };

    setLayers((prev) => [...prev, keepInside(layer)]);
    setSelectedId(layer.id);
  }

  function removeSelected() {
    if (!selected) return;
    setLayers((prev) => prev.filter((l) => l.id !== selected.id));
    setSelectedId(null);
  }

  /**
   * Keeps a text box's edges inside the print area: its centre may go only as
   * far as half its width (or height) from each side. The box is measured from
   * the text itself, so a bigger size, a longer line or a wider font pulls it
   * back in straight away.
   */
  function keepInside(layer: TextLayer): TextLayer {
    const area = areaRef.current?.getBoundingClientRect();
    const ctx = measurer.getContext('2d');
    if (!area || area.width === 0 || !ctx) return layer;

    const widthAt = (size: number) => {
      const fontPx = size * area.height;
      ctx.font = `${fontPx}px ${FONT_FAMILY[layer.font]}`;
      return ctx.measureText(layer.content || ' ').width + fontPx * 0.2;
    };

    // A line wider than the print area is made smaller until it fits, so the
    // editor shows what the server will print.
    let size = layer.size;
    const width = widthAt(size);
    if (width > area.width) {
      size = Math.max(0.03, Math.floor((size * area.width * 0.98 * 1000) / width) / 1000);
    }

    const halfW = Math.min(0.5, widthAt(size) / area.width / 2);
    const halfH = Math.min(0.5, (size * area.height * 1.2) / area.height / 2);

    return {
      ...layer,
      size,
      x: clamp(layer.x, halfW, 1 - halfW),
      y: clamp(layer.y, halfH, 1 - halfH),
    };
  }

  function moveTo(id: string, clientX: number, clientY: number) {
    const area = areaRef.current?.getBoundingClientRect();
    if (!area) return;

    const x = (clientX - area.left) / area.width;
    const y = (clientY - area.top) / area.height;

    if (id === ARTWORK) {
      setPlacement((prev) => keepArt({ ...prev, x, y }));
    } else {
      update(id, { x, y });
    }
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLElement>, id: string) {
    if (busy) return;
    event.stopPropagation();
    dragging.current = id;
    setSelectedId(id);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (dragging.current) moveTo(dragging.current, event.clientX, event.clientY);
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLElement>) {
    dragging.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  const cleaned = layers
    .map((l) => ({ ...l, content: l.content.trim() }))
    .filter((l) => l.content.length > 0);

  return (
    <div className="placer editor-overlay" role="dialog" aria-label="עריכה">
      <div className="placer__panel editor">
        <header className="placer__head editor__head">
          <h2 className="placer__title">עריכה</h2>
          <button className="placer__close" type="button" onClick={onCancel} aria-label="סגירה">
            ✕
          </button>
        </header>

        <div className="editor__body">
          {/* The canvas column is a size container, so the stage can be as large
              as fits while keeping the product photo's proportions. */}
          <div className="editor__canvas">
            <div
              className="placer__stage texter__stage"
              style={natural ? { width: `min(100cqw, calc(100cqh * ${natural.w / natural.h}))` } : undefined}
            >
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
                      className={artworkSelected ? 'texter__artwork is-selected' : 'texter__artwork'}
                      src={artworkUrl}
                      alt="העיצוב"
                      draggable={false}
                      style={(() => {
                        const { w, h } = fittedSize(placement.scale, artRatio ?? areaRatio, areaRatio);
                        return {
                          width: `${w * 100}%`,
                          height: `${h * 100}%`,
                          left: `${placement.x * 100}%`,
                          top: `${placement.y * 100}%`,
                        };
                      })()}
                      onLoad={(e) => {
                        const ratio = e.currentTarget.naturalWidth / e.currentTarget.naturalHeight;
                        setArtRatio(ratio);
                        setPlacement((prev) => keepArtworkInside(prev, ratio, areaRatio));
                      }}
                      onDragStart={(e) => e.preventDefault()}
                      onPointerDown={(e) => handlePointerDown(e, ARTWORK)}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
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
                        ...effectStyle(layer),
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
          </div>

          <aside className="editor__tools">
            <p className="placer__hint">
              לחצו על העיצוב או על טקסט כדי לבחור אותו, וגררו כדי להזיז. האפשרויות כאן
              משתנות לפי מה שנבחר.
            </p>

            <div className="texter__controls">
              {artworkSelected ? (
                <>
                  <label className="placer__slider">
                    <span>גודל העיצוב</span>
                    <input
                      id="design-editor-artwork-size"
                      type="range"
                      min={10}
                      max={100}
                      value={Math.round(placement.scale * 100)}
                      disabled={busy}
                      onChange={(e) =>
                        setPlacement((prev) =>
                          keepArt({ ...prev, scale: Number(e.target.value) / 100 }),
                        )
                      }
                    />
                    <span className="placer__value">{Math.round(placement.scale * 100)}%</span>
                  </label>
                  <div className="texter__row">
                    <button
                      className="btn btn--ghost"
                      type="button"
                      disabled={busy}
                      onClick={() => setPlacement({ x: 0.5, y: 0.5, scale: 1 })}
                    >
                      איפוס מיקום וגודל
                    </button>
                  </div>
                </>
              ) : selected ? (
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

                  <div className="texter__effects" role="group" aria-label="אפקט">
                    {EFFECTS.map(({ effect, label }) => (
                      <button
                        key={effect}
                        type="button"
                        className={selected.effect === effect ? 'texter__effect is-active' : 'texter__effect'}
                        aria-pressed={selected.effect === effect}
                        disabled={busy}
                        onClick={() =>
                          update(selected.id, {
                            effect,
                            effectColor: contrastFor(effect, selected.color),
                          })
                        }
                      >
                        {label}
                      </button>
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
                  {artworkUrl
                    ? 'לחצו על העיצוב או על טקסט כדי לערוך אותו.'
                    : layers.length === 0
                      ? 'עוד אין טקסט. הוסיפו תיבה ראשונה.'
                      : 'לחצו על טקסט כדי לערוך אותו.'}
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

            <div className="placer__actions editor__actions">
              <button className="btn btn--ghost" type="button" onClick={onCancel} disabled={busy}>
                ביטול
              </button>
              <button
                className="btn btn--primary"
                type="button"
                onClick={() => onSave({ placement, layers: cleaned })}
                disabled={busy}
              >
                {busy ? 'שומר…' : 'שמירה'}
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
