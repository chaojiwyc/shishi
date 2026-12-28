CREATE TABLE `notebooks` (
	`owner` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`snapshot` blob NOT NULL,
	`updated` integer NOT NULL
);
