import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  parseTextLayers,
  printCanvasSize,
  renderMockup,
  renderPrint,
  type TextLayer,
} from './compositor.js';

const printArea = { x: 100, y: 50, width: 300, height: 400 };

const layer: TextLayer = {
  id: 'a',
  content: 'יום הולדת 60 שמח',
  font: 'rubik',
  color: '#1a6ea8',
  x: 0.5,
  y: 0.5,
  size: 0.1,
  effect: 'none',
  effectColor: '#ffffff',
};

/** Counts pixels that are not fully transparent. */
async function inkedPixels(png: Buffer): Promise<number> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  let count = 0;

  for (let i = info.channels - 1; i < data.length; i += info.channels) {
    if (data[i] > 0) count += 1;
  }

  return count;
}

describe('printCanvasSize', () => {
  it('keeps the print area shape at print resolution', () => {
    expect(printCanvasSize(printArea)).toEqual({ width: 1800, height: 2400 });
    expect(printCanvasSize({ ...printArea, width: 800 })).toEqual({ width: 2400, height: 1200 });
  });
});

describe('renderPrint', () => {
  it('is empty for a design with no artwork and no text', async () => {
    const print = await renderPrint({ artwork: null, printArea });
    expect(await inkedPixels(print)).toBe(0);
  });

  it('draws Hebrew text with a bundled font', async () => {
    const print = await renderPrint({ artwork: null, textLayers: [layer], printArea });
    const meta = await sharp(print).metadata();

    expect(meta.width).toBe(1800);
    expect(await inkedPixels(print)).toBeGreaterThan(1000);
  });

  it('shrinks a line wider than the print area instead of failing', async () => {
    const long = { ...layer, content: 'א'.repeat(80), size: 0.5 };
    await expect(
      renderPrint({ artwork: null, textLayers: [long], printArea }),
    ).resolves.toBeInstanceOf(Buffer);
  });
});

describe('text effects', () => {
  it.each(['outline', 'shadow', 'glow'] as const)('draws a %s around the letters', async (effect) => {
    const plain = await renderPrint({ artwork: null, textLayers: [layer], printArea });
    const styled = await renderPrint({
      artwork: null,
      textLayers: [{ ...layer, effect, effectColor: '#000000' }],
      printArea,
    });

    expect(await inkedPixels(styled)).toBeGreaterThan(await inkedPixels(plain));
  });
});

describe('renderMockup', () => {
  it('returns an image the size of the product photo', async () => {
    const productImage = await sharp({
      create: { width: 500, height: 500, channels: 3, background: '#ffffff' },
    }).png().toBuffer();
    const print = await renderPrint({ artwork: null, textLayers: [layer], printArea });

    const mockup = await renderMockup({ productImage, print, printArea });
    const meta = await sharp(mockup).metadata();

    expect([meta.width, meta.height]).toEqual([500, 500]);
  });
});

describe('parseTextLayers', () => {
  it('drops a stored value that is not valid layers', () => {
    expect(parseTextLayers([{ content: 'x' }])).toEqual([]);
    expect(parseTextLayers([layer])).toEqual([layer]);
  });

  it('reads layers saved before effects existed as having none', () => {
    const { effect: _effect, effectColor: _color, ...old } = layer;
    expect(parseTextLayers([old])).toEqual([layer]);
  });
});
