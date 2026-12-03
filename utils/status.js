// One place for how item statuses are named on screen.
// Database values: unclaimed, claim_pending, claimed, returned.
const LABELS = {
  unclaimed: "Unclaimed",
  claim_pending: "Pending",
  claimed: "Claimed",
  returned: "Returned",
};

// What students and visitors see. Once a claim was approved ("claimed") or the
// item was handed over ("returned"), the item is simply "Already Claimed".
// Staff keep the exact steps above because they manage the handover.
const PUBLIC_LABELS = {
  ...LABELS,
  claimed: "Already Claimed",
  returned: "Already Claimed",
};

// True when the item already has its owner (approved claim or handed over).
function isAlreadyClaimed(status) {
  return status === "claimed" || status === "returned";
}

function statusLabel(status) {
  return LABELS[status] || String(status || "").replace(/_/g, " ");
}

function publicStatusLabel(status) {
  return PUBLIC_LABELS[status] || String(status || "").replace(/_/g, " ");
}

module.exports = { statusLabel, publicStatusLabel, isAlreadyClaimed, LABELS, PUBLIC_LABELS };
