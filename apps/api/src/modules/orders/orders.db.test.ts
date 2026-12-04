import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../platform/prisma.js';
import { paymentProvider } from '../../providers/payment/index.js';
import { createOrderFromCart, payOrder } from './orders.service.js';

/**
 * Checkout and payment under concurrent requests, against a real Postgres:
 * a double click, a retried request or two open tabs must never create two
 * orders or charge a card twice.
 */

let userId: string;
let productId: string;

async function fillCart(quantity = 1) {
  const cart = await prisma.cart.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
  await prisma.cartItem.create({
    data: { cartId: cart.id, productId, lineKey: `${productId}:none`, quantity },
  });
}

async function placeOrder() {
  await fillCart();
  return createOrderFromCart(userId, crypto.randomUUID());
}

beforeAll(async () => {
  const stamp = Date.now();
  const user = await prisma.user.create({
    data: { email: `orders-test-${stamp}@example.com`, passwordHash: 'not-used' },
  });
  userId = user.id;

  const product = await prisma.product.create({
    data: {
      slug: `test-mug-${stamp}`,
      name: 'Test Mug',
      description: 'A mug that only exists in this test.',
      basePrice: '20.00',
      imageUrl: '/assets/products/ceramic-mug.png',
      printArea: { x: 0, y: 0, width: 100, height: 100, shape: 'rect' },
    },
  });
  productId = product.id;
});

beforeEach(async () => {
  vi.restoreAllMocks();
  await prisma.orderItem.deleteMany({ where: { order: { userId } } });
  await prisma.order.deleteMany({ where: { userId } });
  await prisma.cartItem.deleteMany({ where: { cart: { userId } } });
});

afterAll(async () => {
  await prisma.orderItem.deleteMany({ where: { order: { userId } } });
  await prisma.order.deleteMany({ where: { userId } });
  await prisma.cart.deleteMany({ where: { userId } });
  await prisma.product.delete({ where: { id: productId } });
  await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
});

describe('checkout under concurrent requests', () => {
  it('a double click (same idempotency key) creates one order and returns it to every request', async () => {
    await fillCart();
    const key = crypto.randomUUID();

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => createOrderFromCart(userId, key)),
    );

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const ids = new Set(results.map((r) => (r.status === 'fulfilled' ? r.value.id : null)));
    expect(ids.size).toBe(1);
    expect(await prisma.order.count({ where: { userId } })).toBe(1);
  });

  it('two tabs (different keys) cannot turn one cart into two orders', async () => {
    await fillCart();

    await Promise.allSettled([
      createOrderFromCart(userId, crypto.randomUUID()),
      createOrderFromCart(userId, crypto.randomUUID()),
    ]);

    expect(await prisma.order.count({ where: { userId } })).toBe(1);
  });
});

describe('payment under concurrent requests', () => {
  it('charges the card once however many pay requests arrive together', async () => {
    const order = await placeOrder();
    const charge = vi.spyOn(paymentProvider, 'charge');

    await Promise.allSettled(
      Array.from({ length: 10 }, () => payOrder(userId, order.id, 'tok_visa')),
    );

    expect(charge).toHaveBeenCalledTimes(1);
    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved.status).toBe('PAID');
  });

  it('retries a payment whose outcome is unknown with the same key, so the provider can refuse to charge twice', async () => {
    const order = await placeOrder();
    const charge = vi
      .spyOn(paymentProvider, 'charge')
      .mockRejectedValueOnce(new Error('connection reset'));

    await expect(payOrder(userId, order.id, 'tok_visa')).rejects.toThrow();
    await payOrder(userId, order.id, 'tok_visa');

    expect(charge).toHaveBeenCalledTimes(2);
    const [first, second] = charge.mock.calls.map(([input]) => input);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
  });
});
