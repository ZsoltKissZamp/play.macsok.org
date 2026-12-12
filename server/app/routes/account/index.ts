// The user's account, and their feedback.
import type { Hono } from 'hono';
import type { Ctx } from '../../context';
import { authRoutes } from './auth';
import { feedbackRoutes } from './feedback';
import { meRoutes } from './me';
import { pushRoutes } from './push';

export function accountRoutes(app: Hono, ctx: Ctx) {
  authRoutes(app, ctx);
  meRoutes(app, ctx);
  feedbackRoutes(app, ctx);
  pushRoutes(app, ctx);
}
