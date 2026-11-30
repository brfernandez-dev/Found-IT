// utils/boardFilters.js - reads the campus board filters from the query string.
// Shared by the student board (/items) and the staff board (/admin/campus-board).

const KEYS = ["q", "type", "status", "category", "location", "from", "to", "sort", "page"];

function text(query, key, max = 100) {
  return typeof query[key] === "string" ? query[key].trim().slice(0, max) : "";
}

function readBoardFilters(query) {
  const page = parseInt(text(query, "page", 6), 10);

  return {
    q: text(query, "q"),
    type: text(query, "type", 10),
    status: text(query, "status", 20),
    category: text(query, "category", 40),
    location: text(query, "location"),
    from: text(query, "from", 10),
    to: text(query, "to", 10),
    sort: text(query, "sort", 10) === "oldest" ? "oldest" : "newest",
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

// Same filters as a query string, used when staff are redirected to their board.
function boardQueryString(query) {
  const params = new URLSearchParams();
  const filters = readBoardFilters(query);

  for (const key of KEYS) {
    const value = filters[key];
    if (value && !(key === "sort" && value === "newest") && !(key === "page" && value === 1)) {
      params.set(key, String(value));
    }
  }

  return params.toString();
}

module.exports = { readBoardFilters, boardQueryString };