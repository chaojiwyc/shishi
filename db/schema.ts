import { sqliteTable, text, integer, blob } from "drizzle-orm/sqlite-core";

// The row is an atomic, versioned snapshot. Per-record causality lives in the document.
export const notebooks = sqliteTable("notebooks", {
  owner: text("owner").primaryKey(),
  revision: integer("revision").notNull(),
  snapshot: blob("snapshot", { mode: "buffer" }).notNull(),
  updated: integer("updated").notNull(),
});
