import { sql } from "drizzle-orm";
import { blob, check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const passkeys = sqliteTable(
  "passkeys",
  {
    credentialId: text("credential_id").primaryKey(),
    publicKey: blob("public_key", { mode: "buffer" }).notNull(),
    signCount: integer("sign_count").notNull(),
    transports: text("transports", { mode: "json" }).$type<string[] | null>(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [check("passkeys_sign_count_nonneg", sql`${table.signCount} >= 0`)],
);

export const passkeyLinks = sqliteTable("passkey_links", {
  tokenHash: text("token_hash").primaryKey(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  usedAt: integer("used_at"),
});

export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const businesses = sqliteTable(
  "businesses",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    tokenCiphertext: text("token_ciphertext").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    tokenEnding: text("token_ending").notNull(),
    shieldColour: text("shield_colour").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("businesses_name_nocase_unique").on(sql`lower(${table.name})`),
    check(
      "businesses_shield_colour_valid",
      sql`${table.shieldColour} IN ('#2A4B9B', '#2F7D55', '#6B3F8F', '#A35A1F', '#1C1F26')`,
    ),
  ],
);

export const accessKeys = sqliteTable("access_keys", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  createdAt: integer("created_at").notNull(),
  lastUsedAt: integer("last_used_at"),
});

export const uploads = sqliteTable(
  "uploads",
  {
    mediaId: text("media_id").primaryKey(),
    uploadTokenHash: text("upload_token_hash").notNull().unique(),
    fileName: text("file_name").notNull(),
    type: text("type").notNull(),
    extension: text("extension").notNull(),
    linkExpiresAt: integer("link_expires_at").notNull(),
    size: integer("size"),
    receivedAt: integer("received_at"),
    hasJpegCopy: integer("has_jpeg_copy", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    check(
      "uploads_type_valid",
      sql`${table.type} IN ('image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime')`,
    ),
    check("uploads_extension_valid", sql`${table.extension} IN ('jpg', 'png', 'webp', 'mp4', 'mov')`),
    check("uploads_size_valid", sql`${table.size} IS NULL OR (${table.size} >= 1 AND ${table.size} <= 314572800)`),
  ],
);
