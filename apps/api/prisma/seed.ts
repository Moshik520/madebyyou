import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { prisma } from '../src/platform/prisma.js';

/**
 * The colours each product comes in. A colour is seeded only when its photo is
 * in assets/products, so a new colour is added by dropping in a photo framed
 * like the main one (same print area) and running the seed again.
 */
const colors: Record<string, { name: string; hex: string; file: string }[]> = {
  'ceramic-mug': [
    { name: 'שחור', hex: '#1d1d1f', file: 'ceramic-mug.png' },
    { name: 'לבן', hex: '#f5f5f2', file: 'ceramic-mug-white.png' },
  ],
  'steel-bottle': [
    { name: 'שחור', hex: '#1d1d1f', file: 'steel-bottle.png' },
    { name: 'לבן', hex: '#f5f5f2', file: 'steel-bottle-white.png' },
  ],
  'mouse-pad': [
    { name: 'שחור', hex: '#1d1d1f', file: 'mousepad.png' },
    { name: 'לבן', hex: '#f5f5f2', file: 'mousepad-white.png' },
  ],
  'classic-tee': [
    { name: 'שחור', hex: '#1d1d1f', file: 'classic-tee.png' },
    { name: 'לבן', hex: '#f5f5f2', file: 'classic-tee-white.png' },
  ],
};

const photoExists = (file: string) =>
  existsSync(resolve(process.cwd(), 'assets', 'products', file));

const products = [
    {
    slug: 'classic-tee',
    name: 'Classic T-Shirt',
    description: '100% combed cotton, unisex fit. Soft, durable, everyday wear.',
    basePrice: '24.90',
    imageUrl: '/assets/products/classic-tee.png',
    printArea: { x: 300, y: 470, width: 420, height: 560, shape: 'rect' },
    isActive: false,
  },
  {
    slug: 'steel-bottle',
    name: 'Steel Bottle 500ml',
    description:
      'Matte insulated stainless steel bottle. Keeps drinks cold for 24 hours.',
    basePrice: '39.00',
    imageUrl: '/assets/products/steel-bottle.png',
    printArea: { x: 470, y: 580, width: 210, height: 500, shape: 'wrap' },
    isActive: true,
  },
  {
    slug: 'premium-hoodie',
    name: 'Premium Hoodie',
    description: 'Heavyweight fleece hoodie with kangaroo pocket and lined hood.',
    basePrice: '54.00',
    imageUrl: 'https://placehold.co/800x800/374151/ffffff?text=Hoodie',
    printArea: { x: 260, y: 260, width: 280, height: 300, shape: 'rect' },
    isActive: false,
  },
  {
    slug: 'ceramic-mug',
    name: 'Ceramic Mug 11oz',
    description:
      'Matte ceramic mug, 11oz. Dishwasher and microwave safe.',
    basePrice: '14.50',
    imageUrl: '/assets/products/ceramic-mug.png',
    printArea: { x: 310, y: 480, width: 440, height: 460, shape: 'wrap' },
    isActive: true,
  },
  {
    slug: 'mouse-pad',
    name: 'Mouse Pad',
    description:
      'Fabric-top mouse pad with stitched edges and a non-slip rubber base, 25 x 16 cm.',
    basePrice: '24.90',
    imageUrl: '/assets/products/mousepad.png',
    // Inside the stitched edge, kept clear of the rounded corners. Shot from
    // straight above, so the print is a flat rectangle like on the real pad.
    printArea: { x: 168, y: 456, width: 785, height: 490, shape: 'rect' },
    isActive: true,
  },
  {
    slug: 'art-poster-a2',
    name: 'Art Poster A2',
    description: 'Matte 200gsm poster print, 420 x 594 mm.',
    basePrice: '19.00',
    imageUrl: 'https://placehold.co/800x800/1e3a5f/ffffff?text=Poster',
    printArea: { x: 40, y: 40, width: 720, height: 720, shape: 'rect' },
    isActive: false,
  },
];

async function main() {
  for (const product of products) {
    const saved = await prisma.product.upsert({
      where: { slug: product.slug },
      update: product,
      create: product,
      select: { id: true },
    });

    const available = (colors[product.slug] ?? []).filter((c) => photoExists(c.file));

    for (const [index, color] of available.entries()) {
      const data = {
        hex: color.hex,
        imageUrl: `/assets/products/${color.file}`,
        sortOrder: index,
      };

      await prisma.productColor.upsert({
        where: { productId_name: { productId: saved.id, name: color.name } },
        update: data,
        create: { ...data, productId: saved.id, name: color.name },
      });
    }
  }

  console.log(`Seeded ${products.length} products`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
