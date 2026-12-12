// Feedback from the users.
import type { Id } from './common';

/** Feedback: what it is about, and how much a user may send. */
export const FEEDBACK_KINDS = ['bug', 'idea', 'other'] as const;

export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const MAX_FEEDBACK_TEXT = 2000;
export const MAX_FEEDBACK_IMAGES = 3;

/** Feedback a user may send a day (against floods; real feedback is a few). */
export const FEEDBACK_PER_DAY = 10;

/** A user's feedback (a bug, an idea): only the admins see it. */
export interface Feedback {
  id: Id;
  userId: Id;
  kind: FeedbackKind;
  text: string;
  /** Pictures (screenshots) with it: StoredImage ids of kind 'feedback'. */
  imageIds: Id[];
  /** The page it was sent from, and the device (browser, screen): to reproduce a bug. */
  page?: string;
  device?: string;
  createdAt: number;
  /** An admin dealt with it. */
  doneAt?: number;
}
