import type { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../platform/errors.js';
import {
  attachSourceSchema,
  chooseModeSchema,
  placeVersionSchema,
  sendMessageSchema,
  sourceActionSchema,
  textLayersBodySchema,
} from './agent.schema.js';
import {
  attachSource,
  chooseMode,
  chooseSourceAction,
  getConversation,
  sendMessage,
} from './agent.service.js';
import { deriveVersion } from './design-pipeline.js';
import { createUpgradeRound, selectUpgrade } from './upgrades.service.js';

function requireUserId(req: Request): string {
  if (!req.userId) throw new UnauthorizedError();
  return req.userId;
}

function requireParam(req: Request, name: string): string {
  const value = req.params[name];

  if (typeof value !== 'string' || value.length === 0) {
    throw new BadRequestError(`${name} is required`);
  }

  return value;
}

/**
 * Every action answers with the whole conversation, so the page always renders
 * the server's state instead of patching its own copy.
 */
async function respond(
  req: Request,
  res: Response,
  extra: Record<string, unknown> = {},
  status = 200,
): Promise<void> {
  const conversation = await getConversation(requireUserId(req), requireParam(req, 'projectId'));
  res.status(status).json({ ...conversation, ...extra });
}

export async function getChat(req: Request, res: Response): Promise<void> {
  await respond(req, res);
}

export async function postMessage(req: Request, res: Response): Promise<void> {
  const { content } = sendMessageSchema.parse(req.body);
  const result = await sendMessage(requireUserId(req), requireParam(req, 'projectId'), content);
  await respond(req, res, result, 201);
}

export async function postMode(req: Request, res: Response): Promise<void> {
  const { mode } = chooseModeSchema.parse(req.body);
  const result = await chooseMode(requireUserId(req), requireParam(req, 'projectId'), mode);
  await respond(req, res, result, 201);
}

export async function postSource(req: Request, res: Response): Promise<void> {
  const { assetId } = attachSourceSchema.parse(req.body);
  const result = await attachSource(requireUserId(req), requireParam(req, 'projectId'), assetId);
  await respond(req, res, result, 201);
}

export async function postSourceAction(req: Request, res: Response): Promise<void> {
  const { action } = sourceActionSchema.parse(req.body);
  const result = await chooseSourceAction(
    requireUserId(req),
    requireParam(req, 'projectId'),
    action,
  );
  await respond(req, res, result, 201);
}

export async function placeVersion(req: Request, res: Response): Promise<void> {
  const placement = placeVersionSchema.parse(req.body);

  await deriveVersion({
    userId: requireUserId(req),
    projectId: requireParam(req, 'projectId'),
    versionId: requireParam(req, 'versionId'),
    placement,
  });

  await respond(req, res, {}, 201);
}

export async function putText(req: Request, res: Response): Promise<void> {
  const { layers } = textLayersBodySchema.parse(req.body);

  await deriveVersion({
    userId: requireUserId(req),
    projectId: requireParam(req, 'projectId'),
    versionId: requireParam(req, 'versionId'),
    textLayers: layers,
  });

  await respond(req, res, {}, 201);
}

export async function postUpgrades(req: Request, res: Response): Promise<void> {
  await createUpgradeRound(
    requireUserId(req),
    requireParam(req, 'projectId'),
    requireParam(req, 'versionId'),
  );

  await respond(req, res, {}, 201);
}

export async function postSelectUpgrade(req: Request, res: Response): Promise<void> {
  await selectUpgrade(
    requireUserId(req),
    requireParam(req, 'projectId'),
    requireParam(req, 'previewId'),
  );

  await respond(req, res, {}, 201);
}
