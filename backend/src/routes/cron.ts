import { Router } from 'express';
import { runDunningJob } from '../jobs/dunningJob.js';
import { verifyCronSecret } from '../middleware/verifyCronSecret.js';

export const cronRouter = Router();

cronRouter.post('/dunning', verifyCronSecret, async (_req, res) => {
  const summary = await runDunningJob();
  res.status(200).json(summary);
});
