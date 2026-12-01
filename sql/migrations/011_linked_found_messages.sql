-- Private messages between the owner of a lost report, its finder, and staff.
USE `found_it`;

CREATE TABLE IF NOT EXISTS `linked_found_messages` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `found_item_id` int(11) NOT NULL,
  `sender_id` int(11) DEFAULT NULL,
  `body` varchar(1000) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_linked_found_messages_item_created` (`found_item_id`, `created_at`),
  KEY `idx_linked_found_messages_sender` (`sender_id`),
  CONSTRAINT `fk_linked_found_messages_item`
    FOREIGN KEY (`found_item_id`) REFERENCES `items` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_linked_found_messages_sender`
    FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
