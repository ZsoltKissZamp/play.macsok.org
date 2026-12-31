// The API. Every change to a location runs the rules in shared/logic inside
// storage.updateLocation, so two people can never take the same table.
import { Hono } from 'hono';
import type { AppConfig } from './config';
import { createContext } from './context';
import { middleware } from './middleware';
import { accountRoutes } from './routes/account';
import { adminRoutes } from './routes/admin';
import { cronRoutes } from './routes/cron';
import { eventRoutes } from './routes/events';
import { locationRoutes } from './routes/locations';
import { pictureRoutes } from './routes/pictures';
import { problemRoutes } from './routes/problems';

export type { AppConfig } from './config';

export function createApp(cfg: AppConfig): Hono {
  const app = new Hono();
  const ctx = createContext(cfg);
  middleware(app, ctx);
  accountRoutes(app, ctx);
  locationRoutes(app, ctx);
  pictureRoutes(app, ctx);
  adminRoutes(app, ctx);
  eventRoutes(app, ctx);
  cronRoutes(app, ctx);
  problemRoutes(app, ctx);
  cfg.every?.(20_000, () => {
    ctx.inBackground(ctx.pushDue());
    ctx.inBackground(ctx.choresDue());
  });
  return app;
}
