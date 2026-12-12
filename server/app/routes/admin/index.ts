// Setup: locations, tables and their makes, users.
import type { Hono } from 'hono';
import type { Ctx } from '../../context';
import { adminLocationsRoutes } from './locations';
import { tableTypesRoutes } from './tableTypes';
import { adminTablesRoutes } from './tables';
import { adminUsersRoutes } from './users';

export function adminRoutes(app: Hono, ctx: Ctx) {
  adminLocationsRoutes(app, ctx);
  tableTypesRoutes(app, ctx);
  adminTablesRoutes(app, ctx);
  adminUsersRoutes(app, ctx);
}
