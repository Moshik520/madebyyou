import { Router } from 'express';
import { authenticate, requireAiAccess } from '../auth/auth.middleware.js';
import {
  getChat,
  placeVersion,
  postMessage,
  postMode,
  postSelectUpgrade,
  postSource,
  postSourceAction,
  postUpgrades,
  putText,
} from './agent.controller.js';

export const designAgentRouter = Router();

designAgentRouter.use(authenticate, requireAiAccess);

designAgentRouter.get('/:projectId/conversation', getChat);
designAgentRouter.post('/:projectId/messages', postMessage);
designAgentRouter.post('/:projectId/mode', postMode);
designAgentRouter.post('/:projectId/source', postSource);
designAgentRouter.post('/:projectId/source-action', postSourceAction);
designAgentRouter.post('/:projectId/versions/:versionId/placement', placeVersion);
designAgentRouter.put('/:projectId/versions/:versionId/text', putText);
designAgentRouter.post('/:projectId/versions/:versionId/upgrades', postUpgrades);
designAgentRouter.post('/:projectId/upgrades/:previewId/select', postSelectUpgrade);
