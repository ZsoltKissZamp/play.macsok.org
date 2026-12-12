// The API. Every change to a location runs the rules in shared/logic.ts inside
// storage.updateLocation, so two people can never take the same table.
import { Hono } from 'hono';
import type { AppConfig } from './config';
import { createContext } from './context';
import { middleware } from './middleware';
import { adminLocationsRoutes } from './routes/adminLocations';
import { adminTablesRoutes } from './routes/adminTables';
import { adminUsersRoutes } from './routes/adminUsers';
import { authRoutes } from './routes/auth';
import { barRoutes } from './routes/bar';
import { cronRoutes } from './routes/cron';
import { eventDayRoutes } from './routes/eventDay';
import { eventsRoutes } from './routes/events';
import { feedbackRoutes } from './routes/feedback';
import { gamesRoutes } from './routes/games';
import { locationsRoutes } from './routes/locations';
import { meRoutes } from './routes/me';
import { photosRoutes } from './routes/photos';
import { picturesRoutes } from './routes/pictures';
import { tableTypesRoutes } from './routes/tableTypes';
import { tablesRoutes } from './routes/tables';

export type { AppConfig } from './config';

export function createApp(cfg: AppConfig): Hono {
  const app = new Hono();
  const ctx = createContext(cfg);
  middleware(app, ctx);
  authRoutes(app, ctx);
  meRoutes(app, ctx);
  locationsRoutes(app, ctx);
  picturesRoutes(app, ctx);
  feedbackRoutes(app, ctx);
  photosRoutes(app, ctx);
  tablesRoutes(app, ctx);
  gamesRoutes(app, ctx);
  barRoutes(app, ctx);
  adminLocationsRoutes(app, ctx);
  tableTypesRoutes(app, ctx);
  adminTablesRoutes(app, ctx);
  adminUsersRoutes(app, ctx);
  eventsRoutes(app, ctx);
  eventDayRoutes(app, ctx);
  cronRoutes(app, ctx);
  return app;
}
