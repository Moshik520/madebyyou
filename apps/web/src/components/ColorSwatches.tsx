import type { ProductColor } from '../lib/api';
import './ColorSwatches.css';

type ColorSwatchesProps = {
  colors: ProductColor[];
  selectedId: string | null;
  onSelect: (color: ProductColor) => void;
  disabled?: boolean;
  size?: 'small' | 'large';
};

/**
 * The colours a product comes in, as round swatches. Nothing is shown when
 * there is only one colour, since there is nothing to choose.
 */
export function ColorSwatches({
  colors,
  selectedId,
  onSelect,
  disabled = false,
  size = 'small',
}: ColorSwatchesProps) {
  if (colors.length < 2) return null;

  const selected = selectedId ?? colors[0]?.id;

  return (
    <div className={`swatches swatches--${size}`} role="group" aria-label="צבע המוצר">
      {colors.map((color) => (
        <button
          key={color.id}
          type="button"
          className={color.id === selected ? 'swatch is-active' : 'swatch'}
          style={{ background: color.hex }}
          title={color.name}
          aria-label={color.name}
          aria-pressed={color.id === selected}
          disabled={disabled}
          onClick={() => onSelect(color)}
        />
      ))}
    </div>
  );
}
