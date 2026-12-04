import { Decimal } from 'decimal.js';
import { prisma } from '../../platform/prisma.js';
import { BadRequestError, ConflictError, NotFoundError, PaymentRequiredError } from '../../platform/errors.js';
import { logger } from '../../platform/logger.js';
import { paymentProvider } from '../../providers/payment/index.js';
import { localStorageProvider } from '../../providers/storage/local.provider.js';

const orderSelect = {
  id: true,
  status: true,
  currency: true,
  subtotal: true,
  total: true,
  paymentRef: true,
  createdAt: true,
  items: {
    select: {
      id: true,
      productId: true,
      productName: true,
      productSlug: true,
      colorName: true,
      imageUrl: true,
      unitPrice: true,
      quantity: true,
      lineTotal: true,
    },
  },
} as const;

type DecimalLike = { toFixed(digits: number): string };

type OrderRow = {
  id: string;
  status: string;
  currency: string;
  subtotal: DecimalLike;
  total: DecimalLike;
  paymentRef: string | null;
  createdAt: Date;
  items: {
    id: string;
    productId: string;
    productName: string;
    productSlug: string;
    colorName: string | null;
    imageUrl: string;
    unitPrice: DecimalLike;
    quantity: number;
    lineTotal: DecimalLike;
  }[];
};

function toOrderDto(order: OrderRow) {
  return {
    ...order,
    subtotal: order.subtotal.toFixed(2),
    total: order.total.toFixed(2),
    items: order.items.map((item) => ({
      ...item,
      unitPrice: item.unitPrice.toFixed(2),
      lineTotal: item.lineTotal.toFixed(2),
    })),
  };
}

const cartSelect = {
  id: true,
  items: {
    select: {
      quantity: true,
      designVersionId: true,
      product: {
        select: {
          id: true,
          slug: true,
          name: true,
          imageUrl: true,
          basePrice: true,
          isActive: true,
        },
      },
      designVersion: {
        select: {
          versionNumber: true,
          mockup: { select: { storageKey: true } },
          color: { select: { name: true } },
        },
      },
    },
  },
} as const;

/**
 * Turns the cart into an order. Safe against the two ways checkout gets sent
 * twice:
 * - the same request again (a double click, a retry after a dropped
 *   connection): it carries the same idempotency key, so it gets back the
 *   order the first one created;
 * - two different requests at once (two open tabs): the cart row is locked for
 *   the length of the transaction, so the second waits, then finds the cart
 *   already empty.
 */
export async function createOrderFromCart(userId: string, idempotencyKey: string | null = null) {
  const existing = await findByIdempotencyKey(userId, idempotencyKey);
  if (existing) return existing;

  try {
    const order = await prisma.$transaction(
      async (tx) => {
        // Held until the transaction ends. A concurrent checkout for this user
        // waits here instead of reading the same cart.
        await tx.$queryRaw`SELECT id FROM carts WHERE "userId" = ${userId} FOR UPDATE`;

        // The request this one waited for may have been its own twin.
        if (idempotencyKey) {
          const created = await tx.order.findUnique({
            where: { userId_idempotencyKey: { userId, idempotencyKey } },
            select: orderSelect,
          });
          if (created) return created;
        }

        const cart = await tx.cart.findUnique({ where: { userId }, select: cartSelect });

        if (!cart || cart.items.length === 0) {
          throw new BadRequestError('Cart is empty');
        }

        const { subtotal, itemsData } = orderLines(cart.items);

        const created = await tx.order.create({
          data: {
            userId,
            idempotencyKey,
            subtotal: subtotal.toFixed(2),
            total: subtotal.toFixed(2),
            items: { create: itemsData },
          },
          select: orderSelect,
        });

        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

        return created;
      },
      // Waiting on the lock counts towards these limits.
      { maxWait: 10_000, timeout: 15_000 },
    );

    return toOrderDto(order);
  } catch (error) {
    // A twin with the same key got its insert in first: hand back its order.
    if (isUniqueConstraintError(error)) {
      const created = await findByIdempotencyKey(userId, idempotencyKey);
      if (created) return created;
    }
    throw error;
  }
}

async function findByIdempotencyKey(userId: string, idempotencyKey: string | null) {
  if (!idempotencyKey) return null;

  const order = await prisma.order.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey } },
    select: orderSelect,
  });

  return order ? toOrderDto(order) : null;
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

type CartItemRow = {
  quantity: number;
  designVersionId: string | null;
  product: {
    id: string;
    slug: string;
    name: string;
    imageUrl: string;
    // A Prisma Decimal: its string form is the exact value.
    basePrice: DecimalLike & { toString(): string };
    isActive: boolean;
  };
  designVersion: {
    versionNumber: number;
    mockup: { storageKey: string } | null;
    color: { name: string } | null;
  } | null;
};

/** The order lines, priced from the database, and their total. */
function orderLines(items: CartItemRow[]) {
  const unavailable = items.find((item) => !item.product.isActive);

  if (unavailable) {
    throw new BadRequestError(
      `"${unavailable.product.name}" is no longer available`,
    );
  }

  let subtotal = new Decimal(0);

  const itemsData = items.map((item) => {
    const unitPrice = new Decimal(item.product.basePrice.toString());
    const lineTotal = unitPrice.mul(item.quantity);

    subtotal = subtotal.add(lineTotal);

    const design = item.designVersion;

    return {
      productId: item.product.id,
      designVersionId: item.designVersionId,
      // The mockup is what the customer actually bought — snapshot that,
      // falling back to the catalogue photo for a plain product.
      productName: design
        ? `${item.product.name} — עיצוב ${design.versionNumber}`
        : item.product.name,
      productSlug: item.product.slug,
      colorName: design?.color?.name ?? null,
      imageUrl:
        design?.mockup
          ? localStorageProvider.publicUrl(design.mockup.storageKey)
          : item.product.imageUrl,
      unitPrice: unitPrice.toFixed(2),
      quantity: item.quantity,
      lineTotal: lineTotal.toFixed(2),
    };
  });

  return { subtotal, itemsData };
}

export async function listOrders(userId: string) {
  const orders = await prisma.order.findMany({
    where: { userId },
    select: orderSelect,
    orderBy: { createdAt: 'desc' },
  });

  return orders.map(toOrderDto);
}

export async function getOrder(userId: string, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId },
    select: orderSelect,
  });

  if (!order) {
    throw new NotFoundError('Order not found');
  }

  return toOrderDto(order);
}

// A payment stuck in PROCESSING this long (the server died mid-charge) may be
// picked up again, under the same idempotency key.
const STALE_PAYMENT_MS = 5 * 60 * 1000;

/**
 * Charges an order's card, at most once however many requests arrive.
 *
 * Reading the status and then charging would let two requests both see
 * PENDING and both charge. Instead each request tries to claim the order with
 * one conditional update ("set PROCESSING where it is still PENDING or
 * FAILED"). The database applies it to the row one request at a time, so only
 * one of them changes a row; the rest see the order already being paid.
 */
export async function payOrder(
  userId: string,
  orderId: string,
  cardToken: string,
) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId },
    select: { id: true, status: true },
  });

  if (!order) {
    throw new NotFoundError('Order not found');
  }

  // Idempotent: paying an already-paid order is a no-op, not an error.
  if (order.status === 'PAID') {
    return getOrder(userId, orderId);
  }

  const now = new Date();

  // A new attempt: the first one, or after a declined card.
  const fresh = await prisma.order.updateMany({
    where: { id: orderId, status: { in: ['PENDING', 'FAILED'] } },
    data: { status: 'PROCESSING', paymentStartedAt: now, paymentAttempt: { increment: 1 } },
  });

  // Or picking up an attempt whose outcome is unknown. Same attempt number, so
  // the provider sees the same key and will not charge a second time.
  const claimed =
    fresh.count === 1 ||
    (
      await prisma.order.updateMany({
        where: {
          id: orderId,
          status: 'PROCESSING',
          paymentStartedAt: { lt: new Date(now.getTime() - STALE_PAYMENT_MS) },
        },
        data: { paymentStartedAt: now },
      })
    ).count === 1;

  if (!claimed) {
    const current = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { status: true },
    });

    if (current.status === 'PAID') return getOrder(userId, orderId);
    if (current.status === 'PROCESSING') {
      throw new ConflictError('התשלום על ההזמנה כבר בתהליך');
    }
    throw new BadRequestError(`Order cannot be paid while it is ${current.status}`);
  }

  // This request owns the payment now.
  const payment = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { total: true, currency: true, paymentAttempt: true },
  });

  let result;

  try {
    result = await paymentProvider.charge({
      orderId,
      amount: payment.total.toFixed(2),
      currency: payment.currency,
      cardToken,
      idempotencyKey: `${orderId}:${payment.paymentAttempt}`,
    });
  } catch (error) {
    // The charge may or may not have gone through. Keep the order claimed but
    // let the next request resume it at once, under the same key.
    await prisma.order.updateMany({
      where: { id: orderId, status: 'PROCESSING' },
      data: { paymentStartedAt: new Date(0) },
    });
    throw error;
  }

  await prisma.order.update({
    where: { id: orderId },
    data: {
      status: result.status === 'succeeded' ? 'PAID' : 'FAILED',
      paymentRef: result.reference,
    },
  });

  logger.info(
    {
      orderId,
      provider: paymentProvider.name,
      reference: result.reference,
      attempt: payment.paymentAttempt,
      result: result.status,
    },
    'payment attempt',
  );

  if (result.status === 'failed') {
    throw new PaymentRequiredError(result.failureReason);
  }

  return getOrder(userId, orderId);
}
