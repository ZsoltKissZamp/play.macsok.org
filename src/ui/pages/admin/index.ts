// Setup and oversight: locations, tables and their QR stickers, users and their roles, the log. Admins
// see everything; a location's local admin sees its own location's setup, without the admins' parts.
// Both are tabs: of the home page (homeTabs) and of a location's page (locationTabs).
export { NewOwnLocationPage } from './own';
export { AdminHomeTabs } from './homeTabs';
export { AdminEvents } from './events';
export { DeletedLocation, useAdminParts } from './locationTabs';
