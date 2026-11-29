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