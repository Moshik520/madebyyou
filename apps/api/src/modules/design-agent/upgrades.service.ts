import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import {
  parsePrintArea,
  renderPrint,
  type TextLayer,
} from '../../platform/compositor.js';
import { config } from '../../platform/config.js';
import { BadRequestError, NotFoundError } from '../../platform/errors.js';
import { logger } from '../../platform/logger.js';
import { prisma } from '../../platform/prisma.js';
import { FREE_IMAGE_PROVIDERS, imageEditProvider } from '../../providers/image/index.js';
import { llmProvider } from '../../providers/llm/index.js';
import type { DesignBrief } from '../../providers/llm/types.js';
import { localStorageProvider } from '../../providers/storage/local.provider.js';
import {
  assertImageBudget,
  composeDesign,
  loadProductImage,
  loadVersion,
  placementOf,
  saveVersion,
} from './design-pipeline.js';
import {
  UPGRADE_OPTIONS,
  buildUpgradePrompt,
  resolvePicks,
  upgradeStyle,
  type UpgradeStyle,
} from './upgrade-catalog.js';

const ARTWORK_SIZE = 1024;

/** The customer's text keeps its words and position and takes the style's look. */
function restyle(layers: TextLayer[], style: UpgradeStyle): TextLayer[] {
  return layers.map((layer) => ({ ...layer, font: style.font, color: style.textColor }));
}

async function storeAsset(
  userId: string,
  kind: 'ARTWORK' | 'MOCKUP',
  folder: string,
  data: Buffer,
) {
  const meta = await sharp(data).metadata();
  const storageKey = `${folder}/${randomUUID()}.png`;

  await localStorageProvider.put(storageKey, data, 'image/png');

  return prisma.asset.create({
    data: {
      userId,
      kind,
      mimeType: 'image/png',
      width: meta.width ?? 0,
      height: meta.height ?? 0,
      bytes: data.length,
      storageKey,
    },
    select: { id: true },
  });
}

/**
 * Three ready-made upgrades of a version. The agent looks at the design and
 * picks styles from the catalog; the image model adds the frame or effect
 * around the unchanged artwork; our code restyles the text. A text-only design
 * has no artwork, so its upgrades are text restyles only and cost nothing.
 */
export async function createUpgradeRound(userId: string, projectId: string, versionId: string) {
  const project = await prisma.designProject.findFirst({
    where: { id: projectId, userId },
    select: {
      purpose: true,
      product: { select: { imageUrl: true, printArea: true } },
      conversation: { select: { id: true } },
      _count: { select: { upgradeRounds: true } },
    },
  });

  if (!project?.conversation) {
    throw new NotFoundError('Design project not found');
  }

  if (project._count.upgradeRounds >= config.UPGRADE_ROUNDS_PER_DESIGN) {
    throw new BadRequestError(
      `אפשר לקבל עד ${config.UPGRADE_ROUNDS_PER_DESIGN} סבבי שדרוג לכל עיצוב. אפשר לפתוח צ'אט חדש.`,
    );
  }

  const source = await loadVersion(userId, projectId, versionId);
  const brief = source.brief as DesignBrief;
  const placement = placementOf(brief);
  const printArea = parsePrintArea(project.product.printArea);
  const paid = Boolean(source.artworkData) && !FREE_IMAGE_PROVIDERS.includes(imageEditProvider.name);

  if (paid) {
    await assertImageBudget(userId, 3);
  }

  // The agent judges the design as the customer sees it, text included.
  const seen = await renderPrint({
    artwork: source.artworkData,
    placement,
    textLayers: source.textLayers,
    printArea,
  });

  const styles = resolvePicks(
    await llmProvider.pickUpgrades({
      image: seen,
      purpose: project.purpose,
      options: UPGRADE_OPTIONS,
    }),
  );

  const productImage = await loadProductImage(project.product.imageUrl);

  // The three edits run side by side. One failure costs one preview, not all.
  const results = await Promise.allSettled(
    styles.map(async (style) => {
      let artwork: Buffer | null = null;

      if (source.artworkData) {
        const raw = await imageEditProvider.edit({
          image: source.artworkData,
          prompt: buildUpgradePrompt(style),
          width: ARTWORK_SIZE,
          height: ARTWORK_SIZE,
        });
        artwork = await sharp(raw).trim().png().toBuffer();
      }

      const { mockup } = await composeDesign({
        artwork,
        placement,
        textLayers: restyle(source.textLayers, style),
        printArea,
        productImage,
      });

      const artworkAsset = artwork
        ? await storeAsset(userId, 'ARTWORK', `upgrade/${projectId}`, artwork)
        : null;
      const mockupAsset = await storeAsset(userId, 'MOCKUP', `upgrade/${projectId}`, mockup);

      return {
        style: style.id,
        provider: artwork ? imageEditProvider.name : 'none',
        artworkAssetId: artworkAsset?.id ?? null,
        mockupAssetId: mockupAsset.id,
      };
    }),
  );

  const previews = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));

  for (const r of results) {
    if (r.status === 'rejected') logger.warn({ err: r.reason, projectId }, 'upgrade preview failed');
  }

  if (previews.length === 0) {
    throw new BadRequestError('לא הצלחנו להכין הצעות שדרוג. אפשר לנסות שוב.');
  }

  await prisma.$transaction(async (tx) => {
    const round = await tx.upgradeRound.create({
      data: { projectId, baseVersionId: source.id, previews: { create: previews } },
      select: { id: true },
    });

    await tx.message.create({
      data: {
        conversationId: project.conversation!.id,
        role: 'ASSISTANT',
        content: 'הכנתי שלוש הצעות לשדרוג. הציור עצמו לא השתנה, רק המסגרת, האפקטים והטקסט. בחרו אחת, או הישארו עם המקור.',
        upgradeRoundId: round.id,
      },
    });
  });
}

/** Turns the picked preview into a version. Nothing is generated again. */
export async function selectUpgrade(userId: string, projectId: string, previewId: string) {
  const preview = await prisma.upgradePreview.findFirst({
    where: { id: previewId, round: { projectId, project: { userId } } },
    select: {
      style: true,
      provider: true,
      artworkAssetId: true,
      artwork: { select: { storageKey: true } },
      round: { select: { baseVersionId: true } },
    },
  });

  const style = preview && upgradeStyle(preview.style);

  if (!preview || !style) {
    throw new NotFoundError('Upgrade not found');
  }

  const source = await loadVersion(userId, projectId, preview.round.baseVersionId);

  return saveVersion({
    userId,
    projectId,
    brief: source.brief as DesignBrief,
    textLayers: restyle(source.textLayers, style),
    provider: preview.provider,
    imagePrompt: buildUpgradePrompt(style),
    artwork:
      preview.artwork && preview.artworkAssetId
        ? {
            data: await localStorageProvider.read(preview.artwork.storageKey),
            assetId: preview.artworkAssetId,
          }
        : null,
    derivedFromVersionId: source.id,
    upgradeStyle: style.id,
  });
}
