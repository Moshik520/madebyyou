import { describe, expect, it } from 'vitest';

import { isDarkColor, printedOnLine, productColorOf } from './product-color.js';

const black = { name: 'שחור', hex: '#1c1c1c' };
const white = { name: 'לבן', hex: '#f5f5f2' };

describe('isDarkColor', () => {
  it('tells dark products from light ones', () => {
    expect(isDarkColor(black.hex)).toBe(true);
    expect(isDarkColor(white.hex)).toBe(false);
  });
});

describe('productColorOf', () => {
  it('uses the picked colour, then the first colour, then none', () => {
    expect(productColorOf({ color: white, product: { colors: [black, white] } })).toBe(white);
    expect(productColorOf({ color: null, product: { colors: [black, white] } })).toBe(black);
    expect(productColorOf({ color: null, product: { colors: [] } })).toBeNull();
  });
});

describe('printedOnLine', () => {
  it('keeps the drawing in full colour and separates it with an outer contour', () => {
    const onBlack = printedOnLine(black)!;
    expect(onBlack).toContain('full, rich, saturated colours');
    expect(onBlack).toContain('Do not lighten');
    expect(onBlack).toContain('thin clean white contour around the outer silhouette');

    expect(printedOnLine(white)).toContain('dark grey contour');
  });

  it('keeps a logo in its own colours', () => {
    const line = printedOnLine(black, true)!;
    expect(line).toContain('Keep every colour of the logo');
    expect(line).not.toContain('saturated');
  });

  it('says nothing for a product with no colour', () => {
    expect(printedOnLine(null)).toBeNull();
  });
});
