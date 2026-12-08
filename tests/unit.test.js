
const test = require('node:test');
const assert = require('node:assert/strict');

const { scoreMatch } = require('../utils/matcher');
const { safeNext } = require('../utils/safeRedirect');
const { isAllowedEmail } = require('../utils/emailDomain');
const { parseFormDate, isFuture } = require('../utils/dates');
const { statusLabel, publicStatusLabel, isAlreadyClaimed } = require('../utils/status');
const { readBoardFilters, boardQueryString } = require('../utils/boardFilters');

// ==========================================
// U01-U08: MATCHER TESTS
// ==========================================

test('U01 scoreMatch: same category, keywords, location and date', () => {
    const result = scoreMatch(
        {
            title: 'Black Samsung phone',
            description: 'Black phone with scratches',
            category: 'Electronics',
            location: 'Library',
            date: '2026-01-10'
        },
        {
            title: 'Black Samsung phone',
            description: 'Black phone with scratches',
            category: 'Electronics',
            location: 'Library',
            date: '2026-01-11'
        }
    );

    assert.equal(result.isMatch, true);
    assert.ok(result.score >= 50);
});

test('U02 scoreMatch: different categories return score zero', () => {
    const result = scoreMatch(
        { title: 'Black phone', category: 'Electronics' },
        { title: 'Black phone', category: 'Accessories' }
    );

    assert.equal(result.score, 0);
    assert.equal(result.isMatch, false);
});

test('U03 scoreMatch: category alone is not enough', () => {
    const result = scoreMatch(
        { title: 'Red notebook', category: 'School Supplies' },
        { title: 'Blue umbrella', category: 'School Supplies' }
    );

    assert.equal(result.isMatch, false);
});

test('U04 scoreMatch: reports more than 30 days apart do not match', () => {
    const result = scoreMatch(
        {
            title: 'Black Samsung phone',
            category: 'Electronics',
            date: '2026-01-01'
        },
        {
            title: 'Black Samsung phone',
            category: 'Electronics',
            date: '2026-02-15'
        }
    );

    assert.equal(result.score, 0);
    assert.equal(result.isMatch, false);
});

test('U05 scoreMatch: score is capped at 100', () => {
    const result = scoreMatch(
        {
            title: 'Black Samsung Galaxy phone charger',
            description: 'Original fast charging cable adapter',
            category: 'Electronics',
            location: 'Main Library',
            date: '2026-01-10'
        },
        {
            title: 'Black Samsung Galaxy phone charger',
            description: 'Original fast charging cable adapter',
            category: 'Electronics',
            location: 'Main Library',
            date: '2026-01-11'
        }
    );

    assert.ok(result.score <= 100);
});

test('U06 scoreMatch: plural keywords are stemmed', () => {
    const result = scoreMatch(
        {
            title: 'Missing house keys',
            category: 'Accessories',
            date: '2026-01-10'
        },
        {
            title: 'Found house key',
            category: 'Accessories',
            date: '2026-01-11'
        }
    );

    assert.equal(result.isMatch, true);
});

test('U07 scoreMatch: model numbers are retained', () => {
    const result = scoreMatch(
        {
            title: 'Samsung S23 phone',
            category: 'Electronics'
        },
        {
            title: 'Samsung S23 phone',
            category: 'Electronics'
        }
    );

    assert.equal(result.isMatch, true);
    assert.ok(result.shared.includes('s23'));
});


test('U08 scoreMatch: insufficient keyword score does not match', () => {
    const result = scoreMatch(
        {
            title: 'Red bag',
            category: 'Accessories'
        },
        {
            title: 'Blue bag',
            category: 'Accessories'
        }
    );

    // Category 30 + one shared keyword 10 + title bonus 5 = 45.
    assert.equal(result.score, 45);
    assert.equal(result.isMatch, false);
});


// ==========================================
// U09-U11: SAFE REDIRECT TESTS
// ==========================================

test('U09 safeNext: allows same-site paths', () => {
    assert.equal(safeNext('/items/1'), '/items/1');
    assert.equal(safeNext('/dashboard'), '/dashboard');
});


test('U10 safeNext: blocks open-redirect attempts', () => {
    const bad = [
        '//evil.com',
        '/\\evil.com',
        'https://evil.com',
        'javascript:alert(1)'
    ];

    for (const value of bad) {
        assert.equal(safeNext(value), '/');
    }
});


test('U11 safeNext: blocks control characters and non-string input', () => {
    assert.equal(safeNext('/items/\n1'), '/');
    assert.equal(safeNext('/items/\0'), '/');
    assert.equal(safeNext(null), '/');
    assert.equal(safeNext(123), '/');
});

// ==========================================
// U12: EMAIL DOMAIN TEST
// ==========================================

test('U12 emailDomain: only allowed CSPC email addresses are accepted', () => {
    assert.equal(isAllowedEmail('student@my.cspc.edu.ph'), true);
    assert.equal(isAllowedEmail('STUDENT@MY.CSPC.EDU.PH'), true);
    assert.equal(isAllowedEmail('student@gmail.com'), false);
    assert.equal(isAllowedEmail('student@cspc.edu.ph'), false);
    assert.equal(isAllowedEmail(null), false);
});

// ==========================================
// U13-U15: DATE TESTS
// ==========================================

test('U13 dates: accepts valid YYYY-MM-DD dates', () => {
    const result = parseFormDate('2026-05-15');

    assert.ok(result instanceof Date);
    assert.equal(result.getFullYear(), 2026);
    assert.equal(result.getMonth(), 4);
    assert.equal(result.getDate(), 15);
});

test('U14 dates: rejects invalid dates and wrong formats', () => {
    assert.equal(parseFormDate('2026-02-31'), null);
    assert.equal(parseFormDate('2026-13-01'), null);
    assert.equal(parseFormDate('15-05-2026'), null);
    assert.equal(parseFormDate('invalid'), null);
    assert.equal(parseFormDate(null), null);
});

test('U15 dates: detects future dates', () => {
    const futureDate = parseFormDate('2099-01-01');

    assert.ok(isFuture(futureDate));
});

// ==========================================
// U16-U17: STATUS TESTS
// ==========================================

test('U16 status: displays correct staff and public status labels', () => {
    assert.equal(statusLabel('unclaimed'), 'Unclaimed');
    assert.equal(statusLabel('claim_pending'), 'Pending');
    assert.equal(statusLabel('claimed'), 'Claimed');
    assert.equal(statusLabel('returned'), 'Returned');

    assert.equal(publicStatusLabel('claimed'), 'Already Claimed');
    assert.equal(publicStatusLabel('returned'), 'Already Claimed');
});

test('U17 status: identifies already claimed items', () => {
    assert.equal(isAlreadyClaimed('claimed'), true);
    assert.equal(isAlreadyClaimed('returned'), true);
    assert.equal(isAlreadyClaimed('unclaimed'), false);
    assert.equal(isAlreadyClaimed('claim_pending'), false);
});

// ==========================================
// U18-U20: BOARD FILTER TESTS
// ==========================================

test('U18 boardFilters: trims text and limits input lengths', () => {
    const filters = readBoardFilters({
        q: '  phone  ',
        category: '  Electronics  '
    });

    assert.equal(filters.q, 'phone');
    assert.equal(filters.category, 'Electronics');

    const longFilters = readBoardFilters({
        q: 'a'.repeat(150)
    });

    assert.equal(longFilters.q.length, 100);
});

test('U19 boardFilters: applies default sort and page values', () => {
    const filters = readBoardFilters({});

    assert.equal(filters.sort, 'newest');
    assert.equal(filters.page, 1);
});

test('U20 boardFilters: ignores array and object query values', () => {
    const filters = readBoardFilters({
        q: ['phone'],
        category: { value: 'Electronics' },
        location: ['Library'],
        page: 'invalid'
    });

    assert.equal(filters.q, '');
    assert.equal(filters.category, '');
    assert.equal(filters.location, '');
    assert.equal(filters.page, 1);

    const query = boardQueryString({
        sort: 'newest',
        page: '1',
        q: 'phone',
        category: 'Electronics'
    });

    assert.equal(query, 'q=phone&category=Electronics');
});
