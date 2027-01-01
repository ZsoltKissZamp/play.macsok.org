// The rules of the place: who may take, extend, queue for a table. Pure functions over a
// location document; the server runs them inside a transaction on that document.
//
// Nothing here is scheduled: a table's state (free / waiting for the bar / busy / offered to
// someone in the queue) is worked out from the bookings and the queue every time it is read.
//
// A booking starts as a request (pending): the player shows a QR code at the bar, and the
// clock starts only when the bar approves it, handing over the ball at the same time.
export { MIN, statusOf, bookingEnd, isRunning, isPending, lockOf, holdOf, nextHold, tableOf, runningBooking, pendingBooking, holdingBooking, queueOf, type Offer, offerState, takesPartAt, tableState } from './state';
export { photosShown, tableView, locationView, locationSummary, activityOf, sessionsOf } from './views';
export { bannedHere, checkPlayer, type BookRequest, book, extend, cancelOwn, endOwn, joinQueue, leaveQueue, addIntent, removeIntent } from './player';
export { bookingOf, approve, takeBackApproval, reject, setBall, staffEnd, lockTable, unlockTable, setBarOpen, hoursOf, dueByHours, closesAt } from './bar';
export { type Notice, noticesDue, takeNotices } from './notices';
export { upgradeDoc, prune } from './upkeep';
