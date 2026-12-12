// Where the data is kept: MySQL/MariaDB in production, memory (optionally a JSON file) for
// development and tests.
//
// Each location is one JSON document, changed under a row lock, so the booking rules
// (shared/logic.ts) always see a consistent picture. Users are one row each; the log is
// append-only.
export { type EventQuery, type PlayEventQuery, type StoredImage, type Storage, type GameQuery } from './types';
export { memoryStorage } from './memory';
export { mysqlStorage } from './mysql';
