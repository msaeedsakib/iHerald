CREATE TABLE `access_keys` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`key_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `access_keys_key_hash_unique` ON `access_keys` (`key_hash`);--> statement-breakpoint
CREATE TABLE `businesses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`token_ciphertext` text NOT NULL,
	`token_hash` text NOT NULL,
	`token_ending` text NOT NULL,
	`shield_colour` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "businesses_shield_colour_valid" CHECK("businesses"."shield_colour" IN ('#2A4B9B', '#2F7D55', '#6B3F8F', '#A35A1F', '#1C1F26'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `businesses_token_hash_unique` ON `businesses` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `businesses_name_nocase_unique` ON `businesses` (lower("name"));--> statement-breakpoint
CREATE TABLE `passkey_links` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer
);
--> statement-breakpoint
CREATE TABLE `passkeys` (
	`credential_id` text PRIMARY KEY NOT NULL,
	`public_key` blob NOT NULL,
	`sign_count` integer NOT NULL,
	`transports` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "passkeys_sign_count_nonneg" CHECK("passkeys"."sign_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `uploads` (
	`media_id` text PRIMARY KEY NOT NULL,
	`upload_token_hash` text NOT NULL,
	`file_name` text NOT NULL,
	`type` text NOT NULL,
	`extension` text NOT NULL,
	`link_expires_at` integer NOT NULL,
	`size` integer,
	`received_at` integer,
	`has_jpeg_copy` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "uploads_type_valid" CHECK("uploads"."type" IN ('image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime')),
	CONSTRAINT "uploads_extension_valid" CHECK("uploads"."extension" IN ('jpg', 'png', 'webp', 'mp4', 'mov')),
	CONSTRAINT "uploads_size_valid" CHECK("uploads"."size" IS NULL OR ("uploads"."size" >= 1 AND "uploads"."size" <= 314572800))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uploads_upload_token_hash_unique` ON `uploads` (`upload_token_hash`);