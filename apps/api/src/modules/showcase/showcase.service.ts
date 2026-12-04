import { BadRequestError, ForbiddenError, NotFoundError } from '../../platform/errors.js';
import { prisma } from '../../platform/prisma.js';
import { localStorageProvider } from '../../providers/storage/local.provider.js';
import { publicName } from './public-name.js';
import type { SharePostInput } from './showcase.schema.js';

const PAGE_SIZE = 48;

const postSelect = {
  id: true,
  text: true,
  createdAt: true,
  designVersionId: true,
  user: { select: { name: true } },
  designVersion: {
    select: {
      mockup: { select: { storageKey: true } },
      project: { select: { product: { select: { name: true, slug: true } } } },
    },
  },
} as const;

type PostRow = {
  id: string;
  text: string;
  createdAt: Date;
  designVersionId: string;
  user: { name: string | null };
  designVersion: {
    mockup: { storageKey: string } | null;
    project: { product: { name: string; slug: string } };
  };
};

function toPostDto(post: PostRow) {
  const mockup = post.designVersion.mockup;

  return {
    id: post.id,
    designVersionId: post.designVersionId,
    text: post.text,
    authorName: publicName(post.user.name),
    productName: post.designVersion.project.product.name,
    productSlug: post.designVersion.project.product.slug,
    imageUrl: mockup ? localStorageProvider.publicUrl(mockup.storageKey) : null,
    createdAt: post.createdAt,
  };
}

/** The public page: newest first, without posts an admin hid. */
export async function listPosts() {
  const posts = await prisma.showcasePost.findMany({
    where: { hidden: false, designVersion: { mockupAssetId: { not: null } } },
    orderBy: { createdAt: 'desc' },
    take: PAGE_SIZE,
    select: postSelect,
  });

  return posts.map(toPostDto);
}

/** The signed-in customer's own posts, hidden ones included, so they can manage them. */
export async function listMyPosts(userId: string) {
  const posts = await prisma.showcasePost.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: postSelect,
  });

  return posts.map(toPostDto);
}

/**
 * Shares one of the customer's own versions, or updates the words on it if it
 * is already shared. One post per version.
 */
export async function shareVersion(userId: string, versionId: string, input: SharePostInput) {
  // The page is public and a guest is anonymous, so only real accounts post.
  const author = await prisma.user.findUnique({ where: { id: userId }, select: { isGuest: true } });

  if (author?.isGuest) {
    throw new ForbiddenError('שיתוף בעמוד הלקוחות פתוח לחשבונות רשומים בלבד');
  }

  const version = await prisma.designVersion.findFirst({
    where: { id: versionId, project: { userId } },
    select: { id: true, mockupAssetId: true },
  });

  if (!version) {
    throw new NotFoundError('Design version not found');
  }

  if (!version.mockupAssetId) {
    throw new BadRequestError('לגרסה הזו אין הדמיה לשיתוף');
  }

  const post = await prisma.showcasePost.upsert({
    where: { designVersionId: version.id },
    create: { userId, designVersionId: version.id, text: input.text },
    update: { text: input.text },
    select: postSelect,
  });

  return toPostDto(post);
}

/** Removes a post. Only its author can. */
export async function deletePost(userId: string, postId: string): Promise<void> {
  const { count } = await prisma.showcasePost.deleteMany({ where: { id: postId, userId } });

  if (count === 0) {
    throw new NotFoundError('Post not found');
  }
}
