import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { ASSETS_ROOT, ASSETS_URL_PREFIX } from '../../platform/assets.js';
import {
  parsePrintArea,
  parseTextLayers,
  renderMockup,
  renderPrint,
  type PrintArea,
  type TextLayer,
} from '../../platform/compositor.js';
import { config } from '../../platform/config.js';
import { BadRequestError, NotFoundError } from '../../platform/errors.js';
import { prisma } from '../../platform/prisma.js';
import { assertUnderDailyLimit, dayAgo } from '../../providers/access.js';
import {
  FREE_IMAGE_PROVIDERS,
  imageEditProvider,
  imageGenProvider,
} from '../../providers/image/index.js';
import {
  buildEditPrompt,
  buildImagePrompt,
} from '../../providers/image/prompt-builder.js';
import {
  defaultPlacement,
  placementSchema,
  type DesignBrief,
  type ImageKind,
  type Placement,
} from '../../providers/llm/types.js';
import { localStorageProvider } from '../../providers/storage/local.provider.js';
import { productColorOf } from '../../platform/product-color.js';

/** The product's first colour, the fallback when the customer picked none. */
export const COLOR_FOR_PROMPT = {
  select: { name: true, hex: true },
  orderBy: { sortOrder: 'asc' },
  take: 1,
} as const;

const ARTWORK_SIZE = 1024;

export const versionSelect = {
  id: true,
  versionNumber: true,
  imagePrompt: true,
  provider: true,
  brief: true,
  textLayers: true,
  upgradeStyle: true,
  derivedFromVersionId: true,
  createdAt: true,
  artwork: { select: { storageKey: true } },
  mockup: { select: { storageKey: true } },
  print: { select: { storageKey: true } },
} as const;

type VersionRow = {
  id: string;
  versionNumber: number;
  imagePrompt: string | null;
  provider: string;
  brief: unknown;
  textLayers: unknown;
  upgradeStyle: string | null;
  derivedFromVersionId: string | null;
  createdAt: Date;
  artwork: { storageKey: string } | null;
  mockup: { storageKey: string } | null;
  print: { storageKey: string } | null;
};

const urlOf = (asset: { storageKey: string } | null) =>
  asset ? localStorageProvider.publicUrl(asset.storageKey) : null;

export function placementOf(brief: unknown): Placement {
  const parsed = placementSchema.safeParse(
    (brief as { placement?: unknown } | null)?.placement,
  );

  return parsed.success ? parsed.data : defaultPlacement;
}

export function toVersionDto(version: VersionRow) {
  return {
    id: version.id,
    versionNumber: version.versionNumber,
    imagePrompt: version.imagePrompt,
    provider: version.provider,
    placement: placementOf(version.brief),
    textLayers: parseTextLayers(version.textLayers),
    upgradeStyle: version.upgradeStyle,
    derivedFromVersionId: version.derivedFromVersionId,
    createdAt: version.createdAt,
    artworkUrl: urlOf(version.artwork),
    mockupUrl: urlOf(version.mockup),
    // Older versions predate the print file; their artwork is what prints.
    printUrl: urlOf(version.print) ?? urlOf(version.artwork),
  };
}

export type VersionDto = ReturnType<typeof toVersionDto>;

/** The agent can declare READY too early. The server decides for itself. */
function assertGeneratable(brief: DesignBrief, hasSourceImage: boolean): void {
  if (!brief.artworkSource) {
    throw new BadRequestError('עוד לא ברור אם לייצר עיצוב או להשתמש בתמונה שלך');
  }

  if (brief.artworkSource === 'GENERATE' && !brief.subject) {
    throw new BadRequestError('חסר תיאור של מה שיופיע בעיצוב');
  }

  if (brief.artworkSource !== 'GENERATE' && !hasSourceImage) {
    throw new BadRequestError('צריך להעלות תמונה כדי להמשיך');
  }
}

/**
 * The photo a design is drawn on: the chosen colour's, or the product's own
 * when no colour was picked. Every colour's photo is framed like the main one,
 * so the print area is the same for all of them.
 */
export function productPhotoOf(project: {
  product: { imageUrl: string };
  color: { imageUrl: string } | null;
}): string {
  return project.color?.imageUrl ?? project.product.imageUrl;
}

export async function loadProductImage(imageUrl: string): Promise<Buffer> {
  // Our own product photos live on disk — no network round-trip needed.
  if (imageUrl.startsWith(ASSETS_URL_PREFIX)) {
    const file = resolve(ASSETS_ROOT, imageUrl.slice(ASSETS_URL_PREFIX.length));

    if (!file.startsWith(ASSETS_ROOT)) {
      throw new Error(`Refusing to read outside the assets root: ${imageUrl}`);
    }

    return readFile(file);
  }

  const response = await fetch(imageUrl);

  if (!response.ok) {
    throw new Error(`Product image fetch failed with ${response.status}`);
  }

  return Buffer.from(await response.arrayBuffer());
}

/**
 * Paid image calls this user made in the last 24 hours. Derived versions (a
 * move, a text edit, a picked upgrade) reuse artwork and cost nothing, so only
 * original versions and upgrade previews count.
 */
async function paidImagesToday(userId: string): Promise<number> {
  const since = dayAgo();
  const paid = { notIn: FREE_IMAGE_PROVIDERS };

  const [versions, previews] = await Promise.all([
    prisma.designVersion.count({
      where: {
        createdAt: { gte: since },
        provider: paid,
        derivedFromVersionId: null,
        project: { userId },
      },
    }),
    prisma.upgradePreview.count({
      where: { createdAt: { gte: since }, provider: paid, round: { project: { userId } } },
    }),
  ]);

  return versions + previews;
}

/** Refuses a request that would take the user past the daily image limit. */
export async function assertImageBudget(userId: string, needed: number): Promise<void> {
  const used = await paidImagesToday(userId);

  assertUnderDailyLimit(
    used + needed - 1,
    config.DAILY_IMAGE_LIMIT,
    'הגעת למגבלת העיצובים היומית. אפשר להמשיך מחר.',
  );
}

async function storePng(
  userId: string,
  kind: 'ARTWORK' | 'MOCKUP' | 'PRINT',
  folder: string,
  data: Buffer,
) {
  const meta = await sharp(data).metadata();
  const storageKey = `${folder}/${randomUUID()}.png`;

  await localStorageProvider.put(storageKey, data, 'image/png');

  return {
    storageKey,
    data: {
      userId,
      kind,
      mimeType: 'image/png',
      width: meta.width ?? 0,
      height: meta.height ?? 0,
      bytes: data.length,
      storageKey,
    },
  };
}

/** Print file and mockup for one state of a design. Pure image work, no model. */
export async function composeDesign(input: {
  artwork: Buffer | null;
  placement: Placement;
  textLayers: TextLayer[];
  printArea: PrintArea;
  productImage: Buffer;
}) {
  const print = await renderPrint({
    artwork: input.artwork,
    placement: input.placement,
    textLayers: input.textLayers,
    printArea: input.printArea,
  });

  const mockup = await renderMockup({
    productImage: input.productImage,
    print,
    printArea: input.printArea,
  });

  return { print, mockup };
}

/**
 * Every version is saved through here, whatever produced it: a model, an
 * upload, a text edit, a move or an upgrade. It renders the print file and the
 * mockup from the same layers, so what the customer sees is what gets printed.
 *
 * Slow work (rendering, file writes) happens before the transaction opens.
 */
export async function saveVersion(input: {
  userId: string;
  projectId: string;
  brief: DesignBrief;
  textLayers: TextLayer[];
  provider: string;
  imagePrompt: string | null;
  /** The artwork bytes, and its asset id when it is already stored. */
  artwork: { data: Buffer; assetId: string | null } | null;
  derivedFromVersionId?: string | null;
  upgradeStyle?: string | null;
}) {
  const { userId, projectId } = input;

  const project = await prisma.designProject.findFirst({
    where: { id: projectId, userId },
    select: {
      colorId: true,
      color: { select: { imageUrl: true } },
      product: { select: { imageUrl: true, printArea: true } },
    },
  });

  if (!project) {
    throw new NotFoundError('Design project not found');
  }

  const { print, mockup } = await composeDesign({
    artwork: input.artwork?.data ?? null,
    placement: input.brief.placement,
    textLayers: input.textLayers,
    printArea: parsePrintArea(project.product.printArea),
    productImage: await loadProductImage(productPhotoOf(project)),
  });

  const newArtwork =
    input.artwork && !input.artwork.assetId
      ? await storePng(userId, 'ARTWORK', `artwork/${projectId}`, input.artwork.data)
      : null;
  const printFile = await storePng(userId, 'PRINT', `print/${projectId}`, print);
  const mockupFile = await storePng(userId, 'MOCKUP', `mockup/${projectId}`, mockup);

  const version = await prisma.$transaction(async (tx) => {
    const artworkAssetId = newArtwork
      ? (await tx.asset.create({ data: newArtwork.data, select: { id: true } })).id
      : (input.artwork?.assetId ?? null);

    const printAsset = await tx.asset.create({ data: printFile.data, select: { id: true } });
    const mockupAsset = await tx.asset.create({ data: mockupFile.data, select: { id: true } });

    const last = await tx.designVersion.findFirst({
      where: { projectId },
      orderBy: { versionNumber: 'desc' },
      select: { versionNumber: true },
    });

    const created = await tx.designVersion.create({
      data: {
        projectId,
        versionNumber: (last?.versionNumber ?? 0) + 1,
        brief: input.brief,
        imagePrompt: input.imagePrompt,
        artworkAssetId,
        mockupAssetId: mockupAsset.id,
        printAssetId: printAsset.id,
        provider: input.provider,
        textLayers: input.textLayers,
        upgradeStyle: input.upgradeStyle ?? null,
        colorId: project.colorId,
        derivedFromVersionId: input.derivedFromVersionId ?? null,
      },
      select: versionSelect,
    });

    await tx.designProject.update({
      where: { id: projectId },
      data: { currentVersionId: created.id, status: 'READY', brief: input.brief },
    });

    return created;
  });

  return toVersionDto(version);
}

/**
 * A new design from the brief: generated from text, transformed from the
 * upload, or the upload as-is. `artworkSource` decides which capability runs,
 * or whether any model runs at all.
 */
export async function createDesignVersion(input: {
  userId: string;
  projectId: string;
  brief: DesignBrief;
  imageKind: ImageKind | null;
}) {
  const { userId, projectId, brief } = input;

  const project = await prisma.designProject.findFirst({
    where: { id: projectId, userId },
    select: {
      sourceAsset: { select: { storageKey: true } },
      color: { select: { name: true, hex: true } },
      product: { select: { colors: COLOR_FOR_PROMPT } },
    },
  });

  if (!project) {
    throw new NotFoundError('Design project not found');
  }

  // What the print sits on, so the image model keeps the design visible on it.
  const color = productColorOf(project);

  assertGeneratable(brief, Boolean(project.sourceAsset));

  const usesModel = brief.artworkSource !== 'UPLOAD';
  const provider =
    brief.artworkSource === 'UPLOAD_TRANSFORM' ? imageEditProvider : imageGenProvider;

  if (usesModel && !FREE_IMAGE_PROVIDERS.includes(provider.name)) {
    await assertImageBudget(userId, 1);
  }

  // ---- produce the artwork (slow; no database locks held here) ----
  let raw: Buffer;
  let providerName: string;
  let prompt: string | null = null;

  if (brief.artworkSource === 'GENERATE') {
    prompt = buildImagePrompt(brief, color);
    raw = await imageGenProvider.generate({ prompt, width: ARTWORK_SIZE, height: ARTWORK_SIZE });
    providerName = imageGenProvider.name;
  } else {
    const source = await localStorageProvider.read(project.sourceAsset!.storageKey);

    if (brief.artworkSource === 'UPLOAD_TRANSFORM') {
      prompt = buildEditPrompt(brief, input.imageKind ?? 'OTHER', color);
      raw = await imageEditProvider.edit({
        image: source,
        prompt,
        width: ARTWORK_SIZE,
        height: ARTWORK_SIZE,
      });
      providerName = imageEditProvider.name;
    } else {
      // UPLOAD — the user's own picture, used as-is. No model, no cost.
      raw = source;
      providerName = 'none';
    }
  }

  // Generated art sits on a large transparent canvas, so a big part of the file
  // is empty margin. Trimming makes the artwork's bounds equal the design's. It
  // is harmless on a photo, which has nothing to trim.
  const artwork = await sharp(raw).trim().png().toBuffer();

  return saveVersion({
    userId,
    projectId,
    brief,
    textLayers: [],
    provider: providerName,
    imagePrompt: prompt,
    artwork: { data: artwork, assetId: null },
  });
}

/** The empty starting point of a text-only design. */
export function createTextOnlyVersion(input: {
  userId: string;
  projectId: string;
  brief: DesignBrief;
}) {
  return saveVersion({
    ...input,
    textLayers: [],
    provider: 'none',
    imagePrompt: null,
    artwork: null,
  });
}

/** Loads a version of this user's project, with what it takes to derive from it. */
export async function loadVersion(userId: string, projectId: string, versionId: string) {
  const version = await prisma.designVersion.findFirst({
    where: { id: versionId, projectId, project: { userId } },
    select: {
      id: true,
      brief: true,
      textLayers: true,
      imagePrompt: true,
      provider: true,
      upgradeStyle: true,
      artworkAssetId: true,
      artwork: { select: { storageKey: true } },
    },
  });

  if (!version) {
    throw new NotFoundError('Design version not found');
  }

  return {
    ...version,
    textLayers: parseTextLayers(version.textLayers),
    artworkData: version.artwork
      ? await localStorageProvider.read(version.artwork.storageKey)
      : null,
  };
}

/**
 * A move, a resize or a text edit. The artwork is reused as-is and only the
 * print file and mockup are re-rendered, so this costs nothing and takes
 * milliseconds. The result is a new version rather than an edit, which keeps
 * every version immutable and gives the customer an undo trail.
 */
export async function deriveVersion(input: {
  userId: string;
  projectId: string;
  versionId: string;
  placement?: Placement;
  textLayers?: TextLayer[];
}) {
  const source = await loadVersion(input.userId, input.projectId, input.versionId);
  const brief = source.brief as DesignBrief;

  return saveVersion({
    userId: input.userId,
    projectId: input.projectId,
    brief: { ...brief, placement: input.placement ?? placementOf(brief) },
    textLayers: input.textLayers ?? source.textLayers,
    provider: source.provider,
    imagePrompt: source.imagePrompt,
    artwork:
      source.artworkData && source.artworkAssetId
        ? { data: source.artworkData, assetId: source.artworkAssetId }
        : null,
    derivedFromVersionId: source.id,
    upgradeStyle: source.upgradeStyle,
  });
}
