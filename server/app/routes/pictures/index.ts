// Pictures: serving them, profile pictures, a location's photos.
import type { Hono } from 'hono';
import type { Ctx } from '../../context';
import { photosRoutes } from './photos';
import { picturesRoutes } from './pictures';

export function pictureRoutes(app: Hono, ctx: Ctx) {
  picturesRoutes(app, ctx);
  photosRoutes(app, ctx);
}
