import type { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../platform/errors.js';
import { sharePostSchema } from './showcase.schema.js';
import { deletePost, listMyPosts, listPosts, shareVersion } from './showcase.service.js';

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

export async function list(_req: Request, res: Response): Promise<void> {
  res.status(200).json({ posts: await listPosts() });
}

export async function mine(req: Request, res: Response): Promise<void> {
  res.status(200).json({ posts: await listMyPosts(requireUserId(req)) });
}

export async function share(req: Request, res: Response): Promise<void> {
  const input = sharePostSchema.parse(req.body);
  const post = await shareVersion(requireUserId(req), requireParam(req, 'versionId'), input);

  res.status(200).json({ post });
}

export async function remove(req: Request, res: Response): Promise<void> {
  await deletePost(requireUserId(req), requireParam(req, 'postId'));

  res.status(204).end();
}
