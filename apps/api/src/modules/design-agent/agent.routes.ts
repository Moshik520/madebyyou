import { Router } from 'express';
import { authenticate } from '../auth/auth.middleware.js';
import {
  getChat,
  postColor,
  postMessage,
  postCurrentVersion,
  postMode,
  postSelectUpgrade,
  postSource,
  postSourceAction,
  postUpgrades,
  putDesign,
} from './agent.controller.js';

export const designAgentRouter = Router();

// Open to every session, anonymous ones included; what a session may spend on
// models is held by the shared budget in providers/spend.ts.
designAgentRouter.use(authenticate);

designAgentRouter.get('/:projectId/conversation', getChat);
designAgentRouter.post('/:projectId/messages', postMessage);
designAgentRouter.post('/:projectId/mode', postMode);
designAgentRouter.post('/:projectId/color', postColor);
designAgentRouter.post('/:projectId/source', postSource);
designAgentRouter.post('/:projectId/source-action', postSourceAction);
designAgentRouter.put('/:projectId/versions/:versionId/design', putDesign);
designAgentRouter.post('/:projectId/versions/:versionId/upgrades', postUpgrades);
designAgentRouter.post('/:projectId/versions/:versionId/current', postCurrentVersion);
designAgentRouter.post('/:projectId/upgrades/:previewId/select', postSelectUpgrade);
