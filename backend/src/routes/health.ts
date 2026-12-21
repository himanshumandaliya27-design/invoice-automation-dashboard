import { Router } from 'express';
import { checkGotenbergHealth } from '../services/gotenberg.js';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  const gotenberg = await checkGotenbergHealth();
  res.status(200).json({
    status: 'ok',
    uptime: Math.round(process.uptime()),
    gotenberg,
  });
});
