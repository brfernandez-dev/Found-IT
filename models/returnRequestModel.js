const pool = require("../db");
const { UserError } = require("../utils/errors");

async function withTransaction(work) {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch (rollbackErr) {
      console.error("Rollback failed:", rollbackErr.message);
    }
    throw err;
  } finally {
    conn.release();
  }
}

async function currentApprovedClaimId(conn, itemId) {
  const [rows] = await conn.execute(
    `SELECT id
     FROM claims
     WHERE item_id = ? AND status = 'approved'
     ORDER BY updated_at DESC, id DESC
     LIMIT 1
     FOR UPDATE`,
    [itemId],
  );
  return rows[0] ? rows[0].id : null;
}

async function submit(claimId, claimantId) {
  return withTransaction(async (conn) => {
    const [rows] = await conn.execute(
      `SELECT c.id AS claim_id, c.item_id, c.user_id, c.status AS claim_status,
              i.item_type, i.item_name, i.status AS item_status
       FROM claims c
       JOIN items i ON i.id = c.item_id
       WHERE c.id = ?
       LIMIT 1
       FOR UPDATE`,
      [claimId],
    );
    const claim = rows[0];

    if (!claim || String(claim.user_id) !== String(claimantId)) {
      throw new UserError("Claim not found.", 404);
    }
    if (claim.claim_status !== "approved" || claim.item_type !== "found") {
      throw new UserError("Only an approved found-item claim can confirm a return.");
    }
    if (claim.item_status !== "claimed") {
      throw new UserError("This item is not waiting for a return confirmation.");
    }

    const currentClaimId = await currentApprovedClaimId(conn, claim.item_id);
    if (String(currentClaimId) !== String(claim.claim_id)) {
      throw new UserError("This claim is no longer the active approved claim.");
    }

    const [existingRows] = await conn.execute(
      `SELECT status
       FROM claim_return_requests
       WHERE claim_id = ?
       FOR UPDATE`,
      [claimId],
    );
    const existing = existingRows[0];

    if (existing && existing.status === "pending") {
      throw new UserError("Your return confirmation is already waiting for staff review.");
    }
    if (existing && existing.status === "approved") {
      throw new UserError("Staff already approved this return confirmation.");
    }

    await conn.execute(
      `INSERT INTO claim_return_requests
         (claim_id, status, requested_at, reviewed_at, reviewed_by, review_note)
       VALUES (?, 'pending', CURRENT_TIMESTAMP, NULL, NULL, NULL)
       ON DUPLICATE KEY UPDATE
         status = 'pending',
         requested_at = CURRENT_TIMESTAMP,
         reviewed_at = NULL,
         reviewed_by = NULL,
         review_note = NULL`,
      [claimId],
    );
    await conn.execute(
      `INSERT INTO item_events (item_id, actor_id, event_type, message)
       VALUES (?, ?, 'return_requested', 'The claimant confirmed receiving the item. Staff review is pending.')`,
      [claim.item_id, claimantId],
    );

    return {
      claimId: claim.claim_id,
      itemId: claim.item_id,
      title: claim.item_name,
    };
  });
}

async function review(claimId, decision, reviewerId, note = "") {
  if (!["approved", "rejected"].includes(decision)) {
    throw new UserError("Choose whether to approve or reject the return confirmation.");
  }

  const reviewNote = String(note || "").trim();
  if (reviewNote.length > 255) {
    throw new UserError("The review note must be 255 characters or fewer.");
  }

  return withTransaction(async (conn) => {
    const [rows] = await conn.execute(
      `SELECT c.id AS claim_id, c.item_id,
              c.user_id AS claimant_id, c.status AS claim_status,
              i.item_name, i.item_type, i.status AS item_status,
              i.reporter_id
       FROM claims c
       JOIN items i ON i.id = c.item_id
       WHERE c.id = ?
       LIMIT 1
       FOR UPDATE`,
      [claimId],
    );
    const request = rows[0];

    if (!request) {
      throw new UserError("This return confirmation is no longer waiting for review.");
    }

    const [requestRows] = await conn.execute(
      `SELECT status
       FROM claim_return_requests
       WHERE claim_id = ?
       FOR UPDATE`,
      [claimId],
    );
    if (!requestRows[0] || requestRows[0].status !== "pending") {
      throw new UserError("This return confirmation is no longer waiting for review.");
    }
    if (request.claim_status !== "approved" || request.item_type !== "found") {
      throw new UserError("The approved claim has changed; this return confirmation cannot be reviewed.");
    }

    if (decision === "approved") {
      const currentClaimId = await currentApprovedClaimId(conn, request.item_id);
      if (
        request.item_status !== "claimed" ||
        String(currentClaimId) !== String(request.claim_id)
      ) {
        throw new UserError("The item or approved claim changed. Refresh and review the request again.");
      }

      const [updateResult] = await conn.execute(
        `UPDATE items SET status = 'returned'
         WHERE id = ? AND status = 'claimed'`,
        [request.item_id],
      );
      if (updateResult.affectedRows !== 1) {
        throw new UserError("The item status changed. Refresh and review the request again.");
      }
    }

    let rejectedClaims = [];
    if (decision === "approved") {
      const [pendingClaims] = await conn.execute(
        `SELECT id, user_id
         FROM claims
         WHERE item_id = ? AND status = 'pending'
         FOR UPDATE`,
        [request.item_id],
      );
      if (pendingClaims.length) {
        await conn.execute(
          `UPDATE claims SET status = 'rejected'
           WHERE item_id = ? AND status = 'pending'`,
          [request.item_id],
        );
        rejectedClaims = pendingClaims;
      }
    }

    await conn.execute(
      `UPDATE claim_return_requests
       SET status = ?, reviewed_at = CURRENT_TIMESTAMP,
           reviewed_by = ?, review_note = ?
       WHERE claim_id = ? AND status = 'pending'`,
      [decision, reviewerId, reviewNote || null, claimId],
    );

    const eventType = decision === "approved" ? "item_returned" : "return_rejected";
    const message =
      decision === "approved"
        ? "Staff approved the claimant's return confirmation. The item is marked as returned."
        : "Staff did not approve the claimant's return confirmation.";
    await conn.execute(
      `INSERT INTO item_events (item_id, actor_id, event_type, message)
       VALUES (?, ?, ?, ?)`,
      [request.item_id, reviewerId, eventType, message],
    );

    return {
      claimId: request.claim_id,
      claimantId: request.claimant_id,
      itemId: request.item_id,
      reporterId: request.reporter_id,
      title: request.item_name,
      decision,
      rejectedClaims,
    };
  });
}

async function listPending() {
  const [rows] = await pool.execute(
    `SELECT r.claim_id, r.requested_at,
            c.user_id AS claimant_id,
            i.id AS item_id, i.item_name, i.reference_no,
            i.status AS item_status,
            u.display_name AS claimant_name, u.email AS claimant_email,
            (
              i.status = 'claimed'
              AND c.id = (
                SELECT c2.id
                FROM claims c2
                WHERE c2.item_id = i.id AND c2.status = 'approved'
                ORDER BY c2.updated_at DESC, c2.id DESC
                LIMIT 1
              )
            ) AS can_approve
     FROM claim_return_requests r
     JOIN claims c ON c.id = r.claim_id
     JOIN items i ON i.id = c.item_id
     JOIN users u ON u.id = c.user_id
     WHERE r.status = 'pending'
     ORDER BY r.requested_at ASC, r.claim_id ASC`,
  );
  return rows;
}

module.exports = {
  submit,
  review,
  listPending,
};
