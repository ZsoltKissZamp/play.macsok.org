// Events, and the day of an event.
import type { Hono } from 'hono';
import type { Ctx } from '../../context';
import { eventDayRoutes } from './eventDay';
import { eventsRoutes } from './events';

export function eventRoutes(app: Hono, ctx: Ctx) {
  eventsRoutes(app, ctx);
  eventDayRoutes(app, ctx);
}
