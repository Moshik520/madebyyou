import { config } from '../../platform/config.js';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../../platform/errors.js';
import { fontOptionsFor } from '../../platform/fonts.js';
import { logger } from '../../platform/logger.js';
import { prisma } from '../../platform/prisma.js';
import { assertUnderDailyLimit, dayAgo } from '../../providers/access.js';
import { isPaidLlm, llmProvider } from '../../providers/llm/index.js';
import { productColorOf } from '../../platform/product-color.js';
import { buildSystemPrompt, type ProductContext } from '../../providers/llm/system-prompt.js';
import {
  designBriefSchema,
  emptyBrief,
  type AgentTurn,
  type DesignBrief,
} from '../../providers/llm/types.js';
import { localStorageProvider } from '../../providers/storage/local.provider.js';
import type { TextLayer } from '../../platform/compositor.js';
import {
  COLOR_FOR_PROMPT,
  createDesignVersion,
  createTextOnlyVersion,
  deriveVersion,
  toVersionDto,
  versionSelect,
  type VersionDto,
} from './design-pipeline.js';
import { upgradeStyle } from './upgrade-catalog.js';
import { paidUpgradeRounds, selectUpgrade } from './upgrades.service.js';
import type { Placement } from '../../providers/llm/types.js';
import { withProjectLease } from './project-lease.js';

const HISTORY_LIMIT = 30;

const messageSelect = {
  id: true,
  role: true,
  content: true,
  designVersionId: true,
  upgradeRoundId: true,
  createdAt: true,
} as const;

/** Whatever is in the Json column, coerced back into a valid brief. */
function parseBrief(value: unknown): DesignBrief {
  const result = designBriefSchema.safeParse(value);

  return result.success ? result.data : emptyBrief;
}

const projectSelect = {
  id: true,
  brief: true,
  mode: true,
  purpose: true,
  purposeCategory: true,
  imageKind: true,
  sourceAssetId: true,
  color: { select: { name: true, hex: true } },
  product: { select: { name: true, description: true, colors: COLOR_FOR_PROMPT } },
  conversation: { select: { id: true } },
} as const;

/** The product as the agent sees it, with the colour the design sits on. */
function productContext(project: Project): ProductContext {
  return {
    name: project.product.name,
    description: project.product.description,
    color: productColorOf(project),
  };
}

async function loadProject(userId: string, projectId: string) {
  const project = await prisma.designProject.findFirst({
    where: { id: projectId, userId },
    select: projectSelect,
  });

  if (!project) {
    throw new NotFoundError('Design project not found');
  }

  return project;
}

type Project = Awaited<ReturnType<typeof loadProject>>;

/** One conversation per project, created lazily. */
async function conversationOf(project: Project): Promise<string> {
  if (project.conversation) return project.conversation.id;

  const created = await prisma.conversation.create({
    data: { projectId: project.id },
    select: { id: true },
  });

  return created.id;
}

/** A second line of defence behind approval: real model calls are capped per day. */
async function assertMessageBudget(userId: string): Promise<void> {
  if (!isPaidLlm()) return;

  const sentToday = await prisma.message.count({
    where: {
      role: 'USER',
      createdAt: { gte: dayAgo() },
      conversation: { project: { userId } },
    },
  });

  assertUnderDailyLimit(
    sentToday,
    config.DAILY_MESSAGE_LIMIT,
    'הגעת למגבלת ההודעות היומית. אפשר להמשיך מחר.',
  );
}

async function addMessages(
  conversationId: string,
  messages: { role: 'USER' | 'ASSISTANT'; content: string; designVersionId?: string | null }[],
) {
  // Created one by one so their timestamps keep their order.
  for (const message of messages) {
    await prisma.message.create({ data: { conversationId, ...message } });
  }
}

/** Everything the chat page needs, in one read. */
export async function getConversation(userId: string, projectId: string) {
  const project = await prisma.designProject.findFirst({
    where: { id: projectId, userId },
    select: {
      brief: true,
      mode: true,
      purpose: true,
      purposeCategory: true,
      imageKind: true,
      currentVersionId: true,
      sourceAsset: { select: { id: true, storageKey: true } },
      conversation: {
        select: {
          messages: { select: messageSelect, orderBy: { createdAt: 'asc' } },
        },
      },
      versions: { select: versionSelect, orderBy: { versionNumber: 'asc' } },
      upgradeRounds: {
        select: {
          id: true,
          baseVersionId: true,
          previews: {
            select: { id: true, style: true, mockup: { select: { storageKey: true } } },
            orderBy: { createdAt: 'asc' },
          },
        },
      },
    },
  });

  if (!project) {
    throw new NotFoundError('Design project not found');
  }

  const brief = parseBrief(project.brief);
  const paidRounds = await paidUpgradeRounds(projectId);

  return {
    brief,
    mode: project.mode,
    purpose: project.purpose,
    purposeCategory: project.purposeCategory,
    imageKind: project.imageKind,
    currentVersionId: project.currentVersionId,
    sourceImage: project.sourceAsset
      ? {
          id: project.sourceAsset.id,
          url: localStorageProvider.publicUrl(project.sourceAsset.storageKey),
        }
      : null,
    fontOptions: fontOptionsFor(project.purposeCategory),
    upgradeRoundsLeft: Math.max(0, config.UPGRADE_ROUNDS_PER_DESIGN - paidRounds),
    messages: project.conversation?.messages ?? [],
    versions: project.versions.map(toVersionDto),
    upgradeRounds: project.upgradeRounds.map((round) => ({
      id: round.id,
      baseVersionId: round.baseVersionId,
      previews: round.previews.map((p) => ({
        id: p.id,
        style: p.style,
        label: upgradeStyle(p.style)?.label ?? p.style,
        mockupUrl: localStorageProvider.publicUrl(p.mockup.storageKey),
      })),
    })),
  };
}

/**
 * The customer's opening description. The agent reads out the purpose, a
 * category for font suggestions and whatever it already learned about the
 * design. Nothing is generated yet; the next step is choosing a path.
 */
async function runIntake(userId: string, project: Project, content: string) {
  const intake = await llmProvider.runIntake({ product: productContext(project), userMessage: content });
  const conversationId = await conversationOf(project);

  await prisma.designProject.update({
    where: { id: project.id },
    data: {
      purpose: intake.purpose,
      purposeCategory: intake.purposeCategory,
      brief: { ...intake.brief, artworkSource: null },
    },
  });

  await addMessages(conversationId, [
    { role: 'USER', content },
    { role: 'ASSISTANT', content: intake.reply },
  ]);

  return { turn: null, mentionsImage: intake.mentionsImage };
}

/**
 * One design turn. The agent declares intent; the server decides and executes.
 * The path the customer picked is the server's, so the agent cannot change it.
 */
async function runDesignTurn(
  userId: string,
  project: Project,
  content: string,
  artworkSource: 'GENERATE' | 'UPLOAD_TRANSFORM',
) {
  const conversationId = await conversationOf(project);
  const brief = { ...parseBrief(project.brief), artworkSource };

  const [versionCount, recent] = await Promise.all([
    prisma.designVersion.count({ where: { projectId: project.id } }),
    // The most recent messages, not the first ones.
    prisma.message.findMany({
      where: { conversationId },
      select: { role: true, content: true },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_LIMIT,
    }),
  ]);

  const turn: AgentTurn = await llmProvider.runTurn({
    systemPrompt: buildSystemPrompt(productContext(project)),
    history: recent.reverse(),
    brief,
    purpose: project.purpose,
    hasSourceImage: Boolean(project.sourceAssetId),
    imageKind: project.imageKind,
    versionCount,
    userMessage: content,
  });

  turn.brief = { ...turn.brief, artworkSource };

  let version: VersionDto | null = null;
  let replyText = turn.reply;

  if (turn.status === 'READY') {
    try {
      version = await createDesignVersion({
        userId,
        projectId: project.id,
        brief: turn.brief,
        imageKind: project.imageKind,
      });
    } catch (error) {
      logger.warn({ err: error, projectId: project.id }, 'design generation failed');

      // A failed generation must not break the conversation.
      replyText =
        error instanceof AppError
          ? `${turn.reply}\n\n(${error.message})`
          : `${turn.reply}\n\n(משהו השתבש בייצור העיצוב. אפשר לנסות שוב.)`;
    }
  }

  await prisma.designProject.update({
    where: { id: project.id },
    data: { brief: turn.brief },
  });

  await addMessages(conversationId, [
    { role: 'USER', content },
    { role: 'ASSISTANT', content: replyText, designVersionId: version?.id ?? null },
  ]);

  return { turn, mentionsImage: false };
}

/**
 * A typed message. Where it goes depends on where the conversation is: the
 * opening description, or a design conversation on one of the two paths that
 * have one. The other paths are driven by buttons.
 */
/** The customer's message. One model request at a time per design, see project-lease.ts. */
export function sendMessage(userId: string, projectId: string, content: string) {
  return withProjectLease(userId, projectId, () => answerMessage(userId, projectId, content));
}

async function answerMessage(userId: string, projectId: string, content: string) {
  const project = await loadProject(userId, projectId);
  await assertMessageBudget(userId);

  if (!project.purpose) {
    return runIntake(userId, project, content);
  }

  const brief = parseBrief(project.brief);

  if (project.mode === 'GENERATE') {
    return runDesignTurn(userId, project, content, 'GENERATE');
  }

  if (project.mode === 'UPLOAD' && brief.artworkSource === 'UPLOAD_TRANSFORM') {
    return runDesignTurn(userId, project, content, 'UPLOAD_TRANSFORM');
  }

  throw new BadRequestError('בשלב הזה ממשיכים בכפתורים שמעל תיבת ההודעה');
}

const MODE_LABEL = {
  GENERATE: 'ליצור מאפס',
  UPLOAD: 'להעלות תמונה שלי',
  TEXT: 'רק טקסט',
} as const;

/** The path the customer picked after the opening. Picked once per design. */
export async function chooseMode(
  userId: string,
  projectId: string,
  mode: 'GENERATE' | 'UPLOAD' | 'TEXT',
) {
  const project = await loadProject(userId, projectId);

  if (!project.purpose) {
    throw new BadRequestError('קודם ספרו לנו קצת על הרעיון');
  }

  if (project.mode) {
    throw new ConflictError("כבר נבחר מסלול לעיצוב הזה. אפשר לפתוח צ'אט חדש.");
  }

  await prisma.designProject.update({ where: { id: project.id }, data: { mode } });
  const conversationId = await conversationOf(project);

  if (mode === 'GENERATE') {
    await assertMessageBudget(userId);
    // The button press reads like a message, and the agent carries on from the
    // idea it already has instead of asking what to draw.
    return runDesignTurn(userId, { ...project, mode }, 'בחרתי ליצור עיצוב מאפס', 'GENERATE');
  }

  if (mode === 'UPLOAD') {
    await addMessages(conversationId, [
      { role: 'USER', content: MODE_LABEL.UPLOAD },
      { role: 'ASSISTANT', content: 'מעולה. בחרו תמונה מהמחשב או מהטלפון.' },
    ]);

    return { turn: null, mentionsImage: false };
  }

  const version = await createTextOnlyVersion({
    userId,
    projectId: project.id,
    brief: { ...parseBrief(project.brief), artworkSource: null },
  });

  await addMessages(conversationId, [
    { role: 'USER', content: MODE_LABEL.TEXT },
    {
      role: 'ASSISTANT',
      content: 'מעולה. לחצו על "טקסט" כדי לכתוב, לבחור פונט וצבע, ולמקם את הטקסט על המוצר.',
      designVersionId: version.id,
    },
  ]);

  return { turn: null, mentionsImage: false, openTextEditorFor: version.id };
}

const KIND_LABEL = {
  PERSON: 'תמונה של אדם',
  ANIMAL: 'תמונה של חיה',
  LOGO: 'לוגו',
  OTHER: 'תמונה',
} as const;

/**
 * Attaches the uploaded picture to the design. The agent looks at it and says
 * what it shows, which later decides how a transform is worded.
 */
/** The customer's uploaded photo, which the model looks at. One request at a time per design. */
export function attachSource(userId: string, projectId: string, assetId: string) {
  return withProjectLease(userId, projectId, () => classifySource(userId, projectId, assetId));
}

async function classifySource(userId: string, projectId: string, assetId: string) {
  const project = await loadProject(userId, projectId);

  if (project.mode !== 'UPLOAD') {
    throw new BadRequestError('העלאת תמונה פתוחה רק במסלול "להעלות תמונה"');
  }

  if (parseBrief(project.brief).artworkSource) {
    throw new ConflictError("כבר נבחר מה לעשות עם התמונה. אפשר לפתוח צ'אט חדש.");
  }

  // Only assets the user owns may be attached.
  const asset = await prisma.asset.findFirst({
    where: { id: assetId, userId, kind: 'UPLOAD' },
    select: { id: true, storageKey: true },
  });

  if (!asset) {
    throw new NotFoundError('Uploaded image not found');
  }

  const kind = await llmProvider.classifyImage(
    await localStorageProvider.read(asset.storageKey),
  );

  await prisma.designProject.update({
    where: { id: project.id },
    data: { sourceAssetId: asset.id, imageKind: kind },
  });

  await addMessages(await conversationOf(project), [
    { role: 'USER', content: 'העליתי תמונה' },
    {
      role: 'ASSISTANT',
      content: `קיבלתי ${KIND_LABEL[kind]}. מה תרצו לעשות איתה?`,
    },
  ]);

  return { turn: null, mentionsImage: false };
}

const ACTION_LABEL = {
  TRANSFORM: 'לשנות את התמונה',
  TEXT: 'להוסיף טקסט',
  AS_IS: 'כמו שהיא',
} as const;

/** What to do with the uploaded picture. Picked once per design. */
/** What to do with the uploaded photo; may make an image. One request at a time per design. */
export function chooseSourceAction(
  userId: string,
  projectId: string,
  action: 'TRANSFORM' | 'TEXT' | 'AS_IS',
) {
  return withProjectLease(userId, projectId, () => applySourceAction(userId, projectId, action));
}

async function applySourceAction(
  userId: string,
  projectId: string,
  action: 'TRANSFORM' | 'TEXT' | 'AS_IS',
) {
  const project = await loadProject(userId, projectId);
  const brief = parseBrief(project.brief);

  if (project.mode !== 'UPLOAD' || !project.sourceAssetId) {
    throw new BadRequestError('קודם צריך להעלות תמונה');
  }

  if (brief.artworkSource) {
    throw new ConflictError("כבר נבחר מה לעשות עם התמונה. אפשר לפתוח צ'אט חדש.");
  }

  if (action === 'TRANSFORM') {
    await assertMessageBudget(userId);
    return runDesignTurn(userId, project, 'בחרתי לשנות את התמונה', 'UPLOAD_TRANSFORM');
  }

  const version = await createDesignVersion({
    userId,
    projectId: project.id,
    brief: { ...brief, artworkSource: 'UPLOAD' },
    imageKind: project.imageKind,
  });

  await addMessages(await conversationOf(project), [
    { role: 'USER', content: ACTION_LABEL[action] },
    {
      role: 'ASSISTANT',
      content:
        action === 'TEXT'
          ? 'הנה התמונה על המוצר. לחצו על "טקסט" כדי להוסיף כיתוב.'
          : 'הנה התמונה על המוצר.',
      designVersionId: version.id,
    },
  ]);

  return {
    turn: null,
    mentionsImage: false,
    openTextEditorFor: action === 'TEXT' ? version.id : undefined,
  };
}

/**
 * Every change to a design is a new version and a new message, so the chat
 * reads as a history: earlier versions stay where they were, and the customer
 * can scroll back and pick one again.
 */
async function announce(userId: string, projectId: string, content: string, versionId: string) {
  const project = await loadProject(userId, projectId);

  await addMessages(await conversationOf(project), [
    { role: 'ASSISTANT', content, designVersionId: versionId },
  ]);
}

/** One save from the editor: the picture's place and size, and the text. */
export async function editDesign(
  userId: string,
  projectId: string,
  versionId: string,
  edit: { placement: Placement; layers: TextLayer[] },
) {
  const version = await deriveVersion({
    userId,
    projectId,
    versionId,
    placement: edit.placement,
    textLayers: edit.layers,
  });

  await announce(userId, projectId, 'עדכנתי את העיצוב.', version.id);
}

export async function chooseUpgrade(userId: string, projectId: string, previewId: string) {
  const version = await selectUpgrade(userId, projectId, previewId);
  const label = version.upgradeStyle ? upgradeStyle(version.upgradeStyle)?.label : null;

  await announce(
    userId,
    projectId,
    label ? `הנה העיצוב בסגנון "${label}".` : 'הנה העיצוב המשודרג.',
    version.id,
  );
}

/**
 * Picks an earlier version to carry on from. Its brief becomes the project's
 * again, so the next request to the agent starts from that design.
 */
export async function returnToVersion(userId: string, projectId: string, versionId: string) {
  const version = await prisma.designVersion.findFirst({
    where: { id: versionId, projectId, project: { userId } },
    select: { id: true, versionNumber: true, brief: true },
  });

  if (!version) {
    throw new NotFoundError('Design version not found');
  }

  await prisma.designProject.update({
    where: { id: projectId },
    data: { currentVersionId: version.id, brief: version.brief ?? undefined },
  });

  await announce(
    userId,
    projectId,
    `חזרנו לגרסה ${version.versionNumber}. אפשר להמשיך ממנה.`,
    version.id,
  );
}

/**
 * Puts the design on another colour of the product. The current version is
 * re-rendered on the new photo as a new version, with no model call, and the
 * chat says so.
 */
export async function chooseColor(userId: string, projectId: string, colorId: string) {
  const project = await prisma.designProject.findFirst({
    where: { id: projectId, userId },
    select: {
      currentVersionId: true,
      product: { select: { colors: { select: { id: true, name: true } } } },
    },
  });

  if (!project) {
    throw new NotFoundError('Design project not found');
  }

  const color = project.product.colors.find((c) => c.id === colorId);

  if (!color) {
    throw new BadRequestError('Unknown colour for this product');
  }

  await prisma.designProject.update({ where: { id: projectId }, data: { colorId } });

  if (project.currentVersionId) {
    const version = await deriveVersion({ userId, projectId, versionId: project.currentVersionId });
    await announce(userId, projectId, `החלפתי את הצבע ל${color.name}.`, version.id);
  }
}

