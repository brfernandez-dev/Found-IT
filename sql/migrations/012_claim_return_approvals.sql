-- Store claimant return confirmations until staff approves or rejects them.
CREATE TABLE IF NOT EXISTS `claim_return_requests` (
  `claim_id` int(11) NOT NULL,
  `status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  `requested_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `reviewed_at` timestamp NULL DEFAULT NULL,
  `reviewed_by` int(11) DEFAULT NULL,
  `review_note` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`claim_id`),
  KEY `idx_claim_return_requests_status_requested` (`status`, `requested_at`),
  KEY `idx_claim_return_requests_reviewer` (`reviewed_by`),
  CONSTRAINT `fk_claim_return_requests_claim`
    FOREIGN KEY (`claim_id`) REFERENCES `claims` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_claim_return_requests_reviewer`
    FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
