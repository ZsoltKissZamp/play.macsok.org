// The rules of events (tournaments, club nights…): who may sign up, the waiting list, pairs,
// and the hold an event puts on its tables. Pure functions over an event document; the server
// runs them inside a transaction on that document.
export { isActive, isSignedUp, isInvited } from './common';
export { type EventInput, parseEventInput, createEvent, updateEvent, setStatus } from './editing';
export { MAX_INTERESTED, setAnnounced, interestOpen, addInterest, removeInterest, signUpInterested } from './interest';
export { holdOf, applyHold, checkHoldFree, checkNoCuts, cutForEvent, wrongHolds } from './hold';
export { promote, registrationOpen, register, leave, removeParticipant, invite, reminderDue, setPartner, checkInOpen, checkIn, addWalkIn } from './players';
export { parseTournamentInput, addTournament, tournamentOf, changeTournament, removeTournament, podiumOf, tournamentSummary, withoutUserIds } from './tournaments';
export { sideOf, reportsOf, disputedMatches, type ReportOutcome, resultConfirmOf, reportResult, setResultConfirm, clearMatch, checkResultSeen, checkNoDisputes, myMatch, OVERRUN_MS, tournamentsNow } from './results';
export { countsInStats, rankingListOf, statsOptional } from './statistics';
export { hasTableModel, modelsAt, modelsToChoose, renameTableModel, setTableModel, tableNameOf, withTableModels } from './tableChoice';
export { startMatch } from './start';
export { tossRuleOf, parseTossRule, tossesOf, tossOf, tossCoin, autoToss } from './toss';
export { eventSummary, eventView } from './views';
