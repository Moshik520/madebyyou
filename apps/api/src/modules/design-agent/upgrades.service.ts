import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import {
  parsePrintArea,
  parseTextLayers,
  renderMockup,
  renderPrint,
  type TextLayer,
} from '../../platform/compositor.js';
import { config } from '../../platform/config.js';
import { BadRequestError, NotFoundError } from '../../platform/errors.js';
import { logger } from '../../platform/logger.js';
import { prisma } from '../../platform/prisma.js';
import { productColorOf } from '../../platform/product-color.js';
import { FREE_IMAGE_PROVIDERS, imageEditProvider } from '../../providers/image/index.js';
import { llmProvider } from '../../providers/llm/index.js';
import type { DesignBrief, UpgradePick } from '../../providers/llm/types.js';
import { localStorageProvider } from '../../providers/storage/local.provider.js';
import {
  COLOR_FOR_PROMPT,
  assertImageBudget,
  composeDesign,
  loadProductImage,
  loadVersion,
  placementOf,
  productPhotoOf,
  saveVersion,
} from './design-pipeline.js';
import {
  UPGRADE_OPTIONS,
  applyTextLayout,
  buildUpgradePrompt,
  resolvePicks,
  upgradeStyle,
  type UpgradeStyle,
} from './upgrade-catalog.js';
import { withProjectLease } from './project-lease.js';

const ARTWORK_SIZE = 1024;

/**
 * The customer's text keeps its words, position and size, and takes the
 * style's look: font, colour and an effect that makes it read on the picture.
 */
function restyle(layers: TextLayer[], style: UpgradeStyle): TextLayer[] {
  return layers.map((layer) => ({
    ...layer,
    font: style.font,
    color: style.textColor,
    effect: style.textEffect,
    effectColor: style.effectColor,
  }));
}

/** Rounds in this design that paid for new images. Reused rounds are free. */
export function paidUpgradeRounds(projectId: string): Promise<number> {
  return prisma.upgradeRound.count({
    where: { projectId, previews: { some: { provider: { notIn: FREE_IMAGE_PROVIDERS } } } },
  });
}

/**
 * The upgrades already made for this exact artwork, from its latest round.
 * Frames and effects do not depend on the text, so after the customer adds or
 * edits text the same three styles are shown again, with the text, for free.
 */
async function previousUpgrades(projectId: string, artworkAssetId: string | null) {
  const round = await prisma.upgradeRound.findFirst({
    where: { projectId, baseVersion: { artworkAssetId } },
    orderBy: { createdAt: 'desc' },
    select: {
      previews: {
        select: {
          style: true,
          artworkAssetId: true,
          artwork: { select: { storageKey: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  return (round?.previews ?? []).flatMap((p) => {
    const style = upgradeStyle(p.style);
    return style ? [{ style, artworkAssetId: p.artworkAssetId, artwork: p.artwork }] : [];
  });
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
/** Three upgrade previews for a version. One model request at a time per design. */
export function createUpgradeRound(userId: string, projectId: string, versionId: string) {
  return withProjectLease(userId, projectId, () => makeUpgradeRound(userId, projectId, versionId));
}

async function makeUpgradeRound(userId: string, projectId: string, versionId: string) {
  const project = await prisma.designProject.findFirst({
    where: { id: projectId, userId },
    select: {
      purpose: true,
      color: { select: { imageUrl: true, name: true, hex: true } },
      product: { select: { imageUrl: true, printArea: true, colors: COLOR_FOR_PROMPT } },
      conversation: { select: { id: true } },
    },
  });

  if (!project?.conversation) {
    throw new NotFoundError('Design project not found');
  }

  const source = await loadVersion(userId, projectId, versionId);
  const brief = source.brief as DesignBrief;
  const placement = placementOf(brief);
  const printArea = parsePrintArea(project.product.printArea);
  const productImage = await loadProductImage(productPhotoOf(project));
  const color = productColorOf(project);

  type Planned = {
    style: UpgradeStyle;
    /** Artwork already made for this style, when it can be reused. */
    reuse: { assetId: string | null; data: Buffer | null } | null;
  };

  // The agent judges the design as the customer sees it: text included, on the
  // product's colour, cropped to the print area so text positions still map
  // to 0..1 of what it sees.
  const seen = async () => {
    const print = await renderPrint({
      artwork: source.artworkData,
      placement,
      textLayers: source.textLayers,
      printArea,
    });
    const mockup = await renderMockup({ productImage, print, printArea });

    return sharp(mockup)
      .extract({ left: printArea.x, top: printArea.y, width: printArea.width, height: printArea.height })
      .png()
      .toBuffer();
  };

  const agentInput = {
    purpose: project.purpose,
    productColor: color,
    options: UPGRADE_OPTIONS,
    textLayers: source.textLayers.map(({ id, content, x, y, size }) => ({ id, content, x, y, size })),
  };

  let planned: Planned[];
  let picks: UpgradePick[] = [];
  const previous = await previousUpgrades(projectId, source.artworkAssetId);

  if (previous.length > 0) {
    planned = await Promise.all(
      previous.map(async (p) => ({
        style: p.style,
        reuse: {
          assetId: p.artworkAssetId,
          data: p.artwork ? await localStorageProvider.read(p.artwork.storageKey) : null,
        },
      })),
    );

    // Same frames as before, so only the text needs the agent's eye.
    if (source.textLayers.length > 0) {
      picks = await llmProvider.pickUpgrades({
        ...agentInput,
        image: await seen(),
        fixedStyles: planned.map((p) => p.style.id),
      });
    }
  } else {
    const paid =
      Boolean(source.artworkData) && !FREE_IMAGE_PROVIDERS.includes(imageEditProvider.name);

    if (paid) {
      if ((await paidUpgradeRounds(projectId)) >= config.UPGRADE_ROUNDS_PER_DESIGN) {
        throw new BadRequestError(
          `אפשר לקבל עד ${config.UPGRADE_ROUNDS_PER_DESIGN} סבבי שדרוג לכל עיצוב. אפשר לפתוח צ'אט חדש.`,
        );
      }

      await assertImageBudget(userId, 3);
    }

    picks = await llmProvider.pickUpgrades({ ...agentInput, image: await seen() });

    planned = resolvePicks(picks.map((p) => p.id)).map((style) => ({ style, reuse: null }));
  }

  /** The text for one style: restyled, and placed where the agent suggested. */
  const textFor = (style: UpgradeStyle) =>
    applyTextLayout(
      restyle(source.textLayers, style),
      picks.find((p) => p.id === style.id)?.textLayout ?? [],
    );

  // The edits run side by side. One failure costs one preview, not all.
  const results = await Promise.allSettled(
    planned.map(async ({ style, reuse }) => {
      let artwork: Buffer | null = reuse?.data ?? null;
      let artworkAssetId = reuse?.assetId ?? null;
      let provider = 'none';

      if (!reuse && source.artworkData) {
        const raw = await imageEditProvider.edit({
          image: source.artworkData,
          prompt: buildUpgradePrompt(style, color),
          width: ARTWORK_SIZE,
          height: ARTWORK_SIZE,
        });
        artwork = await sharp(raw).trim().png().toBuffer();
        artworkAssetId = (await storeAsset(userId, 'ARTWORK', `upgrade/${projectId}`, artwork)).id;
        provider = imageEditProvider.name;
      }

      const textLayers = textFor(style);

      const { mockup } = await composeDesign({
        artwork,
        placement,
        textLayers,
        printArea,
        productImage,
      });

      const mockupAsset = await storeAsset(userId, 'MOCKUP', `upgrade/${projectId}`, mockup);

      return {
        style: style.id,
        provider,
        artworkAssetId,
        mockupAssetId: mockupAsset.id,
        textLayers,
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

  const hasText = source.textLayers.length > 0;

  await prisma.$transaction(async (tx) => {
    const round = await tx.upgradeRound.create({
      data: { projectId, baseVersionId: source.id, previews: { create: previews } },
      select: { id: true },
    });

    await tx.message.create({
      data: {
        conversationId: project.conversation!.id,
        role: 'ASSISTANT',
        content: hasText
          ? 'הכנתי שלוש הצעות לשדרוג, כולל הטקסט. הציור עצמו לא השתנה. בחרו אחת, או הישארו עם הגרסה הזו.'
          : 'הכנתי שלוש הצעות לשדרוג. הציור עצמו לא השתנה, רק המסגרת והאפקטים. בחרו אחת, או הישארו עם הגרסה הזו.',
        upgradeRoundId: round.id,
      },
    });
  });
}

/**
 * The text exactly as the preview showed it. Previews made before the agent
 * arranged text stored none, so those fall back to a plain restyle.
 */
function shownText(stored: unknown, base: TextLayer[], style: UpgradeStyle): TextLayer[] {
  const layers = parseTextLayers(stored);
  return layers.length === base.length ? layers : restyle(base, style);
}

/** Turns the picked preview into a version. Nothing is generated again. */
export async function selectUpgrade(userId: string, projectId: string, previewId: string) {
  const preview = await prisma.upgradePreview.findFirst({
    where: { id: previewId, round: { projectId, project: { userId } } },
    select: {
      style: true,
      provider: true,
      textLayers: true,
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
  const project = await prisma.designProject.findFirst({
    where: { id: projectId, userId },
    select: { color: { select: { name: true, hex: true } }, product: { select: { colors: COLOR_FOR_PROMPT } } },
  });

  return saveVersion({
    userId,
    projectId,
    brief: source.brief as DesignBrief,
    textLayers: shownText(preview.textLayers, source.textLayers, style),
    provider: preview.provider,
    imagePrompt: buildUpgradePrompt(style, project ? productColorOf(project) : null),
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
