// Setup and oversight: locations, tables and their QR stickers, users and their roles, the log. Admins
// see everything; a location's local admin sees its own location's setup, without the admins' parts.
// The admins' page (AdminPage) and the management tab of a location's page (locationTabs).
export { NewOwnLocationPage } from './own';
export { AdminPage } from './AdminPage';
export { AdminEvents } from './events';
export { DeletedLocation, useAdminParts } from './locationTabs';
