// What the server asks of a storage; memory.ts and mysql.ts each do it.
import type { EventKind, Feedback, Game, Id, LocationDoc, LogEvent, PlayEvent, CustomSport, TableType, User } from '../../shared/types';

export interface EventQuery {
  locationId?: Id;
  tableId?: Id;
  userId?: Id;
  kinds?: EventKind[];
  from?: number;
  to?: number;
  limit?: number;
}

export interface PlayEventQuery {
  locationId?: Id;
  startsFrom?: number;
  startsBefore?: number;
  newestFirst?: boolean;
  limit?: number;
}

/** An uploaded picture: a profile picture, or a photo of a location or one of its tables. */
export interface StoredImage {
  id: Id;
  kind: 'avatar' | 'location' | 'table' | 'feedback' | 'report';
  /** The user (avatar, feedback) or the location (its and its tables' photos, fault reports). */
  ownerId: Id;
  /** JPEG bytes. */
  data: Uint8Array;
  createdAt: number;
}

/** Writes a line of the log along with the change being made: both are stored, or neither. */
type WriteLog = (e: LogEvent) => void;

/** Whatever is made (`log`) or changed (`logWith`) is stored together with its lines in the log: both, or neither. */
export interface Storage {
  /** Resolves if the storage answers, rejects if it does not. */
  ping(): Promise<void>;
  /** False if the email is taken; then `log` is not written either. */
  createUser(u: User, log?: LogEvent[]): Promise<boolean>;
  getUser(id: Id): Promise<User | null>;
  /** These users, in this order; the ones that do not exist are left out. */
  getUsers(ids: Id[]): Promise<User[]>;
  /** Who works at this location: its bar users (barOf) and local admins (managerOf); newest first. */
  usersOfLocation(locationId: Id): Promise<User[]>;
  getUserByEmail(email: string): Promise<User | null>;
  getUserByGoogle(sub: string): Promise<User | null>;
  updateUser(id: Id, fn: (u: User, logWith: WriteLog) => User): Promise<User | null>;
  /** Removes the account for good (the user asked; their traces elsewhere are anonymised first). */
  deleteUser(id: Id): Promise<void>;
  /** Whose account is marked for deletion (deletingAt), and is still there. */
  usersBeingDeleted(): Promise<User[]>;
  /** For the admins. Newest first; `q` matches name or email. */
  listUsers(q?: string, limit?: number): Promise<User[]>;
  /** For anyone else who searches: by name only, as a match on a part of an email gives the email away. Newest first. */
  usersByName(q: string, limit: number): Promise<User[]>;

  /** Read only, as the events' list: the documents may be shared between requests (frozen). */
  listLocations(): Promise<LocationDoc[]>;
  getLocation(id: Id): Promise<LocationDoc | null>;
  createLocation(doc: LocationDoc, log?: LogEvent[]): Promise<void>;
  /** Changes one location atomically: `fn` changes the document it gets and returns a result. */
  updateLocation<R>(id: Id, fn: (doc: LocationDoc, logWith: WriteLog) => R): Promise<{ doc: LocationDoc; result: R } | null>;
  /** The location a table QR token belongs to. */
  locationOfQr(token: string): Promise<Id | null>;

  /** Gatherings (tournaments, club nights); by start time. */
  /** By start time: oldest first, or newest first with `newestFirst` (the archive). */
  listPlayEvents(q?: PlayEventQuery): Promise<PlayEvent[]>;
  getPlayEvent(id: Id): Promise<PlayEvent | null>;
  /** False if there is one with this id: that one stays as it is, and `log` is not written. */
  createPlayEvent(ev: PlayEvent, log?: LogEvent[]): Promise<boolean>;
  /** Changes one event atomically, like updateLocation. */
  updatePlayEvent<R>(id: Id, fn: (ev: PlayEvent, logWith: WriteLog) => R): Promise<{ ev: PlayEvent; result: R } | null>;

  /** For what is not told of a change stored here. */
  log(e: LogEvent): Promise<void>;
  /** Deletes the log before this time (the retention period); returns how many went. */
  purgeLog(before: number): Promise<number>;
  /** Newest first. */
  events(q: EventQuery): Promise<LogEvent[]>;

  putImage(img: StoredImage): Promise<void>;
  getImage(id: Id): Promise<StoredImage | null>;
  deleteImage(id: Id): Promise<void>;
  /** The ids of an owner's pictures, without reading the pictures themselves. */
  imageIds(ownerId: Id): Promise<Id[]>;
  /** The pictures stored from this time until that, without the pictures themselves. */
  imagesMade(from: number, before: number): Promise<Array<Pick<StoredImage, 'id' | 'kind' | 'ownerId'>>>;

  /** Users' feedback, for the admins. */
  createFeedback(f: Feedback): Promise<void>;
  /** Newest first; only this user's with `userId`. */
  listFeedback(q?: { userId?: Id; limit?: number }): Promise<Feedback[]>;
  updateFeedback(id: Id, fn: (f: Feedback) => Feedback): Promise<Feedback | null>;
  deleteFeedback(id: Id): Promise<void>;

  /** The table type catalog's own entries (the built-in ones are in shared/location/tableTypes.ts) and the requests. */
  listTableTypes(): Promise<TableType[]>;
  putTableType(t: TableType, log?: LogEvent[]): Promise<void>;
  deleteTableType(id: Id, log?: LogEvent[]): Promise<void>;

  /** The sports the admins added, the oldest first; the deleted ones too (deletedAt). */
  listSports(): Promise<CustomSport[]>;
  putSport(s: CustomSport, log?: LogEvent[]): Promise<void>;

  /** Games played at bookings (PLAN.md 16.), newest first. False if there is one with this id: that one stays as it is, and `log` is not written. */
  createGame(g: Game, log?: LogEvent[]): Promise<boolean>;
  getGame(id: Id): Promise<Game | null>;
  updateGame<R>(id: Id, fn: (g: Game, logWith: WriteLog) => R): Promise<{ game: Game; result: R } | null>;
  listGames(q: GameQuery): Promise<Game[]>;
  /** The local players' nicknames go from games before this time; returns how many changed. */
  clearLocalNames(before: number): Promise<number>;
}

export interface GameQuery {
  userId?: Id;
  bookingId?: Id;
  locationId?: Id;
  from?: number;
  limit?: number;
}
