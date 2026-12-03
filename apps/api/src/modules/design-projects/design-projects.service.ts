import { prisma } from '../../platform/prisma.js';
import { BadRequestError, NotFoundError } from '../../platform/errors.js';
import type { CreateDesignProjectInput } from './design-projects.schema.js';

const projectSelect = {
  id: true,
  title: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  colorId: true,
  product: {
    // printArea is exposed so the browser can preview placement locally
    // before asking the server to render the real mockup.
    select: {
      id: true,
      slug: true,
      name: true,
      imageUrl: true,
      printArea: true,
      colors: {
        select: { id: true, name: true, hex: true, imageUrl: true },
        orderBy: { sortOrder: 'asc' },
      },
    },
  },
} as const;

export async function createDesignProject(
  userId: string,
  input: CreateDesignProjectInput,
) {
  const product = await prisma.product.findFirst({
    where: {
      isActive: true,
      OR: [{ id: input.productId }, { slug: input.productId }],
    },
    select: { id: true, name: true, colors: { select: { id: true } } },
  });

  if (!product) {
    throw new NotFoundError('Product not found');
  }

  // Only a colour this product comes in.
  if (input.colorId && !product.colors.some((c) => c.id === input.colorId)) {
    throw new BadRequestError('Unknown colour for this product');
  }

  return prisma.designProject.create({
    data: {
      userId,
      productId: product.id,
      colorId: input.colorId ?? null,
      title: input.title ?? `New ${product.name} design`,
    },
    select: projectSelect,
  });
}

export async function listDesignProjects(userId: string) {
  return prisma.designProject.findMany({
    where: { userId },
    select: projectSelect,
    orderBy: { updatedAt: 'desc' },
  });
}

export async function getDesignProject(userId: string, projectId: string) {
  const project = await prisma.designProject.findFirst({
    where: {
      id: projectId,
      userId,
    },
    select: projectSelect,
  });

  if (!project) {
    throw new NotFoundError('Design project not found');
  }

  return project;
}

