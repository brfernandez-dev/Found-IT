-- 013: conversation between the two people of a matched lost/found pair
--      (text + voice messages), and "which match" on notifications.
--
-- Run AFTER 010_item_matches.sql, against the database set in DB_NAME
-- (in phpMyAdmin: select the database first, then open the SQL tab).
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS `item_matches` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `lost_item_id` int(11) NOT NULL,
  `found_item_id` int(11) NOT NULL,
  `score` tinyint(3) unsigned NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_item_matches_pair` (`lost_item_id`, `found_item_id`),
  KEY `idx_item_matches_found` (`found_item_id`),
  CONSTRAINT `fk_item_matches_lost`
    FOREIGN KEY (`lost_item_id`) REFERENCES `items` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_item_matches_found`
    FOREIGN KEY (`found_item_id`) REFERENCES `items` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per message. A message has text, a voice recording, or both.
-- Voice files live in the private VOICE_UPLOAD_DIR folder, never in /public.
CREATE TABLE IF NOT EXISTS `match_messages` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `match_id` int(11) NOT NULL,
  `sender_id` int(11) DEFAULT NULL,
  `body` varchar(1000) DEFAULT NULL,
  `audio_file` varchar(120) DEFAULT NULL,
  `audio_mime` varchar(40) DEFAULT NULL,
  `audio_seconds` smallint(5) unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_match_messages_match_created` (`match_id`, `created_at`),
  KEY `idx_match_messages_sender` (`sender_id`),
  CONSTRAINT `fk_match_messages_match`
    FOREIGN KEY (`match_id`) REFERENCES `item_matches` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_match_messages_sender`
    FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Let a "new message" notification open the right conversation.
DELIMITER //
CREATE PROCEDURE `migrate_013`()
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notifications'
      AND COLUMN_NAME = 'match_id'
  ) THEN
    ALTER TABLE `notifications`
      ADD COLUMN `match_id` int(11) DEFAULT NULL,
      ADD KEY `idx_notifications_match` (`match_id`),
      ADD CONSTRAINT `fk_notifications_match`
        FOREIGN KEY (`match_id`) REFERENCES `item_matches` (`id`)
        ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END//
DELIMITER ;

CALL `migrate_013`();
DROP PROCEDURE `migrate_013`;
