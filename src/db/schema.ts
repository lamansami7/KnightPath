import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  pgEnum,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  name: text("name").notNull().default("Guest Player"),
  chesscomUsername: text("chesscom_username"),
  lichessUsername: text("lichess_username"),
  avatar: text("avatar"),
  timezone: text("timezone").default("UTC"),
  dailyMinutes: integer("daily_minutes").default(30),
  theme: text("theme").default("dark"),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  isAnonymous: boolean("is_anonymous").default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  // Every authenticated request looks a session up by token hash; without
  // this index that is a sequential scan over all live sessions.
  uniqueIndex("sessions_token_hash_unique").on(t.tokenHash),
  index("sessions_expires_idx").on(t.expiresAt),
]);

export const gameSourceEnum = pgEnum("game_source", [
  "chesscom",
  "lichess",
  "manual",
  "file",
  "local",
]);

export const games = pgTable(
  "games",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    source: gameSourceEnum("source").notNull().default("manual"),
    externalId: text("external_id"),
    pgn: text("pgn").notNull(),
    startFen: text("start_fen"),
    whiteName: text("white_name"),
    blackName: text("black_name"),
    whiteRating: integer("white_rating"),
    blackRating: integer("black_rating"),
    result: text("result").notNull().default("*"),
    termination: text("termination"),
    timeControl: text("time_control"),
    eco: text("eco"),
    opening: text("opening"),
    date: timestamp("date", { withTimezone: true }),
    moveCount: integer("move_count").default(0),
    analyzed: boolean("analyzed").default(false),
    analysis: jsonb("analysis"),
    accuracyWhite: integer("accuracy_white"),
    accuracyBlack: integer("accuracy_black"),
    sourceUrl: text("source_url"),
    userColor: text("user_color"), // 'w' | 'b' | null
    playerName: text("player_name"),
    timeClass: text("time_class"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("games_user_idx").on(t.userId),
    uniqueIndex("games_user_external_unique").on(t.userId, t.externalId),
    index("games_user_date_idx").on(t.userId, t.date),
  ],
);

export const puzzleAttempts = pgTable(
  "puzzle_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    puzzleId: text("puzzle_id").notNull(),
    theme: text("theme"),
    rating: integer("rating"),
    solved: boolean("solved").notNull(),
    attempts: integer("attempts").default(1),
    timeMs: integer("time_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // Every dashboard / progress page loads a user's puzzle attempts
    // (src/app/api/progress/route.ts); this index turns that scan into a
    // direct lookup. Postgres does not auto-index foreign keys.
    index("puzzle_attempts_user_idx").on(t.userId),
  ],
);

export const exerciseProgress = pgTable("exercise_progress", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  kind: text("kind").notNull(), // puzzle | lesson | endgame | opening
  itemId: text("item_id").notNull(),
  completed: boolean("completed").default(false),
  score: integer("score"),
  bestResult: text("best_result"),
  attempts: integer("attempts").default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("exercise_progress_unique").on(t.userId, t.kind, t.itemId)]);

export const trainingLogs = pgTable(
  "training_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    activity: text("activity").notNull(), // tactics | review | endgames | openings | lessons | play
    minutes: integer("minutes").default(0),
    details: jsonb("details"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // The progress endpoint aggregates a user's training logs on every
    // request; previously this was an unindexed foreign-key scan.
    index("training_logs_user_idx").on(t.userId),
  ],
);

export const savedPositions = pgTable(
  "saved_positions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    name: text("name").notNull().default("Saved position"),
    fen: text("fen").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // The positions endpoint lists a user's saved positions by user_id;
    // this index backs that lookup (foreign keys are not auto-indexed).
    index("saved_positions_user_idx").on(t.userId),
  ],
);

export const onlineGameStatusEnum = pgEnum("online_game_status", [
  "waiting",
  "active",
  "finished",
]);

export const onlineGames = pgTable("online_games", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").unique().notNull(),
  whiteUserId: uuid("white_user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
  blackUserId: uuid("black_user_id").references(() => users.id, { onDelete: "cascade" }),
  whiteName: text("white_name").notNull(),
  blackName: text("black_name"),
  pgn: text("pgn").notNull().default(""),
  fen: text("fen").notNull().default("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"),
  status: onlineGameStatusEnum("status").notNull().default("waiting"),
  result: text("result").default("*"),
  rematchBy: uuid("rematch_by"),
  rematchCode: text("rematch_code"),
  timeControl: text("time_control").notNull().default("10+0"),
  whiteTimeMs: integer("white_time_ms").default(600000),
  blackTimeMs: integer("black_time_ms").default(600000),
  lastMoveAt: timestamp("last_move_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type Game = typeof games.$inferSelect;
