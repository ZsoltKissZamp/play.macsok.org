// What the API returns. The server builds these views from the documents (shared/logic).
export { type TableState, type MyBooking, type TableView, type IntentView, type LocationView, type LocationSummary, type TableRes, type ReportView, type BarRes, type MyTablesRes, type UsageRes, type RankingRes, type ConfirmView } from './locations';
export { type Activity, type NowView, type MeUser, type MeRes } from './me';
export { type AdminLocationSummary, type AdminLocationRes, type EventView, type AdminUserView, type AdminUsersRes, type SignupStatsRes, type AdminFeedbackView, USER_FILTERS, type UserFilter, USER_SORTS, type UserSort, type LocationUserView, type TableTypesRes, type TableTypeView } from './admin';
export { type DeletedEvent, type PlayEventSummary, type Placing, type PlayEventParticipantView, type PlayEventView, type TournamentSummary, type TournamentRes, type ScreenRes, type CupView, type PlayQueueRow, type PlayQueueView, type PlayEventRes } from './events';
export { type TournamentPlace, type PlayedTable, type UserStats, type UserStatsRes } from './stats';
export { type GamePlayerView, type GameRowView, type GameRes, type MyGamesRes } from './games';
