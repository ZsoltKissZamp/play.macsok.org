// Locations: their page, their tables with the games played there, the bar.
import type { Hono } from 'hono';
import type { Ctx } from '../../context';
import { barRoutes } from './bar';
import { gamesRoutes } from './games';
import { locationsRoutes } from './locations';
import { tablesRoutes } from './tables';

export function locationRoutes(app: Hono, ctx: Ctx) {
  locationsRoutes(app, ctx);
  tablesRoutes(app, ctx);
  gamesRoutes(app, ctx);
  barRoutes(app, ctx);
}
