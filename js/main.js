// Shared behaviour for every page of the site.
// Each page sets <body data-page="..."> (and data-course="..." on course pages)
// so the header can highlight where the visitor currently is.

// Folder the site is served from (this file lives in js/). Search fetches pages and builds links
// from here, so it also works on 404.html, which GitHub Pages shows at any missing address.
const SITE_ROOT = new URL('..', document.currentScript?.src || location.href);

// --- Lite mode for low-powered devices ---
// Old or low-powered laptops (and browsers in battery saver, which caps the frame rate) get
// <html class="perf-lite">: the costliest effects are switched off so scrolling stays smooth.
// See "Lite mode" in style.css; the scroll ripple of the background lines stops too (below).
// A device is treated as low-powered when it says so (Data Saver, 4 GB of memory or less,
// 4 CPU threads or fewer), or when the background lines' opening ripple runs below ~33 fps.
// The decision is kept for the browser tab's session, so other pages start in lite mode at once.
const PERF_LITE_KEY = 'perf-lite';
const enablePerfLite = () => {
    document.documentElement.classList.add('perf-lite');
    try { sessionStorage.setItem(PERF_LITE_KEY, '1'); } catch (e) { /* storage blocked: fine */ }
};
const isPerfLite = () => document.documentElement.classList.contains('perf-lite');

// --- Glass fallback when the device actually stutters ---
// The header (and sidebar) keep their frosted glass, also in lite mode. Only when this device is
// measured struggling (the opening ripple below ~33 fps, see below, or scrolling below ~25 fps)
// does <html class="glass-off"> swap the glass for a solid background (style.css). Kept for the
// tab's session, like lite mode.
const GLASS_OFF_KEY = 'glass-off';
const disableGlass = () => {
    document.documentElement.classList.add('glass-off');
    try { sessionStorage.setItem(GLASS_OFF_KEY, '1'); } catch (e) { /* storage blocked: fine */ }
};
try {
    if (sessionStorage.getItem(GLASS_OFF_KEY) === '1') document.documentElement.classList.add('glass-off');
} catch (e) { /* ignore */ }

// Scroll watch: frame gaps are timed only while the page is scrolling (idle pages cost nothing).
// Over 24 scrolling frames, a typical (median) gap above 40 ms (under ~25 fps) means the glass is
// too heavy here; the watch then stops for good.
(() => {
    if (document.documentElement.classList.contains('glass-off')) return;
    const SAMPLE = 24;
    const HANG_FRAME_MS = 40;
    const gaps = [];
    let raf = null;
    let last = null;
    let idleTimer = null;
    const stopFrames = () => {
        cancelAnimationFrame(raf);
        raf = null;
        last = null;
    };
    const tick = (now) => {
        if (last !== null) gaps.push(now - last);
        last = now;
        if (gaps.length >= SAMPLE) {
            const sorted = gaps.splice(0).sort((a, b) => a - b);
            if (sorted[Math.floor(SAMPLE / 2)] > HANG_FRAME_MS) {
                disableGlass();
                stopFrames();
                window.removeEventListener('scroll', onScroll);
                return;
            }
        }
        raf = requestAnimationFrame(tick);
    };
    const onScroll = () => {
        if (!raf) raf = requestAnimationFrame(tick);
        clearTimeout(idleTimer);
        // scrolling stopped: stop timing, and drop a part-filled sample so idle gaps never count
        idleTimer = setTimeout(() => { stopFrames(); gaps.length = 0; }, 200);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
})();
(() => {
    let remembered = false;
    try { remembered = sessionStorage.getItem(PERF_LITE_KEY) === '1'; } catch (e) { /* ignore */ }
    const nav = navigator;
    if (remembered || nav.connection?.saveData
        || (nav.deviceMemory && nav.deviceMemory <= 4)
        || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4)) {
        enablePerfLite();
    }
})();

// --- Smart matching (site search and the TA course filter) ---
// A searched word finds text that contains it, as plain search would, and also:
//  - other forms of the same word: "robots" finds "robot", "optimizing" finds "optimization"
//    (a light suffix stemmer, see wordStem);
//  - abbreviations spelled out: "RL" finds "reinforcement learning" (SEARCH_ALIASES);
//  - misspellings, when the word as typed appears nowhere: "reinforcment" finds "reinforcement"
//    (1 typo in words of 4+ letters, 2 in words of 8+; also in a word still being typed).
// Words of 1-3 letters only match at the start of a word ("rl" finds "RL", not "world").
// Each kind of match ranks below an exact one (MATCH_SCORE).
// Usage: records come from searchable(text); expandTerms(terms, buildVocabulary(records)) turns the
// searched words into matchers; termScore() tells how well a record matches one of them, and
// matchPattern() finds the matched words in a text for highlighting.
const MATCH_SCORE = { word: 10, alias: 8, part: 6, stem: 6, fuzzy: 2 };
const STOP_WORDS = new Set(['a', 'an', 'and', 'the', 'of', 'in', 'on', 'for', 'to', 'with', 'by', 'from', 'or', 'is', 'are', 'about']);
// each line lists names for the same thing; a one-word name finds all the others
const SEARCH_ALIASES = [
    ['rl', 'reinforcement learning'],
    ['ml', 'machine learning'],
    ['dl', 'deep learning'],
    ['ai', 'artificial intelligence'],
    ['cv', 'computer vision', 'curriculum vitae', 'resume'],
    ['llm', 'large language model'],
    ['nlp', 'natural language processing'],
    ['ta', 'teaching assistant'],
    ['iit', 'indian institute of technology'],
    ['kgp', 'kharagpur'],
    ['rhpi', 'receding horizon'],
    ['lqg', 'linear quadratic gaussian'],
    ['lqr', 'linear quadratic regulator'],
    ['mpc', 'model predictive control'],
    ['mhe', 'moving horizon estimation'],
    ['mdp', 'markov decision process'],
    ['pomdp', 'partially observable markov'],
    ['dqn', 'deep q network'],
    ['cnn', 'convolutional neural network'],
    ['rnn', 'recurrent neural network'],
    ['svd', 'singular value decomposition'],
    ['bfs', 'breadth first search'],
    ['dfs', 'depth first search'],
    ['rrt', 'rapidly exploring random tree'],
    ['prm', 'probabilistic roadmap'],
    ['cps', 'cyber physical'],
    ['phd', 'doctoral', 'doctorate'],
    ['paper', 'publication', 'article', 'preprint'],
    ['talk', 'presentation', 'seminar'],
];

// lower case, no accents
const foldText = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// the same, but only when it keeps every character in place (so a match can be cut from the original)
const foldInPlace = (text) => {
    const folded = foldText(text);
    return folded.length === text.length ? folded : text.toLowerCase();
};
const wordsOf = (folded) => folded.match(/[\p{L}\p{N}]+/gu) || [];
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "optimizations" -> "optimiz", "controllers" -> "control", "studies" -> "study"; both the searched
// word and the text's words go through it, so it only has to be consistent, not correct English
// [suffix, replacement, shortest stem allowed]; the first rule that fits is used
const PLURAL_RULES = [['ies', 'y'], ['sses', 'ss'], ['ches', 'ch'], ['shes', 'sh'], ['xes', 'x'], ['ss', 'ss'], ['us', 'us'], ['is', 'is'], ['s', '']];
// the "at"/"iz" stems need 5 letters, so "station" does not meet "state"
const SUFFIX_RULES = [
    ['izations', 'iz', 5], ['ization', 'iz', 5], ['isation', 'iz', 5], ['izing', 'iz', 5], ['izers', 'iz', 5], ['izer', 'iz', 5],
    ['ized', 'iz', 5], ['izes', 'iz', 5], ['ize', 'iz', 5],
    ['ations', 'at', 5], ['ation', 'at', 5], ['ators', 'at', 5], ['ator', 'at', 5], ['ating', 'at', 5], ['ated', 'at', 5], ['ate', 'at', 5],
    ['ied', 'y'], ['ings', ''], ['ing', ''], ['edly', ''], ['ed', ''], ['ers', ''], ['er', ''], ['ly', ''],
];
const applyRule = (word, rules) => {
    for (const [suffix, replacement, shortest = 3] of rules) {
        if (word.endsWith(suffix)) {
            const stem = word.slice(0, -suffix.length) + replacement;
            if (stem.length >= shortest) {
                return stem;
            }
        }
    }
    return word;
};
const wordStem = (word) => {
    if (word.length < 4 || /\d/.test(word)) {
        return word;
    }
    let stem = applyRule(applyRule(word, PLURAL_RULES), SUFFIX_RULES);
    if (stem.length > 4 && stem.endsWith('e')) {
        stem = stem.slice(0, -1);
    }
    if (stem.length >= 4 && stem.at(-1) === stem.at(-2) && /[^aeiou]/.test(stem.at(-1))) {
        stem = stem.slice(0, -1); // "controll" -> "control", "plann" -> "plan"
    }
    return stem;
};

const ALIASES = new Map();
SEARCH_ALIASES.forEach((names) => names.forEach((name) => {
    if (!name.includes(' ')) {
        ALIASES.set(wordStem(name), names.filter((other) => other !== name));
    }
}));

// Edit distance with swapped neighbours counting as one edit; gives up (returns max + 1) beyond max
const editDistance = (a, b, max) => {
    if (Math.abs(a.length - b.length) > max) {
        return max + 1;
    }
    let before = null;
    let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        let best = i;
        for (let j = 1; j <= b.length; j++) {
            let d = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                d = Math.min(d, before[j - 2] + 1);
            }
            row.push(d);
            best = Math.min(best, d);
        }
        if (best > max) {
            return max + 1;
        }
        before = previous;
        previous = row;
    }
    return previous[b.length];
};

// How many typos make word out of term (or, for a term still being typed, the start of word);
// Infinity when it is too far off to be a misspelling
const typoDistance = (term, word) => {
    const max = term.length >= 8 ? 2 : term.length >= 4 ? 1 : 0;
    // a wrong first letter is rare and lets in too much noise in short words
    if (!max || (term[0] !== word[0] && term.length < 6)) {
        return Infinity;
    }
    const distance = editDistance(term, word, max);
    if (distance <= max) {
        return distance;
    }
    if (term.length >= 5 && term[0] === word[0] && word.length > term.length
        && [-1, 0, 1].some((extra) => editDistance(term, word.slice(0, term.length + extra), 1) <= 1)) {
        return 1;
    }
    return Infinity;
};

// What a search can look at in a piece of text
const searchable = (text) => {
    const search = foldText(text);
    const words = wordsOf(search);
    return { search, plain: ` ${words.join(' ')} `, words: new Set(words) };
};

// Every word of the records (with its stem), to find the forms and misspellings of a searched word
const buildVocabulary = (records) => {
    const stems = new Map();
    records.forEach((record) => record.words.forEach((word) => {
        if (!stems.has(word)) {
            stems.set(word, wordStem(word));
        }
    }));
    return { stems, text: [...stems.keys()].join(' ') };
};

// Searched text -> its words, without "of", "the"... unless that is all there is
const searchTerms = (query, split = /\s+/) => {
    const terms = foldText(query).split(split).filter(Boolean);
    const content = terms.filter((term) => !STOP_WORDS.has(term));
    return content.length ? content : terms;
};

// Turn each searched word into what it matches. A word is searched for misspellings when it does
// not appear in the vocabulary as typed, and then only the closest ones count ("leanring" finds
// "learning", not also "meaning"). typoLimits (term -> typos) repeats an earlier search's decision.
const expandTerms = (terms, vocabulary, typoLimits = null) => terms.map((term) => {
    const isWord = /^[\p{L}\p{N}]+$/u.test(term) && !/\d/.test(term);
    const fuzzy = isWord && (typoLimits ? typoLimits.has(term) : !vocabulary.text.includes(term));
    const stem = wordStem(term);
    const variants = new Map(); // word in the text -> 'stem' | 'fuzzy'
    const typos = new Map(); // misspelling candidates -> how many typos
    if (isWord && term.length >= 3) {
        vocabulary.stems.forEach((wordStemmed, word) => {
            if (word.includes(term)) {
                return; // the plain match finds it already
            }
            if (wordStemmed === stem || (stem.length >= 5 && word.startsWith(stem))) {
                variants.set(word, 'stem');
            } else if (fuzzy && !/\d/.test(word)) {
                const distance = typoDistance(term, word);
                if (distance <= (typoLimits?.get(term) ?? 2)) {
                    typos.set(word, distance);
                }
            }
        });
    }
    const typoLimit = typos.size ? Math.min(...typos.values()) : null;
    typos.forEach((distance, word) => {
        if (distance === typoLimit) {
            variants.set(word, 'fuzzy');
        }
    });
    const pattern = escapeRegExp(term);
    return {
        term,
        fuzzy,
        typoLimit,
        variants,
        aliases: ALIASES.get(stem) || [],
        // short words only count at the start of a word
        start: term.length <= 3 ? new RegExp(`(?:^|[^\\p{L}\\p{N}])${pattern}`, 'u') : null,
        whole: new RegExp(`(?:^|[^\\p{L}\\p{N}])${pattern}(?:$|[^\\p{L}\\p{N}])`, 'u'),
    };
});

// How well a record matches one expanded term (0: not at all), see MATCH_SCORE
const termScore = (expanded, record) => {
    if (expanded.start ? expanded.start.test(record.search) : record.search.includes(expanded.term)) {
        return expanded.whole.test(record.search) ? MATCH_SCORE.word : MATCH_SCORE.part;
    }
    // a multi-word name must start at a word; a one-word name ("rl") must be the whole word (or its plural)
    if (expanded.aliases.some((alias) => (alias.includes(' ')
        ? record.plain.includes(` ${alias}`)
        : record.plain.includes(` ${alias} `) || record.plain.includes(` ${alias}s `)))) {
        return MATCH_SCORE.alias;
    }
    let best = 0;
    if (expanded.variants.size) {
        record.words.forEach((word) => {
            const kind = expanded.variants.get(word);
            if (kind) {
                best = Math.max(best, MATCH_SCORE[kind]);
            }
        });
    }
    return best;
};

// A global regular expression for every word the terms match, to highlight them in folded text
const matchPattern = (expandedTerms) => {
    const needles = new Set();
    expandedTerms.forEach((expanded) => {
        needles.add(expanded.start ? `(?<![\\p{L}\\p{N}])${escapeRegExp(expanded.term)}` : escapeRegExp(expanded.term));
        expanded.aliases.forEach((alias) => needles.add(alias.includes(' ')
            ? `(?<![\\p{L}\\p{N}])${alias.split(' ').map(escapeRegExp).join('[^\\p{L}\\p{N}]+')}`
            : `(?<![\\p{L}\\p{N}])${escapeRegExp(alias)}s?(?![\\p{L}\\p{N}])`));
        expanded.variants.forEach((_, word) => needles.add(escapeRegExp(word)));
    });
    // longest first, so a longer word wins over a shorter one it contains
    const sorted = [...needles].sort((a, b) => b.length - a.length);
    return new RegExp(`(${sorted.join('|')})`, 'gu');
};

// Escape text for HTML and wrap what the pattern matches in <mark>
const markMatches = (text, pattern, className = '') => {
    const escape = (part) => part.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const open = className ? `<mark class="${className}">` : '<mark>';
    let html = '';
    let last = 0;
    for (const match of foldInPlace(text).matchAll(pattern)) {
        html += escape(text.slice(last, match.index)) + open + escape(text.slice(match.index, match.index + match[0].length)) + '</mark>';
        last = match.index + match[0].length;
    }
    return html + escape(text.slice(last));
};

// Runs at once (main.js is the last script before the end of <body>, so the page is all there),
// not on DOMContentLoaded: the sidebar is then built before the first paint (see #site-ready).
(() => {
    const currentPage = document.body.dataset.page || '';
    const currentCourse = document.body.dataset.course || '';

    // --- Sidebar layout (wide screens) ---
    // The header's layout button switches between the top bar and a rounded left sidebar holding the
    // photo, name, section links and buttons. The sidebar is the default; choosing the top bar is kept
    // in a session cookie ('layout=top': every tab, until the browser is closed) and the <head> script
    // sets html.layout-sidebar before first paint; style.css shows the sidebar only
    // from 1280px up, so phones and tablets always get the top bar. The sidebar is built here, before
    // the nav-highlight and search code below, so its links and buttons are wired up with the header's.
    // --- Faster page changes: links to other pages of the site are fetched as the pointer rests on
    // them (Speculation Rules; browsers without them just follow the link as usual) ---
    if (HTMLScriptElement.supports?.('speculationrules')) {
        const rules = document.createElement('script');
        rules.type = 'speculationrules';
        rules.textContent = JSON.stringify({
            prefetch: [{
                where: { and: [
                    { href_matches: `${SITE_ROOT.pathname}*` },
                    { not: { href_matches: '*.pdf' } },
                    { not: { selector_matches: '[target="_blank"], [download]' } },
                ] },
                eagerness: 'moderate',
            }],
        });
        document.head.appendChild(rules);
    }

    const layoutToggle = document.getElementById('layout-toggle');
    // The photo is inlined (288px, ~7 KB): a data: image is ready the moment the panel is built, so it
    // shows in the very first paint of every page instead of popping in once a file has loaded.
    const SIDE_PHOTO = 'data:image/webp;base64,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';
    if (layoutToggle) {
        const brandLink = document.querySelector('header a[href$="index.html"]');
        const base = brandLink ? brandLink.getAttribute('href').replace(/index\.html$/, '') : '';
        const el = (tag, className, html) => {
            const node = document.createElement(tag);
            if (className) node.className = className;
            if (html) node.innerHTML = html;
            return node;
        };

        const panel = el('aside', 'side-panel');
        panel.setAttribute('aria-label', 'Site menu');
        panel.setAttribute('data-lenis-prevent', '');   // the wheel scrolls the panel itself, not the page (smooth-scroll.js)

        const profile = el('a', 'side-profile');
        profile.href = base + 'index.html';
        profile.innerHTML =
            `<span class="side-photo"><img src="${SIDE_PHOTO}" alt="" width="288" height="288" decoding="sync"></span>` +
            '<span class="side-name">Ranjan Sarkar</span>' +
            '<span class="side-role">PhD Scholar · Artificial Intelligence</span>' +
            '<span class="side-inst">IIT Kharagpur</span>';
        panel.appendChild(profile);

        // Section links: the same links as the header
        const nav = el('nav', 'side-nav');
        nav.setAttribute('aria-label', 'Sections');
        document.querySelectorAll('header nav a[data-nav]').forEach((link) => {
            const item = el('a', 'side-link');
            item.href = link.getAttribute('href');
            item.dataset.nav = link.dataset.nav;
            item.textContent = link.textContent.trim();
            nav.appendChild(item);
        });
        // Photography (not in the top bar): listed just before Contact, but only while the panel has
        // room for it; fitSidebarExtras() below hides it when it would make the panel overflow
        const photoLink = el('a', 'side-link side-link-extra');
        photoLink.href = base + 'photography.html';
        photoLink.dataset.nav = 'photography';
        photoLink.textContent = 'Photography';
        nav.insertBefore(photoLink, nav.querySelector('[data-nav="contact"]'));
        const indicator = el('span', 'side-indicator');   // the bar beside the current link, moved by moveIndicator() below
        indicator.setAttribute('aria-hidden', 'true');
        nav.appendChild(indicator);
        panel.appendChild(nav);

        const actions = el('div', 'side-actions');
        actions.innerHTML =
            `<a class="side-cv" href="${base}Resume_RANJAN.pdf" target="_blank" rel="noopener">` +
            '<i class="fa-solid fa-file-lines" aria-hidden="true"></i><span>Resume</span></a>' +
            '<div class="side-buttons">' +
            '<button type="button" class="side-btn" data-open-search aria-label="Search this website" data-tip="Search (Ctrl+K)">' +
            '<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button>' +
            '<span class="side-btn side-theme-slot"></span>' +
            '<button type="button" class="side-btn side-layout" aria-label="Move the menu back to the top bar" aria-keyshortcuts="B" data-tip="Top bar layout (B)">' +
            // a window with a bar across its top (the top-bar layout), drawn like the header's sidebar icon
            '<svg class="side-layout-icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">' +
            '<rect x="3" y="4" width="18" height="16" rx="3" stroke-width="2"/><path stroke-linecap="round" stroke-width="2" d="M3 9h18"/></svg></button>' +
            '</div>';
        panel.appendChild(actions);

        // Profile links (email, LinkedIn, Scholar, ...): small round buttons at the very bottom,
        // copied from the footer's Connect column (same addresses and icons)
        // only the main ones in the panel; the footer keeps the full list
        const SIDE_SOCIAL = ['Email', 'LinkedIn', 'Google Scholar', 'ORCID', 'GitHub'];
        const socialLinks = [...document.querySelectorAll('footer .social-icon-link')]
            .filter((link) => SIDE_SOCIAL.includes(link.getAttribute('aria-label')));
        if (socialLinks.length) {
            const social = el('div', 'side-social');
            socialLinks.forEach((link) => {
                const item = el('a', 'side-social-link', link.innerHTML);
                item.href = link.getAttribute('href');
                item.target = '_blank';
                item.rel = 'noopener';
                const label = link.getAttribute('aria-label') || '';
                item.setAttribute('aria-label', label);
                item.dataset.tip = label;
                social.appendChild(item);
            });
            panel.appendChild(social);
        }
        document.body.prepend(panel);

        // Show the Photography link only when everything still fits in the panel's height
        const fitSidebarExtras = () => {
            if (!panel.getClientRects().length) return;   // panel not shown (top bar, or a narrow window)
            photoLink.hidden = false;
            photoLink.hidden = panel.scrollHeight > panel.clientHeight + 1;
        };
        let fitFrame = null;
        const scheduleFit = () => {
            cancelAnimationFrame(fitFrame);
            fitFrame = requestAnimationFrame(fitSidebarExtras);
        };
        window.addEventListener('resize', scheduleFit);
        window.addEventListener('load', scheduleFit);   // after fonts and the photo have their size
        scheduleFit();

        // The light/dark switch is the header's own button, moved into the panel while the panel shows
        // (and back when it does not), so it keeps the same look, tooltip and spinning icon motion
        const themeButton = document.getElementById('theme-toggle');
        const themeSlot = actions.querySelector('.side-theme-slot');
        const wideScreen = window.matchMedia('(min-width: 1280px)');
        const placeThemeButton = () => {
            if (!themeButton) return;
            const inPanel = wideScreen.matches && document.documentElement.classList.contains('layout-sidebar');
            if (inPanel && themeButton.parentElement !== themeSlot) {
                themeSlot.appendChild(themeButton);
            } else if (!inPanel && themeButton.parentElement === themeSlot) {
                layoutToggle.before(themeButton);   // its place in the header, just left of the layout button
            }
        };
        placeThemeButton();
        wideScreen.addEventListener('change', placeThemeButton);

        // Switching animates with a View Transition where the browser has one (the page cross-fades,
        // the panel slides in from the left, the top bar slides down; see style.css); otherwise, or
        // when the visitor prefers reduced motion, it switches at once. focusAfter (optional) gets
        // keyboard focus once the new layout is on screen.
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const setLayout = (sidebar, focusAfter) => {
            const value = sidebar ? 'sidebar' : 'top';
            document.cookie = `layout=${value}; path=/; SameSite=Lax`;   // no expiry: a session cookie
            // backup for when cookies are not kept (file:// pages, blocked cookies); read by the <head> script
            try { sessionStorage.setItem('layout', value); } catch (e) { }
            const apply = () => {
                document.documentElement.classList.toggle('layout-sidebar', sidebar);
                placeThemeButton();
                fitSidebarExtras();
                if (focusAfter) focusAfter.focus();
            };
            if (document.startViewTransition && !reducedMotion.matches && !isPerfLite()) {
                // the header and panel are named for the animation only while it runs (style.css)
                const root = document.documentElement;
                root.classList.add('layout-switching');
                document.startViewTransition(apply).finished
                    .finally(() => root.classList.remove('layout-switching'));
            } else {
                apply();
            }
        };
        // A page brought back by Back / Forward (from the browser's page cache) still shows the layout it
        // was left with: match it to the current choice, read as the <head> script reads it
        window.addEventListener('pageshow', (event) => {
            if (!event.persisted) return;
            let saved = (document.cookie.match(/(?:^|; )layout=(top|sidebar)(?:;|$)/) || [])[1];
            try { saved = saved || sessionStorage.getItem('layout'); } catch (e) { }
            document.documentElement.classList.toggle('layout-sidebar', saved !== 'top');
            placeThemeButton();
            fitSidebarExtras();
        });

        // Moving to another page of the site: a quick cross-fade of the content while the sidebar and the
        // header stay still (cross-document View Transition, @view-transition in style.css). As in the
        // switch above, the names that keep them still are set only while it runs.
        const holdFrame = (event) => {
            const transition = event.viewTransition;
            if (!transition) return;
            if (isPerfLite()) { transition.skipTransition(); return; }
            const root = document.documentElement;
            root.classList.add('page-switching');
            transition.finished.finally(() => root.classList.remove('page-switching'));
        };
        window.addEventListener('pageswap', holdFrame);
        window.addEventListener('pagereveal', holdFrame);

        layoutToggle.addEventListener('click', () => setLayout(true, actions.querySelector('.side-layout')));
        actions.querySelector('.side-layout').addEventListener('click', () => setLayout(false, layoutToggle));

        // Keyboard shortcut: B switches between the top bar and the sidebar (wide screens only).
        // Ignored while typing in a field, with Ctrl / Alt / Cmd held, or while a popup is open.
        document.addEventListener('keydown', (event) => {
            if (event.key.toLowerCase() !== 'b' || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
            if (!wideScreen.matches) return;
            if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
            // a popup counts only while it is actually on screen (the closed search box keeps its
            // aria-modal panel in the page, hidden by its wrapper, so the attribute alone is not enough)
            const popupOpen = [...document.querySelectorAll('dialog[open], [aria-modal="true"]')]
                .some((popup) => popup.getClientRects().length > 0);
            if (popupOpen) return;
            event.preventDefault();
            setLayout(!document.documentElement.classList.contains('layout-sidebar'));
        });
    }

    // --- Theme Switcher ---
    // The 'dark' class itself is applied by a small inline script in <head>
    // (before first paint), so here we only sync the icons and handle clicks.
    const themeToggle = document.getElementById('theme-toggle');

    const syncThemeIcons = () => {
        // which icon shows is decided in style.css from the 'dark' class, so the button has its
        // final size from the first paint and the header never shifts on load
        const isDark = document.documentElement.classList.contains('dark');
        // hover tooltip (data-tip, styled in style.css) + screen-reader name saying what a click will do
        const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';
        themeToggle.dataset.tip = label;
        themeToggle.setAttribute('aria-label', label);
        // mobile browsers tint their address bar to match the page
        themeColor.content = getComputedStyle(document.documentElement)
            .getPropertyValue(isDark ? '--bg-dark-primary' : '--bg-light-primary').trim();
    };
    const themeColor = document.createElement('meta');
    themeColor.name = 'theme-color';
    document.head.appendChild(themeColor);

    syncThemeIcons();

    // The theme was switched on another page or in another tab: this page follows (a page brought back
    // by Back / Forward would otherwise still show the old one)
    const followSavedTheme = () => {
        let saved = null;
        try { saved = localStorage.getItem('theme'); } catch (e) { }
        if (saved !== 'light' && saved !== 'dark') return;
        document.documentElement.classList.toggle('dark', saved === 'dark');
        syncThemeIcons();
    };
    window.addEventListener('storage', (event) => { if (event.key === 'theme') followSavedTheme(); });
    window.addEventListener('pageshow', (event) => { if (event.persisted) followSavedTheme(); });

    const switchTheme = () => {
        const root = document.documentElement;
        root.classList.add('theme-switching');
        const isDark = root.classList.toggle('dark');
        try { localStorage.setItem('theme', isDark ? 'dark' : 'light'); } catch (e) { }   // storage blocked: the switch still works on this page
        syncThemeIcons();

        // Spin the new sun/moon icon in (restart the animation on every click)
        themeToggle.classList.remove('is-spinning');
        void themeToggle.offsetWidth;   // also settles the new colours before transitions are allowed again
        themeToggle.classList.add('is-spinning');
        root.classList.remove('theme-switching');
    };

    // The new theme opens as a circle growing out of the button until it covers the farthest corner;
    // the circle shows the page itself in its new colours (a View Transition). The heavy step,
    // recolouring the page, is done before anything moves. A short fade takes the circle's place with
    // reduced motion, and on a device where the circle was seen to stutter (below 20 fps; kept for
    // the tab's session, like lite mode).
    const THEME_FADE_KEY = 'theme-fade';
    let circleTooSlow = false;
    try { circleTooSlow = sessionStorage.getItem(THEME_FADE_KEY) === '1'; } catch (e) { }
    const watchCircle = (circle) => {
        const start = performance.now();
        let frames = 0;
        let raf = requestAnimationFrame(function count() {
            frames += 1;
            raf = requestAnimationFrame(count);
        });
        circle.onfinish = () => {
            cancelAnimationFrame(raf);
            if (document.hidden || frames / (performance.now() - start) >= 0.02) return;   // frames per ms
            circleTooSlow = true;
            try { sessionStorage.setItem(THEME_FADE_KEY, '1'); } catch (e) { }
        };
        circle.oncancel = () => cancelAnimationFrame(raf);
    };

    const themeOrigin = document.createElement('span');
    themeOrigin.className = 'theme-origin';
    themeToggle.appendChild(themeOrigin);

    // Where the running transition has put a named element; null if it does not have it
    const placeInReveal = (name) => {
        const { transform } = getComputedStyle(document.documentElement, `::view-transition-group(${name})`);
        if (!transform.startsWith('matrix')) return null;
        const { e: x, f: y } = new DOMMatrix(transform);
        return { x, y };
    };

    // Centre of the button and size of the screen, as the running transition sees them. On phones its
    // area also covers the address bar, so the button's place on the page would be too high up.
    const revealArea = () => {
        const origin = placeInReveal('theme-origin');
        if (origin) {
            const area = getComputedStyle(document.documentElement, '::view-transition-group(root)');
            return { ...origin, width: parseFloat(area.width), height: parseFloat(area.height) };
        }
        const box = themeToggle.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2, width: window.innerWidth, height: window.innerHeight };
    };

    // Phones: the address bar slides away and back while scrolling, and the browser fits the page to it
    // only once the scroll and the touch are over. In between, a transition would draw the page as if
    // the bar were still away, too high by its height: the header would vanish under it. That state
    // shows: a fixed full-height layer is not as tall as the visible page.
    const touchScreen = window.matchMedia('(hover: none), (max-width: 767.98px)');
    const fixedLayer = document.querySelector('.bg-decor');
    const barFitted = () => !touchScreen.matches || !fixedLayer
        || Math.abs(fixedLayer.offsetHeight - window.innerHeight) <= 1;
    let pageMovedAt = -Infinity;
    const pageMoved = () => { pageMovedAt = performance.now(); };
    window.addEventListener('scroll', pageMoved, { passive: true });
    window.addEventListener('resize', pageMoved);

    // calls back with true once the page fits and has held still for 3 frames, or false after half a second
    const whenBarFitted = (done) => {
        if (barFitted() && (!touchScreen.matches || performance.now() - pageMovedAt > 600)) { done(true); return; }
        const started = performance.now();
        let height = null;
        let calm = 0;
        const check = () => {
            calm = barFitted() && window.innerHeight === height ? calm + 1 : 0;
            height = window.innerHeight;
            if (calm >= 3) done(true);
            else if (performance.now() - started > 500) done(false);
            else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
    };

    // without a transition: the page switches and its content fades back in; the header never leaves
    const switchInPlace = () => {
        switchTheme();
        document.querySelectorAll('body > :is(main, footer)').forEach((part) => {
            part.animate({ opacity: [0.3, 1] }, { duration: 200, easing: 'ease-out' });
        });
    };

    let themeReveal = null;
    let themeWaiting = false;
    themeToggle.addEventListener('click', () => {
        if (themeWaiting) return;
        if (!document.startViewTransition) { switchInPlace(); return; }
        themeWaiting = true;
        whenBarFitted((fitted) => {
            themeWaiting = false;
            if (fitted) revealTheme();
            else switchInPlace();
        });
    });

    const revealTheme = () => {
        const root = document.documentElement;
        const fadeOnly = circleTooSlow || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        document.querySelectorAll('.story-sticky, .photo-hero').forEach((pinned) => {
            const held = pinned.getBoundingClientRect().top - pinned.parentElement.getBoundingClientRect().top;
            pinned.style.setProperty('--held-top', `${held}px`);
        });
        root.classList.add('theme-reveal');
        const reveal = document.startViewTransition(switchTheme);
        themeReveal = reveal;
        // the address bar moves meanwhile: drop the pictures and show the page itself, already switched
        const dropReveal = () => { if (!barFitted() || window.innerHeight !== height) reveal.skipTransition(); };
        const height = window.innerHeight;
        const viewports = touchScreen.matches ? [window, window.visualViewport].filter(Boolean) : [];
        viewports.forEach((viewport) => viewport.addEventListener('resize', dropReveal));
        reveal.ready.then(() => {
            dropReveal();
            // the page, and on phones the header, which is a layer of its own (style.css)
            const layers = { root: { x: 0, y: 0 } };
            const header = placeInReveal('site-header');
            if (header) layers['site-header'] = header;
            const { x, y, width, height } = revealArea();
            const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
            const [circle] = Object.entries(layers).map(([name, layer]) => {
                const pseudoElement = `::view-transition-new(${name})`;
                if (fadeOnly) {
                    return root.animate({ opacity: [0, 1], clipPath: ['none', 'none'] }, { duration: 180, easing: 'ease-out', fill: 'both', pseudoElement });
                }
                // one and the same circle, measured from each layer's own corner
                const centre = `${x - layer.x}px ${y - layer.y}px`;
                return root.animate(
                    { clipPath: [`circle(0px at ${centre})`, `circle(${radius}px at ${centre})`] },
                    { duration: 420, easing: 'cubic-bezier(0.5, 0, 0.2, 1)', fill: 'both', pseudoElement },
                );
            });
            if (!fadeOnly) watchCircle(circle);
        }).catch(() => { });   // skipped (a second click, a hidden tab): the theme has switched anyway
        // a quick second click starts a new reveal, which still needs the class
        reveal.finished.finally(() => {
            viewports.forEach((viewport) => viewport.removeEventListener('resize', dropReveal));
            if (themeReveal === reveal) root.classList.remove('theme-reveal');
        });
    };

    // --- Colour drop on the main buttons ---
    // It spreads from where the pointer enters and drains where the mouse leaves (same buttons as "The colour drop" in style.css).
    // The "View all" links only get .is-lit here: their colour grows out of the arrow's circle instead.
    document.querySelectorAll('.more-link, .resume-btn, .side-cv, .cp-official, .news-more-btn, .action-btn, .photo-profile-btn, .pub-link:not(.is-disabled)').forEach((button) => {
        let drainTimer = null;
        ['pointerenter', 'pointerleave'].forEach((type) => button.addEventListener(type, (event) => {
            // A finger's drop drains where it began: once the finger moves, the touch becomes a scroll and
            // "leaves" at a point far outside the button, and moving the drop there would blank the button.
            if (type === 'pointerenter' || event.pointerType === 'mouse') {
                const box = button.getBoundingClientRect();
                button.style.setProperty('--drop-x', `${event.clientX - box.left}px`);
                button.style.setProperty('--drop-y', `${event.clientY - box.top}px`);
            }
            clearTimeout(drainTimer);
            if (type === 'pointerenter') {
                button.classList.add('is-lit');
            } else {
                // a finger "leaves" the moment it lifts: stay lit long enough for the drop to fill
                drainTimer = setTimeout(() => button.classList.remove('is-lit'), event.pointerType === 'touch' ? 450 : 0);
            }
        }));
        // back from the page this button opened: the pointer is no longer known to be on it
        window.addEventListener('pageshow', (event) => { if (event.persisted) button.classList.remove('is-lit'); });
    });

    // --- Background curves on portrait screens ---
    // Split the background artwork into its two curve fans (top-right and bottom-left),
    // each in its own SVG so CSS can pin it to its corner on phones (see style.css).
    const bgDecorSvg = document.querySelector('.bg-decor svg');
    if (bgDecorSvg) {
        const corners = [
            { className: 'bg-decor-corner bg-decor-top-right', viewBox: '740 -10 710 440', align: 'xMaxYMin', startsAt: 'M1450' },
            { className: 'bg-decor-corner bg-decor-bottom-left', viewBox: '-10 470 710 440', align: 'xMinYMax', startsAt: 'M-10' },
        ];

        corners.forEach(({ className, viewBox, align, startsAt }) => {
            const cornerSvg = bgDecorSvg.cloneNode(false); // keeps stroke/fill attributes, no children
            cornerSvg.setAttribute('class', className);
            cornerSvg.setAttribute('viewBox', viewBox);
            cornerSvg.setAttribute('preserveAspectRatio', `${align} slice`);
            bgDecorSvg.querySelectorAll('path').forEach((path) => {
                if (path.getAttribute('d').startsWith(startsAt)) {
                    cornerSvg.appendChild(path.cloneNode());
                }
            });
            bgDecorSvg.parentNode.appendChild(cornerSvg);
        });
    }

    // --- Background curves: gentle ripple while scrolling ---
    // Each curve drifts a few SVG units along a slow wave driven by the scroll position.
    // Neighbouring curves are slightly out of phase, so the fan ripples instead of sliding
    // as one block, and the motion eases toward the scroll target so it stays smooth.
    // At the top of the page every curve sits exactly where it is drawn.
    // When a page opens (first visit or reload) the curves also ripple through one full wave on
    // their own and settle back, as if the page had been scrolled; the lines fade in meanwhile
    // (.bg-decor svg in style.css). Scrolling during the intro simply adds to it.
    // Moving the lines redraws the whole screen-sized background every frame, so: only the artwork
    // on screen is moved (CSS shows either the wide SVG or the two corner SVGs), lite mode skips the
    // ripple, and the intro doubles as a frame-rate check that turns lite mode on for slow devices.
    const bgCurves = [];
    document.querySelectorAll('.bg-decor svg').forEach((svg) => {
        const indexInFan = { top: 0, bottom: 0 };
        svg.querySelectorAll('path').forEach((path) => {
            const fan = path.getAttribute('d').startsWith('M1450') ? 'top' : 'bottom';
            bgCurves.push({ svg, path, direction: fan === 'top' ? 1 : -1, lag: indexInFan[fan]++ * 0.45 });
        });
    });

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (bgCurves.length && !prefersReducedMotion && !isPerfLite()) {
        const AMPLITUDE = 8;      // SVG units; a curve moves at most 2x this from its drawn position
        const WAVELENGTH = 900;   // px of scrolling for one full wave
        const EASE = 0.08;        // fraction of the remaining distance covered per frame
        const INTRO_MS = 3000;    // length of the opening ripple
        // frame-rate check: frames between 0.5 s and 2 s into the intro (after the page's own
        // start-up work); a typical frame slower than this means the device cannot keep up
        const PROBE_FROM_MS = 500;
        const PROBE_TO_MS = 2000;
        const SLOW_FRAME_MS = 30; // ~33 fps

        let targetScroll = window.scrollY;
        let currentScroll = targetScroll;
        let frame = null;
        let introStart = null;
        let introRunning = true;
        let activeCurves = [];
        let lastFrameAt = null;
        const frameGaps = [];

        // an SVG hidden with display: none has no client rects
        const pickActiveCurves = () => {
            activeCurves = bgCurves.filter(({ svg }) => svg.getClientRects().length > 0);
        };

        const onScroll = () => {
            targetScroll = window.scrollY;
            if (!frame) {
                pickActiveCurves();
                frame = requestAnimationFrame(renderCurves);
            }
        };

        // slow device: put every line back where it is drawn and stop for good
        const stopRipple = () => {
            cancelAnimationFrame(frame);
            frame = null;
            window.removeEventListener('scroll', onScroll);
            bgCurves.forEach(({ path }) => path.removeAttribute('transform'));
        };

        const tooSlow = (now) => {
            const elapsed = now - introStart;
            if (elapsed < PROBE_FROM_MS) return false;
            if (elapsed <= PROBE_TO_MS) {
                if (lastFrameAt !== null) frameGaps.push(now - lastFrameAt);
                lastFrameAt = now;
                return false;
            }
            if (frameGaps.length < 3) return false;   // tab was in the background: no verdict
            const sorted = frameGaps.splice(0).sort((a, b) => a - b);
            return sorted[Math.floor(sorted.length / 2)] > SLOW_FRAME_MS;
        };

        const renderCurves = (now = performance.now()) => {
            currentScroll += (targetScroll - currentScroll) * EASE;

            // opening ripple: an extra "virtual scroll" of one wavelength, eased in and out to zero
            let intro = 0;
            if (introRunning) {
                introStart ??= now;
                if (tooSlow(now)) {
                    stopRipple();
                    enablePerfLite();
                    disableGlass();   // measured too slow: the header glass goes solid too
                    return;
                }
                const t = Math.min(1, (now - introStart) / INTRO_MS);
                intro = WAVELENGTH * (1 + Math.cos(Math.PI * t)) / 2;
                introRunning = t < 1;
            }

            const phase = ((currentScroll + intro) / WAVELENGTH) * Math.PI * 2;

            activeCurves.forEach(({ path, direction, lag }) => {
                const dx = direction * AMPLITUDE * (Math.sin(phase + lag) - Math.sin(lag));
                const dy = direction * AMPLITUDE * 0.6 * (Math.cos(phase + lag) - Math.cos(lag));
                path.setAttribute('transform', `translate(${dx.toFixed(2)} ${dy.toFixed(2)})`);
            });

            frame = introRunning || Math.abs(targetScroll - currentScroll) > 0.5
                ? requestAnimationFrame(renderCurves) : null;
        };

        window.addEventListener('scroll', onScroll, { passive: true });

        pickActiveCurves();
        frame = requestAnimationFrame(renderCurves);
    }

    // --- Mobile Menu ---
    // The whole page slides down like a card and uncovers the section names above it, then springs back
    // up to close. The button opens and closes it; so does pulling the header down, or the page back
    // up, with a finger. Styles: .mobile-nav / html.menu-open in style.css.
    const mobileMenuButton = document.getElementById('mobile-menu-button');
    const mobileMenu = document.getElementById('mobile-menu');
    const mobileTaToggle = document.getElementById('mobile-ta-toggle');
    const mobileTaSubmenu = document.getElementById('mobile-ta-submenu');

    const closeMobileTaSubmenu = () => {
        if (!mobileTaToggle || !mobileTaSubmenu) {
            return;
        }

        mobileTaSubmenu.classList.remove('is-open');
        mobileTaToggle.setAttribute('aria-expanded', 'false');
    };

    const toggleMobileTaSubmenu = () => {
        if (!mobileTaToggle || !mobileTaSubmenu) {
            return;
        }

        const isOpen = mobileTaSubmenu.classList.toggle('is-open');
        mobileTaToggle.setAttribute('aria-expanded', String(isOpen));
        fitMobileMenu();   // the page makes room for the course list
    };

    const menuList = mobileMenu.firstElementChild;
    const pageLayers = document.querySelectorAll('body > :is(header, main, footer, .bg-decor)');
    const menuScreen = window.matchMedia('(max-width: 767.98px)');
    const pageRoot = document.documentElement;
    const isMenuOpen = () => pageRoot.classList.contains('menu-open');
    let menuDrop = 0;

    // How far the page slides: the height of the list (with the course list at its full height, as it
    // may still be unfolding), always leaving 10rem of the page in view to tap or pull
    const fitMobileMenu = () => {
        let height = menuList.scrollHeight;
        if (mobileTaSubmenu) {
            height -= mobileTaSubmenu.offsetHeight;
            if (mobileTaSubmenu.classList.contains('is-open')) height += mobileTaSubmenu.scrollHeight;
        }
        const pageLeft = 10 * parseFloat(getComputedStyle(pageRoot).fontSize);
        menuDrop = Math.min(height, window.innerHeight - pageLeft);
        pageRoot.style.setProperty('--menu-drop', `${menuDrop}px`);
    };

    // Hold the page y px down while a finger moves it; null hands it back to the stylesheet's spring
    const placePage = (y) => {
        pageLayers.forEach((layer) => { layer.style.translate = y === null ? '' : `0 ${y}px`; });
        menuList.style.translate = y === null ? '' : `0 ${-y}px`;
    };

    const setMobileMenu = (open) => {
        if (!open) {
            closeMobileTaSubmenu();
        } else {
            fitMobileMenu();
        }
        pageRoot.classList.remove('menu-dragging');
        pageRoot.classList.toggle('menu-open', open);
        placePage(null);
        mobileMenuButton.classList.toggle('is-open', open);
        mobileMenuButton.setAttribute('aria-expanded', String(open));
        // the page below is only a surface to tap or pull: its links stay out of reach
        document.querySelectorAll('body > :is(main, footer)').forEach((part) => { part.inert = open; });
    };

    mobileMenuButton.addEventListener('click', () => setMobileMenu(!isMenuOpen()));

    // tapping the page, or pressing Escape, closes it
    document.addEventListener('click', (e) => {
        if (isMenuOpen() && !e.target.closest('header')) {
            setMobileMenu(false);
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isMenuOpen()) {
            setMobileMenu(false);
            mobileMenuButton.focus();
        }
    });

    // turning the phone: refit the open menu, or close it where the full header takes over
    window.addEventListener('resize', () => {
        if (!isMenuOpen()) return;
        if (menuScreen.matches) fitMobileMenu();
        else setMobileMenu(false);
    });

    // Pulling with a finger: the page follows it, stretches with resistance past the open position,
    // and on release springs open or shut, whichever it was heading for.
    let pull = null;
    let pulled = false;
    document.addEventListener('pointerdown', (e) => {
        if (!e.isPrimary) return;
        pulled = false;
        pull = null;
        if (e.pointerType === 'mouse' || !menuScreen.matches || mobileMenu.contains(e.target)) return;
        if (!isMenuOpen() && !e.target.closest('header')) return;
        // from where the page is now, which may be in the middle of a spring
        const from = parseFloat(getComputedStyle(mobileMenu.parentElement).translate.split(' ')[1]) || 0;
        pull = { x: e.clientX, y: e.clientY, from, at: from, lastY: e.clientY, time: e.timeStamp, speed: 0 };
    });
    document.addEventListener('pointermove', (e) => {
        if (!pull || !e.isPrimary) return;
        const moved = e.clientY - pull.y;
        if (!pulled) {
            if (Math.hypot(moved, e.clientX - pull.x) < 10) return;   // still a tap
            if (Math.abs(e.clientX - pull.x) > Math.abs(moved)) { pull = null; return; }
            pulled = true;
            fitMobileMenu();
            pageRoot.classList.add('menu-dragging');
        }
        const y = pull.from + moved;
        pull.at = y > menuDrop ? menuDrop + (y - menuDrop) * 0.3 : Math.max(y, 0);
        pull.speed = (e.clientY - pull.lastY) / Math.max(e.timeStamp - pull.time, 1);   // px per ms
        pull.lastY = e.clientY;
        pull.time = e.timeStamp;
        placePage(pull.at);
    });
    const endPull = (e) => {
        if (!pull || !e.isPrimary) return;
        const speed = e.timeStamp - pull.time < 80 ? pull.speed : 0;   // held still before letting go
        if (pulled) setMobileMenu(pull.at + speed * 150 > menuDrop / 2);
        pull = null;
    };
    document.addEventListener('pointerup', endPull);
    document.addEventListener('pointercancel', endPull);
    // a short pull can still end in a click: it must not also press what is under the finger
    document.addEventListener('click', (e) => {
        if (!pulled || !e.detail) return;
        pulled = false;
        e.preventDefault();
        e.stopPropagation();
    }, true);

    if (mobileTaToggle) {
        mobileTaToggle.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleMobileTaSubmenu();
        });
    }

    // Close mobile menu when a link is clicked, or the search opens
    document.querySelectorAll('#mobile-menu a, #search-button').forEach(link => {
        link.addEventListener('click', () => setMobileMenu(false));
    });

    // Background timeline: entries whose date runs to "Present" get a filled dot and a "Current" tag
    // (styles: .timeline-item.is-current / .timeline-current in style.css). Change the date and it goes away.
    document.querySelectorAll('.timeline-item').forEach((item) => {
        const date = item.querySelector('.timeline-date');
        const title = item.querySelector('.timeline-content h3');
        if (date && title && /present/i.test(date.textContent)) {
            item.classList.add('is-current');
            const tag = document.createElement('span');
            tag.className = 'timeline-current';
            tag.textContent = 'Current';
            title.appendChild(tag);
        }
    });

    // Staggered reveal: items inside an animated section fade up one after another
    // (the animation itself is .reveal-child in style.css; it starts when the section gets .visible)
    const REVEAL_GROUPS = [
        '#research .grid > div',          // Research Interests cards
        '#TA .grid > .course-card',       // TA course cards
        '#news-container > .news-item',   // Recent News lines
        '.timeline-item',                 // Background: education & experience
        '.pub-card',                      // Publications page cards
    ];
    REVEAL_GROUPS.forEach((selector) => {
        document.querySelectorAll(selector).forEach((item, index) => {
            item.classList.add('reveal-child');
            item.style.setProperty('--reveal-delay', `${Math.min(index, 6) * 90}ms`);
        });
    });

    // Loading placeholders: on a slow connection a picture shows a soft shimmer until it arrives,
    // then fades in; embedded slides (Talks page) do the same in their frame. Pictures that are
    // already there (cached) are left alone. Styles: "Loading placeholders" in style.css.
    document.querySelectorAll('img').forEach((img) => {
        if (img.complete && img.naturalWidth) return;
        img.classList.add('is-loading');
        const reveal = () => {
            img.classList.remove('is-loading');
            img.classList.add('is-loaded');
        };
        // decoded first, so the picture fades in whole instead of being drawn during the fade; if that
        // takes long or is not supported, it is shown anyway
        img.addEventListener('load', () => {
            img.decode?.().then(reveal, reveal);
            setTimeout(reveal, img.decode ? 1000 : 0);
        }, { once: true });
        // a picture that fails keeps its space, without the shimmer
        img.addEventListener('error', () => img.classList.remove('is-loading'), { once: true });
    });

    document.querySelectorAll('.seminar-embed iframe').forEach((frame) => {
        const box = frame.parentElement;
        const reveal = () => box.classList.remove('is-loading');
        box.classList.add('is-loading');
        frame.addEventListener('load', reveal, { once: true });
        setTimeout(reveal, 20000);   // never keep the slides hidden if the load event goes missing
    });

    // Page skeleton: a link to another page of the site that takes longer than a moment swaps this
    // page for grey shapes laid out like the page being opened, until it is ready. A page without a
    // shape here (or a link to a spot further down a page) gets none. Styles: "Page skeleton" in
    // style.css. When a page's layout changes, change its shape here too.
    const bars = (height, ...widths) => widths.map((width) => `<span style="width: ${width}; height: ${height}"></span>`).join('');
    const pills = (height, ...widths) => bars(`${height}; border-radius: 999px`, ...widths);
    const skeletonPage = (content, classes = '') =>
        `<div class="pt-12 md:pt-16"><div class="container mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 ${classes}">${content}</div></div>`;
    const skeletonHead = `<div class="skeleton-head">${bars('2.6rem', '24rem')}${bars('1rem', '32rem')}</div>`;
    const courseSkeleton = skeletonPage(
        `<div class="skeleton-head">${bars('1.6rem', '5rem')}${bars('2.6rem', '26rem')}${bars('1rem', '14rem')}</div>` +
        `<div class="cp-layout"><div class="skeleton-stack">${bars('2.4rem', '16rem')}${bars('5.75rem', ...Array(6).fill('100%'))}</div>${bars('31rem', '100%')}</div>`);
    const timelineSkeleton = `<div class="skeleton-stack">${bars('2.4rem', '11rem')}${bars('6.5rem', '100%', '100%', '100%')}</div>`;
    const SKELETONS = {
        index: skeletonPage(
            '<div class="home-photo-col md:w-2/5 flex"><span class="is-round shrink-0 w-72 h-72 md:w-96 md:h-96"></span></div>' +
            '<div class="skeleton-stack w-full md:w-3/5">' +
            `<span class="is-role is-pill" style="width: 17rem; height: 2rem"></span>${bars('3.5rem', '22rem')}${bars('1.2rem', '18rem')}` +
            // the text; on phones it comes after the links, under its heading
            `<div class="skeleton-stack is-text"><span class="is-about" style="width: 7rem; height: 1.5rem"></span>${bars('1rem', '42rem', '40rem', '42rem', '26rem')}${bars('6.5rem', '24rem')}</div>` +
            `<div class="skeleton-row is-links">${bars('3rem', '7.1rem')}${bars('1.5rem', ...Array(5).fill('1.5rem'))}</div></div>`,
            'flex flex-col md:flex-row items-center gap-12'),
        talks: skeletonPage(skeletonHead +
            `<div class="talk-card border"><div class="skeleton-stack mb-6">${pills('1.8rem', '9rem')}${bars('1.8rem', '46rem')}<div class="skeleton-row">${bars('1.6rem', '7rem', '20rem', '17rem')}</div></div>` +
            '<div class="grid grid-cols-1 md:grid-cols-5 gap-8"><span class="md:col-span-2 w-full max-w-md mx-auto" style="aspect-ratio: 1400 / 1982"></span>' +
            `<div class="md:col-span-3"><div class="skeleton-stack">${bars('1.4rem', '7rem')}${bars('1rem', '100%', '80%')}${bars('1.4rem', '8rem')}${bars('1rem', '100%', '92%', '60%', '100%', '85%')}<div class="skeleton-row">${bars('2.6rem', '8.2rem', '9.8rem')}</div></div></div></div></div>`),
        publications: skeletonPage(
            `<div class="skeleton-head">${bars('2.6rem', '16rem')}</div>` +
            '<div class="pub-card"><div class="pub-figure is-loading"><span style="width: 17rem; aspect-ratio: 7 / 5; background: none"></span></div>' +
            `<div class="pub-body skeleton-stack"><div class="skeleton-row is-spread">${bars('1.1rem', '9rem', '6rem')}</div>${bars('1.6rem', '100%')}${bars('1rem', '13rem', '100%', '45%')}` +
            `<div class="skeleton-row">${pills('2.4rem', '5.4rem', '5.7rem', '5rem', '7.5rem')}</div></div>` +
            `<div class="pub-abstract" style="padding: 0.9rem 1.75rem">${bars('1.1rem', '5.5rem')}</div></div>`),
        ta: skeletonPage(
            `${skeletonHead}<div class="skeleton-row">${bars('2.4rem', '3.5rem', '7.5rem', '7.5rem', '7.5rem')}</div>` +
            `<div class="grid grid-cols-1 md:grid-cols-2 gap-8">${bars('10.5rem', '100%', '100%', '100%', '100%')}</div>`),
        background: skeletonPage(`${skeletonHead}<div class="bg-columns grid grid-cols-1 gap-16">${timelineSkeleton.repeat(2)}</div>`),
        photography: '<div class="photo-stage"><div class="photo-hero"></div></div>',
        rl: courseSkeleton,
        robot: courseSkeleton,
        aicps: courseSkeleton,
        amfai: courseSkeleton,
    };
    let skeletonTimer = 0;
    const clearSkeleton = () => {
        clearTimeout(skeletonTimer);
        document.querySelector('.page-skeleton')?.remove();
    };
    document.addEventListener('click', (e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const link = e.target.closest('a[href]');
        if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
        const url = new URL(link.href, location.href);
        if (url.origin !== location.origin || url.pathname === location.pathname || url.hash) return;
        const shape = SKELETONS[url.pathname.split('/').pop().replace(/\.html$/, '') || 'index'];
        if (!shape) return;
        clearSkeleton();
        skeletonTimer = setTimeout(() => {
            const skeleton = document.createElement('div');
            skeleton.className = 'page-skeleton';
            skeleton.setAttribute('aria-hidden', 'true');
            skeleton.innerHTML = `<div class="page-skeleton-inner">${shape}</div>`;
            document.body.appendChild(skeleton);
            skeletonTimer = setTimeout(clearSkeleton, 15000);   // the visit was stopped or failed: give the page back
        }, 300);
    });
    // Back / Forward can bring this page back exactly as it was left
    window.addEventListener('pageshow', (e) => { if (e.persisted) clearSkeleton(); });

    // Scroll animation logic
    const scrollAnimateElements = document.querySelectorAll('.scroll-animate');
    const scrollObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('visible');
                scrollObserver.unobserve(entry.target);
            }
        });
    }, { threshold: 0.06, rootMargin: '0px 0px -4% 0px' });
    scrollAnimateElements.forEach(el => scrollObserver.observe(el));

    // Footer scroll-in: the footer's columns fade up and its lines draw in once it comes into view
    // (styles: "Footer scroll-in" in style.css). It plays once; with reduced motion the footer is
    // left as it is. Arriving straight at the footer (the "Contact" link, a search result) plays
    // it as soon as the footer is on screen.
    const siteFooter = document.querySelector('footer#contact');
    if (siteFooter && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        siteFooter.classList.add('footer-reveal');
        const footerObserver = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                siteFooter.classList.add('is-revealed');
                footerObserver.disconnect();
            }
        }, { threshold: 0.12 });
        footerObserver.observe(siteFooter);
    }

    // --- TA Dropdown (desktop header) ---
    const taDropdown = document.querySelector('.ta-dropdown');
    const taDropdownButton = document.getElementById('ta-dropdown-button');
    const taDropdownLinks = taDropdown ? Array.from(taDropdown.querySelectorAll('.ta-dropdown-menu a')) : [];

    // Highlight the course we're on inside the dropdown
    taDropdownLinks.forEach((link) => {
        link.classList.toggle('is-active', Boolean(currentCourse) && link.dataset.courseLink === currentCourse);
    });

    const closeTaDropdown = () => {
        if (!taDropdown) {
            return;
        }

        taDropdown.classList.remove('is-open');
        if (taDropdownButton) {
            taDropdownButton.setAttribute('aria-expanded', 'false');
        }
    };

    const toggleTaDropdown = () => {
        if (!taDropdown) {
            return;
        }

        const isOpen = taDropdown.classList.toggle('is-open');
        if (taDropdownButton) {
            taDropdownButton.setAttribute('aria-expanded', String(isOpen));
        }
    };

    if (taDropdownButton) {
        taDropdownButton.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleTaDropdown();
        });
    }

    taDropdownLinks.forEach((link) => {
        link.addEventListener('click', closeTaDropdown);
    });

    document.addEventListener('click', (e) => {
        if (taDropdown && !taDropdown.contains(e.target)) {
            closeTaDropdown();
        }
    });

    // --- Active nav link (header + mobile menu) ---
    // The highlighted link follows a "reading line" 35% down the screen: on the home page it is the
    // section crossing that line (Home / News / Publications / TA); on other pages, the page's own
    // link. "Contact" (every page; it points to the footer, id="contact") takes over once the footer
    // reaches the line, or at the very bottom of the page - on wide screens the page ends before
    // the footer can reach the line. A short page that cannot scroll only shows Contact after Contact
    // was clicked. One cheap check per frame while scrolling; links change only when the key does.
    const allNavLinks = document.querySelectorAll('header nav a[data-nav], .mobile-nav a[data-nav], .side-nav a[data-nav]');
    const setActiveNavLink = (key) => {
        allNavLinks.forEach((link) => link.classList.toggle('active', Boolean(key) && link.dataset.nav === key));
        flowIndicator(key);
    };

    // The sidebar's accent bar flows from link to link (.side-indicator in style.css). The last key is
    // kept for the tab, so on a new page the bar stands where it stood on the previous one until the
    // page change has finished on screen (heldKey), then sets off. Moving it at once would play the
    // motion while the page is still being drawn and cross-faded, where nobody sees it.
    const sideNav = document.querySelector('.side-nav');
    const indicator = document.querySelector('.side-indicator');
    const moveIndicator = (key, animate) => {
        const link = [...sideNav.querySelectorAll('.side-link')].find((item) => item.dataset.nav === key);
        if (!link || !link.offsetParent) {   // no link for this page, or it (or the whole panel) is not shown
            indicator.classList.remove('is-shown');
            return;
        }
        const centre = link.offsetTop + link.offsetHeight / 2;
        const fromTop = `${centre}px`;
        const fromBottom = `${sideNav.clientHeight - centre}px`;
        const { style, classList } = indicator;
        const wasShown = classList.contains('is-shown');
        classList.add('is-shown');
        if (style.getPropertyValue('--from-top') === fromTop && style.getPropertyValue('--from-bottom') === fromBottom) return;
        const snap = !animate || !wasShown;
        if (snap) style.transition = 'none';
        classList.toggle('is-up', centre < parseFloat(style.getPropertyValue('--from-top')));
        style.setProperty('--from-top', fromTop);
        style.setProperty('--from-bottom', fromBottom);
        if (snap) {
            void indicator.offsetWidth;   // apply the jump before transitions come back
            style.transition = '';
        }
    };
    let heldKey = null;
    const holdIndicator = () => {
        if (!indicator) return;
        let previous = null;
        try { previous = sessionStorage.getItem('sideNavKey'); } catch (e) { }
        const known = [...sideNav.querySelectorAll('.side-link')].some((item) => item.dataset.nav === previous);
        heldKey = known ? previous : currentPage;
        moveIndicator(heldKey, false);
        // in case the page-change event below never comes (older browsers, or it fired before this script)
        setTimeout(releaseIndicator, 'onpagereveal' in window ? 1200 : 150);
    };
    const releaseIndicator = () => {
        if (heldKey === null) return;
        heldKey = null;
        moveIndicator(activeNavKey, true);
    };
    const flowIndicator = (key) => {
        if (!indicator) return;
        try { sessionStorage.setItem('sideNavKey', key); } catch (e) { }
        if (heldKey === null) moveIndicator(key, true);
    };

    const contactFooter = document.getElementById('contact');
    // Section ids match the nav keys (the TA section's id is "TA"; Research has no header link)
    const spySections = currentPage === 'home' ? [...document.querySelectorAll('#main-content section[id]')] : [];
    let activeNavKey = null;

    const updateActiveNavLink = () => {
        const line = window.innerHeight * 0.35;
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        let key = currentPage;
        spySections.forEach((section) => {
            if (section.getBoundingClientRect().top <= line) {
                key = section.id.toLowerCase();
            }
        });
        if (contactFooter) {
            const atBottom = window.scrollY > 0 && window.scrollY >= maxScroll - 2;
            const cannotScroll = maxScroll <= 2 && location.hash === '#contact';
            if (contactFooter.getBoundingClientRect().top <= line || atBottom || cannotScroll) {
                key = 'contact';
            }
        }
        if (key !== activeNavKey) {
            activeNavKey = key;
            setActiveNavLink(key);
        }
    };

    let navFrame = null;
    const scheduleNavUpdate = () => {
        if (!navFrame) {
            navFrame = requestAnimationFrame(() => { navFrame = null; updateActiveNavLink(); });
        }
    };
    window.addEventListener('scroll', scheduleNavUpdate, { passive: true });
    window.addEventListener('resize', scheduleNavUpdate);
    window.addEventListener('hashchange', scheduleNavUpdate);
    holdIndicator();   // reads the previous page's key before the next line replaces it
    updateActiveNavLink();
    if (indicator) {
        // the panel appeared, or its links moved (window height, Photography link, fonts): follow them
        new ResizeObserver(() => moveIndicator(heldKey ?? activeNavKey, heldKey === null)).observe(sideNav);
        // the new page is about to be shown: let go once its cross-fade is over (or, without one, after two frames)
        window.addEventListener('pagereveal', (event) => {
            const shown = event.viewTransition?.finished ?? Promise.resolve();
            const release = () => requestAnimationFrame(() => requestAnimationFrame(releaseIndicator));
            shown.then(release, release);
        });
        // back / forward from the browser's page cache: set off from the page just left
        window.addEventListener('pageshow', (event) => {
            if (!event.persisted) return;
            holdIndicator();
            flowIndicator(activeNavKey);
        });
    }

    // --- Semester tabs (a course assisted in more than one semester) ---
    // .session-tabs in style.css: on the course page and in the TA popup. A click or the arrow keys choose
    // a tab; onSelect gets its place in the row and whether the visitor chose it. Returns a function that
    // chooses one from code.
    // The accent box flows to the chosen tab like a drop of water. Its two ends hang on springs: the front one
    // sets off first and pulls the drop long, the back one follows and runs into it. The waist, on a loose
    // spring of its own, gets thin while the drop is long and swells when it is pressed together, and
    // wobbles until it lies still. Then the tab's own background takes over, in the same shape (style.css).
    const liquidBox = (list) => {
        const STEP = 1 / 240;   // seconds
        let ends = null;        // while it moves: [left, right], each { x, v, size }
        let waist = null;       // its height, 1 at rest
        let goal = null;
        let front = 0;          // the end that leads: 0 left, 1 right
        let last = 0;
        const pull = (part, to, stiffness, damping) => {
            part.v += ((to - part.x) * stiffness - part.v * damping) * STEP;
            part.x += part.v * STEP;
        };
        const edges = (tab) => [tab.offsetLeft, tab.offsetLeft + tab.offsetWidth];
        const draw = (now) => {
            const width = goal[1] - goal[0];
            const stretch = () => (ends[1].x - ends[0].x) / width;
            last = Math.max(last, now - 50);   // a hidden tab or a slow frame: carry on, don't catch up
            for (; last + STEP * 1000 <= now; last += STEP * 1000) {
                const long = Math.max(stretch() - 1, 0);
                ends.forEach((end, i) => {
                    if (i === front) pull(end, goal[i], 400, 27);
                    else pull(end, goal[i], 110, 12.5);
                    // the back end shrinks as it is pulled along
                    end.size += (Math.max(1 - (i === front ? 0.12 : 0.6) * long, 0.4) - end.size) * 0.15;
                });
                pull(waist, stretch() > 1 ? 1 - 0.95 * (stretch() - 1) : 1 + 1.1 * (1 - stretch()), 650, 10);
            }
            const still = [...ends.map(({ x, v }, i) => [x - goal[i], v]), [(waist.x - 1) * 20, waist.v * 20]]
                .every(([off, speed]) => Math.abs(off) < 0.15 && Math.abs(speed) < 3);
            if (still) {
                ends = null;
                list.classList.remove('is-flowing');
                list.style.removeProperty('--drop');
                return;
            }
            const middle = list.clientHeight / 2;
            const full = list.children[0].offsetHeight / 2;
            const room = middle - 1;   // the drop stays inside the tabs' frame
            // half the height at the two ends and at the waist
            const heights = ends.map(({ size }) => full * size);
            const thin = Math.min(full * Math.max(waist.x, 0.25), room);
            const from = Math.max(ends[0].x, 1) + heights[0];
            const to = Math.min(ends[1].x, list.clientWidth - 1) - heights[1];
            const centre = (from + to) / 2;
            const bend = (centre - from) / 2;
            const side = (sign) => [middle - sign * heights[0], middle - sign * thin, middle - sign * heights[1]];
            const [a, b, c] = side(1);
            const [d, e, f] = side(-1);
            list.style.setProperty('--drop', `path("M${[
                `${from} ${a}`,
                `C${from + bend} ${a} ${centre - bend} ${b} ${centre} ${b}`,
                `C${centre + bend} ${b} ${to - bend} ${c} ${to} ${c}`,
                `A${heights[1]} ${heights[1]} 0 0 1 ${to} ${f}`,
                `C${to - bend} ${f} ${centre + bend} ${e} ${centre} ${e}`,
                `C${centre - bend} ${e} ${from + bend} ${d} ${from} ${d}`,
                `A${heights[0]} ${heights[0]} 0 0 1 ${from} ${a}`,
            ].join('')}Z")`);
            requestAnimationFrame(draw);
        };
        return (old, tab) => {
            goal = edges(tab);
            if (prefersReducedMotion || goal[0] === goal[1]) return;   // or the tabs are not on screen
            front = tab.offsetLeft > old.offsetLeft ? 1 : 0;
            if (ends) return;   // still on its way: it turns to the new goal from where it is
            ends = edges(old).map((x) => ({ x, v: 0, size: 1 }));
            waist = { x: 1, v: 0 };
            last = performance.now();
            list.classList.add('is-flowing');
            draw(last);
        };
    };

    const sessionHash = (term) => term.trim().toLowerCase().replace(/\s+/g, '-');   // "Spring 2027" -> "spring-2027"
    const sessionTabs = (list, onSelect) => {
        const flow = liquidBox(list);
        const select = (index, chosen = false) => {
            const tabs = [...list.children];
            const old = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
            if (old && old !== tabs[index]) flow(old, tabs[index]);
            tabs.forEach((tab, i) => {
                tab.setAttribute('aria-selected', String(i === index));
                tab.tabIndex = i === index ? 0 : -1;
            });
            onSelect(index, chosen);
        };
        list.addEventListener('click', (event) => {
            const tab = event.target.closest('[role="tab"]');
            if (tab) select([...list.children].indexOf(tab), true);
        });
        list.addEventListener('keydown', (event) => {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
            if (!step) return;
            event.preventDefault();
            const tabs = [...list.children];
            const next = (tabs.indexOf(event.target) + step + tabs.length) % tabs.length;
            tabs[next].focus();
            select(next, true);
        });
        return select;
    };

    // Touch screens: a sideways swipe on area goes to the semester on that side, as if its tab was tapped
    // (onSwipe gets its place in the row). A swipe on the tabs themselves takes the box along, so there it
    // counts the other way round.
    const swipeTabs = (area, list, onSwipe) => {
        let start = null;
        area.addEventListener('touchstart', ({ touches, target }) => {
            // two fingers zoom the page, and on a zoomed page one finger moves it about
            const zooming = touches.length > 1 || window.visualViewport?.scale > 1.01;
            start = zooming || list.hidden ? null : { x: touches[0].clientX, y: touches[0].clientY, onTabs: list.contains(target) };
        }, { passive: true });
        area.addEventListener('touchend', ({ changedTouches }) => {
            if (!start) return;
            const dx = changedTouches[0].clientX - start.x;
            const dy = changedTouches[0].clientY - start.y;
            const { onTabs } = start;
            start = null;
            if (Math.abs(dx) < 50 || Math.abs(dx) < 2 * Math.abs(dy)) return;   // a tap, or scrolling
            const now = [...list.children].findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
            const index = now + ((dx < 0) !== onTabs ? 1 : -1);
            if (list.children[index]) onSwipe(index);
        }, { passive: true });
    };

    // Course page: each tab shows its semester's panel. The semester is kept in the address
    // (aicps.html#spring-2026), so a link can open it; without one the newest shows.
    let openSession = () => {};   // also used by the site search, to open the semester of a hit
    const courseSessions = document.querySelector('.cp-hero .session-tabs');
    if (courseSessions) {
        const tabs = [...courseSessions.children];
        const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));
        const hashes = tabs.map((tab) => sessionHash(tab.textContent));
        const select = sessionTabs(courseSessions, (index, chosen) => {
            const wasHidden = panels[index].hidden;
            panels.forEach((panel, i) => { panel.hidden = i !== index; });
            if (wasHidden && !prefersReducedMotion) {
                panels[index].animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
                    { duration: 400, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
            }
            if (chosen) history.replaceState(history.state, '', `${location.pathname}${location.search}#${hashes[index]}`);
        });
        openSession = (panel) => select(panels.indexOf(panel));
        select(Math.max(hashes.indexOf(location.hash.slice(1)), 0));
        window.addEventListener('hashchange', () => {   // a link to a semester on this page, or Back
            const index = location.hash ? hashes.indexOf(location.hash.slice(1)) : 0;
            if (index < 0 || !panels[index].hidden) return;
            select(index);
            tabs[index].focus({ preventScroll: true });   // the link may have gone with its panel
        });

        swipeTabs(courseSessions.closest('.cp-page'), courseSessions, (index) => {
            select(index, true);
            // far down the page: back up to the tabs, where the other semester starts
            if (courseSessions.getBoundingClientRect().top < 0) window.siteScrollTo(courseSessions, { block: 'center' });
        });
    }

    // --- Course Modal (TA page) ---
    const courseData = {
        'amfai': {
            id: 'AI60211',
            title: 'Algorithmic and Mathematical Foundations for AI',
            shortname: 'AMFAI',
            topics: [
                'Linear Algebra, Matrix Theory',
                'Probability Theory, Statistics',
                'Optimization Theory and Algorithms',
                'Searching and Sorting Algorithms',
                'Graph Algorithms, BFS, DFS',
            ],
            link: 'amfai.html'
        },
        'aicps': {
            id: 'AI61006',
            title: 'AI for Cyber Physical Systems',
            shortname: 'AICPS',
            topics: [
                'Introduction',
                'Acting: RL, Q-Learning, SARSA, Gymnasium',
                'Planning: A*, RRT, PRM',
                'Sensing: Kalman Filter, Sensor Fusion, CNN, YOLO',
            ],
            // one tab per semester in the popup, newest first; button: instead of "View Coding Tutorials"
            sessions: [
                { term: 'Spring 2027', note: 'Tutorials will be added during the semester.', button: 'View Semester Page' },
                { term: 'Spring 2026', note: '4 coding tutorials, January to March 2026.' },
            ],
            tutorialUrl: 'aicps.html',
            link: 'https://rhpilab.in/cps.html'
        },
        'rl': {
            id: 'AI31201',
            title: 'Reinforcement Learning',
            shortname: 'RL',
            topics: [
                'Introduction to reinforcement learning',
                'Convergent sequences and series',
                'Dynamic programming',
                'Policy iteration and value iteration',
                'Monte Carlo and temporal-difference learning',
                'Q-learning and SARSA',
                'Deep Q-networks',
                'Policy-based methods',
                'Multi-armed bandits'
            ],
            tutorialUrl: 'rl.html',
            link: 'https://rhpilab.in/rl.html'
        },
        'robot': {
            id: 'AI60209',
            title: 'AI for Robot Autonomy',
            shortname: 'Robot',
            topics: [
                'Module 1: Foundation of robotics',
                'Module 2: Introduction to RL',
                'Module 3: Autonomy with RL',
                'Module 4: Autonomy with dynamical systems',
                'Module 5: Introduction to Model Predictive Control',
                'Module 6: Autonomy under constraints'
            ],
            tutorialUrl: 'robot.html',
            link: 'https://rhpilab.in/robot_autonomy.html'
        }
    };

    // Popups grow out of the spot that was clicked: the click point becomes the box's transform-origin
    // (--modal-origin, see .modal-content in style.css). Keyboard clicks have no point, so they grow
    // from the centre.
    const setModalOrigin = (overlay, event) => {
        const box = overlay.querySelector('.modal-content');
        if (!event || (!event.clientX && !event.clientY)) {
            box.style.removeProperty('--modal-origin');
            return;
        }
        const x = event.clientX - box.offsetLeft;
        const y = event.clientY + overlay.scrollTop - box.offsetTop;
        box.style.setProperty('--modal-origin', `${x}px ${y}px`);
    };

    // While a popup is open the page behind it cannot scroll (html.modal-open in style.css)
    const lockPageScroll = (locked) => document.documentElement.classList.toggle('modal-open', locked);

    const modal = document.getElementById('course-modal');
    const closeModal = () => {
        if (modal) {
            modal.classList.remove('show');
            lockPageScroll(false);
        }
    };

    if (modal) {
        const closeModalBtn = document.getElementById('close-modal');
        const modalId = document.getElementById('modal-id');
        const modalTitle = document.getElementById('modal-title');
        const modalTopics = document.getElementById('modal-topics');
        const modalTutorialBtn = document.getElementById('modal-tutorial-btn');
        const modalTutorialContainer = document.getElementById('modal-tutorial-container');
        const modalFullscreenLink = document.getElementById('modal-fullscreen-link');
        const modalBody = document.getElementById('modal-body');
        const modalSessions = document.getElementById('modal-sessions');
        const modalNote = document.getElementById('modal-session-note');
        const tutorialLabel = modalTutorialBtn.querySelector('span');
        const TUTORIALS = tutorialLabel.textContent;

        let shownCourse = null;
        const selectSession = modalSessions && sessionTabs(modalSessions, (index) => {   // only ta.html has the tabs
            const { term, note, button } = shownCourse.sessions[index];
            modalNote.textContent = note;
            tutorialLabel.textContent = button || TUTORIALS;
            modalTutorialBtn.href = `${shownCourse.tutorialUrl}#${sessionHash(term)}`;
        });
        if (modalSessions) swipeTabs(modal.querySelector('.modal-content'), modalSessions, (index) => selectSession(index, true));

        document.querySelectorAll('.course-card').forEach(card => {
            card.addEventListener('click', (event) => {
                // "View Details" on a TA card is a plain link to the course page, not the popup
                if (event.target.closest('.ta-card-more')) return;
                const data = courseData[card.dataset.course];

                modalId.textContent = data.id;
                modalTitle.textContent = data.title;
                // --i staggers the topics as they fade in (.modal.show #modal-topics li in style.css)
                modalTopics.innerHTML = data.topics.map((topic, i) => `<li style="--i: ${Math.min(i, 8)}">${topic}</li>`).join('');

                // Handle Tutorial Button
                if (data.tutorialUrl) {
                    modalTutorialBtn.href = data.tutorialUrl;
                    modalTutorialContainer.classList.remove('hidden');
                } else {
                    modalTutorialContainer.classList.add('hidden');
                }

                // Semester tabs; the popup opens on the one from the year the cards are filtered by, else the newest
                const { sessions } = data;
                shownCourse = data;
                tutorialLabel.textContent = TUTORIALS;
                if (modalSessions) {
                    modalSessions.hidden = modalNote.hidden = !sessions;
                    modalBody.role = sessions ? 'tabpanel' : null;
                }
                if (modalSessions && sessions) {
                    modalSessions.innerHTML = sessions.map(({ term }) =>
                        `<button type="button" role="tab" aria-controls="modal-body">${term}</button>`).join('');
                    const filteredBy = new URLSearchParams(location.search).get('year');
                    selectSession(Math.max(sessions.findIndex(({ term }) => term.endsWith(filteredBy)), 0));
                }

                // Our own course pages open in the same tab, official course sites in a new one
                // (the button's arrow then points up-right, .modal-btn.is-external in style.css)
                const isExternal = /^https?:/.test(data.link);
                modalFullscreenLink.href = data.link;
                modalFullscreenLink.target = isExternal ? '_blank' : '_self';
                modalFullscreenLink.rel = isExternal ? 'noopener' : '';
                modalFullscreenLink.classList.toggle('is-external', isExternal);
                setModalOrigin(modal, event);
                lockPageScroll(true);
                modal.classList.add('show');
            });
        });

        closeModalBtn.addEventListener('click', closeModal);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                closeModal();
            }
        });
    }

    // --- Course search (TA page) ---
    // Filters the course cards as you type. A card is matched on its semester and year, code, name,
    // short name (RL, AICPS...), instructor and, from courseData, its topics; every word typed must
    // match somewhere. The year chips narrow the list further. Matching words are highlighted,
    // a card found only through a topic shows that topic. The grid fades out, changes and fades back in.
    // Enter opens the card when only one is left; Esc clears. The search is kept in the address bar
    // (?course=...&year=...) so a filtered list can be shared.
    const courseFilterInput = document.getElementById('course-filter-input');
    if (courseFilterInput) {
        const filterBox = courseFilterInput.closest('.course-filter');
        const clearButton = filterBox.querySelector('.course-filter-clear');
        const chipsBox = filterBox.querySelector('.course-filter-chips');
        const filterStatus = document.getElementById('course-filter-status');
        const courseGrid = document.getElementById('course-grid');
        const emptyState = document.querySelector('.course-filter-empty');
        const emptyTitle = emptyState.querySelector('.course-filter-empty-title');

        const escapeText = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
        const IGNORED = new Set(['prof', 'professor', 'dr', 'course', 'courses']);

        const courses = [...courseGrid.querySelectorAll('.course-card')].map((card) => {
            const info = courseData[card.dataset.course] || {};
            // the card's parts (see the .ta-card markup in ta.html); each is searched and highlighted
            const fields = [...card.querySelectorAll('.ta-card-term, .ta-card-code, .ta-card-title, .ta-card-instructor a')]
                .map((el) => ({ el, text: el.textContent.replace(/\s+/g, ' ').trim() }));
            const terms = fields.filter(({ el }) => el.matches('.ta-card-term')).map(({ text }) => text);
            const topics = (info.topics || []).filter((topic) => !/updated soon/i.test(topic))
                .map((text) => ({ text, search: searchable(text) }));
            // the line that names the topic when that is what matched (hidden otherwise), under the instructor
            const topicLine = document.createElement('p');
            topicLine.className = 'course-match';
            topicLine.hidden = true;
            card.querySelector('.ta-card-body').appendChild(topicLine);
            return {
                card, fields, terms, topics, topicLine,
                shortname: info.shortname || '',
                // what the card shows; "fall" finds autumn courses too
                search: searchable([...fields.map((f) => f.text), /autumn/i.test(terms.join()) ? 'fall' : ''].join(' ')),
                alias: searchable(info.shortname || ''),
            };
        });
        // every word on the cards, for the smart matching (other word forms, misspellings; see expandTerms)
        const vocabulary = buildVocabulary(courses.flatMap((c) => [c.search, c.alias, ...c.topics.map((tp) => tp.search)]));

        // Wrap the searched words in <mark>
        const markTerms = (text, pattern) => (pattern ? markMatches(text, pattern, 'course-hit') : escapeText(text));

        // One chip per year, newest first, plus "All"
        let activeYear = '';
        const inYear = (course, year) => !year || course.terms.some((term) => term.endsWith(year));
        const years = [...new Set(courses.flatMap((c) => c.terms.map((term) => term.slice(-4))))].sort().reverse();
        chipsBox.innerHTML = ['', ...years].map((year) => `
            <button type="button" class="course-chip" data-year="${escapeText(year)}" aria-pressed="false">
                ${escapeText(year) || 'All'}<span class="course-chip-count"></span>
            </button>`).join('');
        const chips = [...chipsBox.querySelectorAll('.course-chip')];

        // the words typed (punctuation splits them: "AI-31201" -> "ai", "31201"), each with what it matches
        const queryTermsOf = (query) => expandTerms(
            searchTerms(query, /[^\p{L}\p{N}]+/u).filter((t) => !IGNORED.has(t)), vocabulary);
        const has = (record, t) => termScore(t, record) > 0;
        const matchesText = (course, queryTerms) => queryTerms.every((t) => has(course.search, t)
            || has(course.alias, t) || course.topics.some((topic) => has(topic.search, t)));

        // The whole grid fades out, the cards change while they can't be seen, and it fades back in ("Course
        // grid" in style.css). So no jump in their places or heights shows, and every change looks the same.
        // Clicks on the way out only change what comes back; one on the way in turns the fade round.
        const FADE_OUT_MS = 120;   // a little longer than the fade itself
        let updateCards = null;    // puts the latest result on the cards
        let shownCourses = courses;
        let swapTimer = null;

        const applyFilter = (animate = true) => {
            const query = courseFilterInput.value;
            const queryTerms = queryTermsOf(query);
            const pattern = queryTerms.length ? matchPattern(queryTerms) : null;

            const before = shownCourses;
            shownCourses = courses.filter((c) => matchesText(c, queryTerms) && inYear(c, activeYear));
            const shown = shownCourses.length;

            updateCards = () => {
                courses.forEach((course) => {
                    const visible = shownCourses.includes(course);
                    course.card.hidden = !visible;
                    // "View Details" opens the semester from the year the cards are filtered by
                    if (course.terms.length > 1) {
                        const term = activeYear && course.terms.find((t) => t.endsWith(activeYear));
                        course.card.querySelector('.ta-card-more').hash = term ? sessionHash(term) : '';
                    }
                    // the text is only written again to add or remove highlights
                    if (course.marked || (visible && pattern)) {
                        course.fields.forEach(({ el, text }) => { el.innerHTML = markTerms(text, visible ? pattern : null); });
                        course.marked = Boolean(visible && pattern);
                    }
                    // a word that is not on the card itself was found in a topic (or is the short name):
                    // say so on the card, preferring a topic that has all of those words
                    const offCard = visible ? queryTerms.filter((t) => !has(course.search, t)) : [];
                    const topicTerms = offCard.filter((t) => !has(course.alias, t));
                    const topic = topicTerms.length
                        ? course.topics.find((tp) => topicTerms.every((t) => has(tp.search, t)))
                            || course.topics.find((tp) => topicTerms.some((t) => has(tp.search, t)))
                        : null;
                    if (topic) {
                        course.topicLine.innerHTML = `<i class="fa-solid fa-list-ul" aria-hidden="true"></i>`
                            + `<span>Topic: ${markTerms(topic.text, pattern)}</span>`;
                    } else if (offCard.length) {
                        course.topicLine.innerHTML = `<i class="fa-solid fa-tag" aria-hidden="true"></i>`
                            + `<span>Also known as ${markTerms(course.shortname, pattern)}</span>`;
                    } else {
                        course.topicLine.textContent = '';
                    }
                    course.topicLine.hidden = !topic && !offCard.length;
                });
                emptyState.hidden = shown > 0;
                if (!shown) {
                    const when = activeYear ? ` in ${activeYear}` : '';
                    emptyTitle.textContent = queryTerms.length ? `No courses match “${query.trim()}”${when}` : `No courses${when}`;
                }
            };

            // the accent drains from the old chip towards the new one, which fills from the old one's side
            // (.course-chip::before in style.css)
            const oldChip = chips.find((chip) => chip.getAttribute('aria-pressed') === 'true');
            const newChip = chips.find((chip) => chip.dataset.year === activeYear);
            if (oldChip && oldChip !== newChip) {
                const toRight = newChip.offsetLeft > oldChip.offsetLeft;
                oldChip.style.setProperty('--fill-x', toRight ? '100%' : '0%');
                newChip.style.setProperty('--fill-x', toRight ? '0%' : '100%');
            }

            // chips: pressed state, and how many courses each would show with the words typed
            chips.forEach((chip) => {
                const { year } = chip.dataset;
                const count = courses.filter((c) => inYear(c, year) && matchesText(c, queryTerms)).length;
                chip.setAttribute('aria-pressed', String(year === activeYear));
                chip.classList.toggle('is-empty', count === 0);
                chip.querySelector('.course-chip-count').textContent = count;
            });

            const filtered = Boolean(queryTerms.length || activeYear);
            clearButton.hidden = !query;
            filterStatus.textContent = filtered
                ? `Showing ${shown} of ${courses.length} courses${shown === 1 && queryTerms.length ? ' · press Enter to open' : ''}`
                : `${courses.length} courses`;

            // keep the search in the address bar
            const params = new URLSearchParams(location.search);
            query.trim() ? params.set('course', query.trim()) : params.delete('course');
            activeYear ? params.set('year', activeYear) : params.delete('year');
            const search = params.toString();
            history.replaceState(history.state, '', location.pathname + (search ? `?${search}` : '') + location.hash);

            const same = shown === before.length && shownCourses.every((c, i) => c === before[i]);
            if (!animate || prefersReducedMotion || (same && !swapTimer)) {
                updateCards();
            } else if (!swapTimer) {
                courseGrid.classList.add('is-changing');
                swapTimer = setTimeout(() => {
                    swapTimer = null;
                    // the page's entrance (.reveal-child, one card after another) would play again on every
                    // card that was hidden, on top of this fade
                    courses.forEach(({ card }) => card.classList.remove('reveal-child'));
                    updateCards();
                    courseGrid.classList.remove('is-changing');
                }, FADE_OUT_MS);
            }
        };

        courseFilterInput.addEventListener('input', () => applyFilter());
        courseFilterInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && courseFilterInput.value) {
                event.preventDefault();
                courseFilterInput.value = '';
                applyFilter();
            } else if (event.key === 'Enter') {
                if (shownCourses.length === 1) {
                    event.preventDefault();
                    shownCourses[0].card.click();
                }
            }
        });
        clearButton.addEventListener('click', () => {
            courseFilterInput.value = '';
            applyFilter();
            courseFilterInput.focus();
        });
        chipsBox.addEventListener('click', (event) => {
            const chip = event.target.closest('.course-chip');
            if (chip) {
                // pressing the active year again goes back to all
                activeYear = chip.dataset.year === activeYear ? '' : chip.dataset.year;
                applyFilter();
            }
        });
        emptyState.querySelector('.course-filter-reset').addEventListener('click', () => {
            courseFilterInput.value = '';
            activeYear = '';
            applyFilter();
            courseFilterInput.focus();
        });

        // a shared link (ta.html?course=...&year=...) opens with that search
        const initial = new URLSearchParams(location.search);
        courseFilterInput.value = initial.get('course') || '';
        activeYear = years.includes(initial.get('year')) ? initial.get('year') : '';
        applyFilter(false);
    }

    // --- Citation Modal (Publications page) ---
    const citeModal = document.getElementById('cite-modal');
    const citeCopyStatus = document.getElementById('cite-copy-status');
    let citeStatusTimer = null;
    let citeStatusDelay = null;   // holds a message back until the popup has finished opening
    let citeOpenedAt = 0;
    const CITE_OPEN_MS = 150;     // just after the popup starts opening (.modal.show in style.css)

    const closeCiteModal = () => {
        if (citeModal) {
            citeModal.classList.remove('show');
            citeModal.setAttribute('aria-hidden', 'true');
            lockPageScroll(false);
            if (citeCopyStatus) {
                clearTimeout(citeStatusTimer);
                clearTimeout(citeStatusDelay);
                citeCopyStatus.classList.remove('is-visible', 'toast-pop');
                citeCopyStatus.innerHTML = '';
            }
        }
    };

    if (citeModal) {
        const citeTriggers = document.querySelectorAll('.cite-trigger');
        const closeCiteModalBtn = document.getElementById('close-cite-modal');
        const copyCiteBtn = document.getElementById('copy-cite-btn');
        const citeBibtexText = document.getElementById('cite-bibtex-text');
        const citeModalTitle = document.getElementById('cite-modal-title');

        // A message that arrives while the popup is still opening (the automatic copy finishes
        // almost at once) waits until the popup has settled, so it appears just after it and is
        // noticed instead of being lost in the opening animation.
        const setCitationStatus = (message, state = 'success') => {
            if (!citeCopyStatus) return;
            clearTimeout(citeStatusDelay);
            const wait = CITE_OPEN_MS - (performance.now() - citeOpenedAt);
            if (wait > 0) {
                citeStatusDelay = setTimeout(() => showCitationStatus(message, state), wait);
                return;
            }
            showCitationStatus(message, state);
        };

        const showCitationStatus = (message, state) => {
            if (!citeModal.classList.contains('show')) return;
            clearTimeout(citeStatusTimer);

            let iconHtml = '';
            if (state === 'success') {
                iconHtml = '<svg class="shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" style="width: 1rem; height: 1rem;"><path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd"/></svg>';
            } else if (state === 'error') {
                iconHtml = '<svg class="shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" style="width: 1rem; height: 1rem;"><path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clip-rule="evenodd"/></svg>';
            } else if (state === 'pending') {
                iconHtml = '<svg class="shrink-0 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true" style="width: 1rem; height: 1rem;"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>';
            }

            citeCopyStatus.innerHTML = `${iconHtml}<span>${message}</span>`;
            citeCopyStatus.className = 'text-sm';
            citeCopyStatus.classList.add('is-visible', `is-${state}`);

            // Trigger animation pop on each update
            citeCopyStatus.classList.remove('toast-pop');
            void citeCopyStatus.offsetWidth;
            citeCopyStatus.classList.add('toast-pop');

            if (state === 'success') {
                // the BibTeX box lights up once, showing what has been copied
                citeBibtexText.classList.remove('is-copied');
                void citeBibtexText.offsetWidth;
                citeBibtexText.classList.add('is-copied');
                citeStatusTimer = setTimeout(() => {
                    citeCopyStatus.classList.remove('is-visible');
                }, 5000);
            }
        };

        const fallbackCopyToClipboard = (text) => {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.top = '0';
            textarea.style.left = '-9999px';
            textarea.style.opacity = '0';
            const prevFocus = document.activeElement;
            citeModal.appendChild(textarea);
            textarea.focus({ preventScroll: true });
            textarea.select();
            textarea.setSelectionRange(0, text.length);
            let copied = false;
            try {
                copied = document.execCommand('copy');
            } catch (err) {
                copied = false;
            }
            textarea.remove();
            if (prevFocus && typeof prevFocus.focus === 'function') {
                prevFocus.focus({ preventScroll: true });
            }
            return copied;
        };

        const copyCitationToClipboard = () => {
            const text = citeBibtexText.textContent;
            if (!text) {
                setCitationStatus('No BibTeX found for this paper.', 'error');
                return;
            }

            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                navigator.clipboard.writeText(text)
                    .then(() => {
                        setCitationStatus('BibTeX copied to clipboard', 'success');
                    })
                    .catch(() => {
                        if (fallbackCopyToClipboard(text)) {
                            setCitationStatus('BibTeX copied to clipboard', 'success');
                        } else {
                            setCitationStatus('Auto-copy failed. Please copy manually.', 'error');
                        }
                    });
                return;
            }

            if (fallbackCopyToClipboard(text)) {
                setCitationStatus('BibTeX copied to clipboard', 'success');
            } else {
                setCitationStatus('Clipboard access unavailable. Please copy manually.', 'error');
            }
        };

        citeTriggers.forEach((trigger) => {
            trigger.addEventListener('click', (event) => {
                const bibtex = trigger.dataset.bibtex;
                citeModalTitle.textContent = trigger.dataset.citeTitle || 'BibTeX Citation';
                setModalOrigin(citeModal, event);
                lockPageScroll(true);
                citeOpenedAt = performance.now();
                citeBibtexText.classList.remove('is-copied');
                citeModal.classList.add('show');
                citeModal.setAttribute('aria-hidden', 'false');

                if (!bibtex) {
                    citeBibtexText.textContent = '';
                    setCitationStatus('No BibTeX found for this paper.', 'error');
                    return;
                }

                citeBibtexText.textContent = bibtex;
                // copied straight away (it must happen during the click); only the message waits
                copyCitationToClipboard();
            });
        });

        copyCiteBtn.addEventListener('click', copyCitationToClipboard);
        closeCiteModalBtn.addEventListener('click', closeCiteModal);
        citeModal.addEventListener('click', (e) => {
            if (e.target === citeModal) {
                closeCiteModal();
            }
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeModal();
            closeCiteModal();
            closeTaDropdown();
        }
    });

    // --- Deep links (e.g. talks.html#talk-self-study-2025, index.html#news) ---
    // Tailwind styles are generated at runtime, so the browser's own jump can land
    // in the wrong place; re-scroll once the page has fully laid out.
    const scrollToHashTarget = () => {
        const hash = decodeURIComponent(window.location.hash.substring(1));
        const target = hash && document.getElementById(hash);
        if (target) {
            window.siteScrollTo(target);
        }
    };
    window.addEventListener('load', () => requestAnimationFrame(scrollToHashTarget));

    // --- Intro paragraph on phones (home page) ---
    // It is justified, and a line that stops far short of the edge would get wide gaps between its words. The
    // width that makes the lines most alike before stretching is found by trying (down to 80% of the room).
    const intro = document.querySelector('.home-intro');
    if (intro) {
        const phone = window.matchMedia('(max-width: 767px)');
        const range = document.createRange();
        const lineWidths = () => {
            range.selectNodeContents(intro);
            const start = intro.getBoundingClientRect();
            const lines = new Map();   // a line has a box for each piece of text; links and bold text are pieces
            const lineHeight = parseFloat(getComputedStyle(intro).lineHeight);
            for (const box of range.getClientRects()) {
                const line = Math.floor((box.top + box.height / 2 - start.top) / lineHeight);
                lines.set(line, Math.max(lines.get(line) || 0, box.right - start.left));
            }
            return [...lines.values()];
        };
        const fitIntro = () => {
            intro.style.maxWidth = '';
            if (!phone.matches) return;
            const room = intro.clientWidth;
            intro.style.textAlign = 'left';   // to see how long the lines are on their own
            let best = { score: Infinity, width: room };
            for (let width = room; width >= room * 0.8; width -= 2) {
                intro.style.maxWidth = `${width}px`;
                const lines = lineWidths();
                const longest = Math.max(...lines);
                const gaps = lines.slice(0, -1).map((line) => longest - line);   // the last line may be short
                // how uneven the lines are, plus a little for the room given up
                const score = Math.hypot(...gaps) / Math.sqrt(gaps.length) + (room - width) * 0.15;
                if (score < best.score) best = { score, width: Math.ceil(longest) + 1 };
            }
            intro.style.maxWidth = `${best.width}px`;
            intro.style.textAlign = '';
        };
        fitIntro();
        document.fonts?.ready.then(fitIntro);
        let fittedAt = window.innerWidth;
        window.addEventListener('resize', () => {   // not when only the phone's address bar moves
            if (window.innerWidth === fittedAt) return;
            fittedAt = window.innerWidth;
            fitIntro();
        });
    }

    // --- RECENT NEWS: EXPAND OLDER (home page) ---
    const newsContainer = document.getElementById('news-container');
    const loadMoreBtn = document.getElementById('load-more-news');

    // Only the first 4 items show at first; the toggle under the list ("Older news" / "Show less")
    // opens and closes the rest. The list's height glides to its new size, and the older items fade
    // up one after another when they appear (they fade out as it closes).
    let expandOlderNews = () => {};   // also used by the site search, to open the list for a hit in it
    if (newsContainer && loadMoreBtn) {
        const NEWS_SHOWN = 4;
        const older = [...newsContainer.querySelectorAll('.news-item')].slice(NEWS_SHOWN);
        const toggleRow = loadMoreBtn.closest('.news-more');
        const label = loadMoreBtn.querySelector('.news-more-label');
        const count = loadMoreBtn.querySelector('.news-more-count');
        const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
        let expanded = false;
        let resize = null;

        const setOlderHidden = (hide) => older.forEach((item) => item.classList.toggle('hidden-news-item', hide));

        // change what is shown, letting the list's height glide from the old size to the new one
        const glide = (change, duration) => {
            const from = newsContainer.offsetHeight;
            resize?.cancel();
            change();
            const to = newsContainer.offsetHeight;
            if (prefersReducedMotion || from === to) {
                return null;
            }
            newsContainer.style.overflow = 'hidden';
            resize = newsContainer.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration, easing: EASE });
            resize.onfinish = resize.oncancel = () => { newsContainer.style.overflow = ''; };
            return resize;
        };

        const render = () => {
            loadMoreBtn.setAttribute('aria-expanded', String(expanded));
            label.textContent = expanded ? 'Show less' : 'Older news';
            count.textContent = expanded ? '' : older.length;
            count.hidden = expanded;
        };

        const setExpanded = (open) => {
            if (open === expanded) {
                return;
            }
            expanded = open;
            render();
            if (open) {
                glide(() => setOlderHidden(false), 500);
                if (!prefersReducedMotion) {
                    older.forEach((item, i) => item.animate(
                        [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
                        { duration: 450, delay: 80 + i * 60, easing: EASE, fill: 'backwards' }));
                }
            } else {
                // the list closes over the older items while they fade; they are taken out at the end
                const animation = glide(() => setOlderHidden(true), 400);
                if (animation) {
                    setOlderHidden(false);   // keep them in place (clipped) during the glide
                    const fades = older.map((item) => item.animate([{ opacity: 1 }, { opacity: 0 }],
                        { duration: 200, fill: 'forwards' }));
                    const done = () => {
                        fades.forEach((fade) => fade.cancel());
                        newsContainer.style.overflow = '';
                    };
                    animation.onfinish = () => { setOlderHidden(true); done(); };
                    animation.oncancel = done;   // opened again before it finished
                }
            }
        };

        if (older.length) {
            // the section's scroll-in animation (.reveal-child) would restart each time an older item
            // is shown again and run on top of the fade below, so they skip it (they start hidden anyway)
            older.forEach((item) => { item.style.animation = 'none'; });
            setOlderHidden(true);
            toggleRow.hidden = false;
            render();
            loadMoreBtn.addEventListener('click', () => setExpanded(!expanded));
            expandOlderNews = () => {
                if (!expanded) {
                    expanded = true;
                    render();
                    setOlderHidden(false);
                }
            };
        }
    }

    // --- "New" tags on recent news (home page) ---
    // An item counts as new for 30 days. Its date comes from data-date="YYYY-MM-DD" on the .news-item
    // when present, otherwise from its "Mon YYYY" label, read as the 1st of that month.
    // This runs on every visit, so tags disappear by themselves once an item is older than that.
    const NEWS_NEW_DAYS = 60;
    const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

    const newsItemDate = (item, label) => {
        if (item.dataset.date) {
            const exact = new Date(`${item.dataset.date}T00:00:00`);
            if (!Number.isNaN(exact.getTime())) {
                return exact;
            }
        }
        const match = label.trim().match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/);
        const month = match ? MONTHS.indexOf(match[1].toLowerCase()) : -1;
        return month >= 0 ? new Date(Number(match[2]), month, 1) : null;
    };

    let newsYear = null;   // of the item above; phones leave a wider gap where it changes
    document.querySelectorAll('.news-item').forEach((item) => {
        const dateCell = item.firstElementChild;
        const date = dateCell && newsItemDate(item, dateCell.textContent);
        if (date) {
            item.classList.toggle('is-year-start', newsYear !== null && date.getFullYear() !== newsYear);
            newsYear = date.getFullYear();
        }
        const ageInDays = date ? (Date.now() - date.getTime()) / 86400000 : Infinity;

        if (ageInDays >= 0 && ageInDays <= NEWS_NEW_DAYS) {
            const tag = document.createElement('span');
            tag.className = 'news-new-tag';
            tag.textContent = 'New';
            // at the end of the news text, so every row keeps the same height
            const textCell = item.lastElementChild;
            (textCell.querySelector('p') || textCell).appendChild(tag);
            item.classList.add('is-new');
        }
    });

    // --- Site search ---
    // A search button is added to the header on every page. On first use it fetches the pages
    // listed below and indexes the text inside their <main>, so new content is searchable as soon
    // as it is published. Add any new page to SEARCH_PAGES.
    // The footer is the same on every page, so it is indexed once (from the first page) and its
    // results scroll to the footer of the page the visitor is on.
    // Clicking a result opens page.html?q=...&hit=N (plus &in=footer for footer results); the target
    // page then highlights the words and scrolls to the N-th matching block (see highlightSearchHits).
    // The tutorial notebooks are searched through a small pre-built index (SEARCH_NOTEBOOKS, made by
    // `npm run build:search`); their results open the notebook on GitHub in a new tab.
    const SEARCH_PAGES = [
        'index.html', 'publications.html', 'talks.html', 'background.html', 'ta.html',
        'rl.html', 'robot.html', 'aicps.html', 'amfai.html', 'photography.html',
    ];
    const SEARCH_NOTEBOOKS = 'js/search-notebooks.json';
    const NOTEBOOK_RESULTS = 5; // at most this many hits per notebook, so they don't crowd out the pages
    const SEARCH_BLOCKS = 'h1, h2, h3, h4, h5, h6, p, li, td, th, dt, dd, figcaption, blockquote, div, section, article';
    const SEARCH_HEADINGS = /^H[1-4]$/;
    const MAX_RESULTS = 40;
    // the page being viewed ("/" is index.html; also copes with extension-less URLs like /talks)
    const currentFile = (() => {
        const file = decodeURIComponent(location.pathname.split('/').pop()) || 'index.html';
        return file.endsWith('.html') ? file : `${file}.html`;
    })();

    const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const siteUrl = (path) => new URL(path, SITE_ROOT).href;

    // Split the text inside <main> into blocks: each text node belongs to its nearest block element.
    // Runs identically on fetched pages and on the live page, so block numbers match on both.
    const extractBlocks = (root) => {
        const blocks = new Map();
        let heading = '';
        // Words must stay apart across line breaks, icons, blocks and whitespace-only text
        // ("2026<br>Dept." or "<svg>…</svg>Dept." -> "2026 Dept."), so these set a pending space.
        let space = false;
        const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.nodeType === 1) {
                space ||= node.matches(`br, svg, img, ${SEARCH_BLOCKS}`);
                // icon-only links (e.g. the footer's LinkedIn / GitHub icons) are found by their label
                const label = node.getAttribute('aria-label');
                if (label && !node.textContent.trim() && !node.closest('.search-skip')) {
                    blocks.set(node, { element: node, heading, nodes: [], text: label });
                    space = true;
                }
                continue;
            }
            if (!node.nodeValue.trim() || node.parentElement.closest('script, style, noscript, svg, .search-skip')) {
                space = true;
                continue;
            }
            const element = node.parentElement.closest(SEARCH_BLOCKS) || root;
            if (!blocks.has(element)) {
                if (SEARCH_HEADINGS.test(element.tagName)) {
                    heading = '';
                }
                blocks.set(element, { element, heading, nodes: [], text: '' });
            }
            const block = blocks.get(element);
            block.nodes.push(node);
            block.text += (space ? ' ' : '') + node.nodeValue;
            space = false;
            if (SEARCH_HEADINGS.test(element.tagName)) {
                heading = block.text.replace(/\s+/g, ' ').trim();
            }
        }
        return [...blocks.values()].map((block) => {
            block.text = block.text.replace(/\s+/g, ' ').trim();
            return Object.assign(block, searchable(block.text));
        });
    };

    // How many of the expanded terms a block (or title) matches, and how well (see MATCH_SCORE)
    const scoreTerms = (expandedTerms, record) => {
        let count = 0;
        let score = 0;
        expandedTerms.forEach((expanded) => {
            const termMatch = termScore(expanded, record);
            count += termMatch > 0;
            score += termMatch;
        });
        return { count, score };
    };

    let searchIndexPromise = null;
    const loadSearchIndex = () => {
        if (searchIndexPromise) return searchIndexPromise;   // fetched and indexed once per page
        const pages = Promise.all(SEARCH_PAGES.map(async (url) => {
            const response = await fetch(siteUrl(url));
            if (!response.ok) {
                throw new Error(`${url}: ${response.status}`);
            }
            const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
            const title = doc.title.replace(/\s*\|\s*Ranjan Sarkar\s*$/, '').trim();
            const main = doc.querySelector('main') || doc.body;
            const footer = doc.querySelector('footer');
            return {
                url,
                title: url === 'index.html' ? 'Home' : title,
                blocks: extractBlocks(main),
                footerBlocks: footer ? extractBlocks(footer) : [],
            };
        }));
        const notebooks = fetch(siteUrl(SEARCH_NOTEBOOKS))
            .then((response) => (response.ok ? response.json() : []))
            .catch(() => []) // the pages stay searchable without the notebook index
            .then((list) => list.map((notebook) => ({
                url: notebook.url,
                title: notebook.title,
                scope: 'notebook',
                coursePage: notebook.page,
                blocks: notebook.blocks.map((block) => ({ ...block, ...searchable(block.text) })),
            })));
        searchIndexPromise = Promise.all([pages, notebooks]).then(([sitePages, notebookPages]) => {
            // footer hits scroll to the footer of this page (of the home page when on the 404 page)
            const footerUrl = SEARCH_PAGES.includes(currentFile) ? currentFile : 'index.html';
            const footerPage = { url: footerUrl, title: 'Footer', scope: 'footer', blocks: sitePages[0].footerBlocks };
            const pages = [...sitePages, footerPage, ...notebookPages];
            pages.forEach((page) => { page.titleText = searchable(page.title); });
            return { pages, vocabulary: buildVocabulary(pages.flatMap((page) => [page.titleText, ...page.blocks])) };
        }).catch((error) => {
            searchIndexPromise = null; // allow a retry next time
            throw error;
        });
        return searchIndexPromise;
    };

    const snippetHtml = (text, pattern) => {
        const first = Math.max(0, foldInPlace(text).search(pattern));
        let start = Math.max(0, first - 60);
        let end = Math.min(text.length, first + 160);
        if (start > 0) start = text.indexOf(' ', start) + 1 || start;
        if (end < text.length) end = text.lastIndexOf(' ', end) > first ? text.lastIndexOf(' ', end) : end;
        return (start > 0 ? '… ' : '') + markMatches(text.slice(start, end), pattern) + (end < text.length ? ' …' : '');
    };

    // Blocks that match the search: every word of it (minCount = all), or when nothing does, as many
    // words as possible. The page a result opens repeats this to find the same N-th block.
    const searchBlocks = (blocks, expandedTerms, minCount) => blocks
        .map((block) => ({ block, ...scoreTerms(expandedTerms, block) }))
        .filter(({ count }) => count >= minCount);

    // The icon of a result says what it is (Font Awesome, as in the pages). The first rule that fits wins:
    // the link the words are in, then the part of the page they are in, then the kind of text.
    const LINK_ICONS = [
        [/^mailto:/, 'fa-solid fa-envelope'],
        [/\.ipynb$/, 'fa-solid fa-code'],
        [/poster/i, 'fa-solid fa-file-pdf'],
        [/^(CV|Resume)_/, 'fa-solid fa-id-card'],
        [/\barxiv\.org|\bpublications\.html/, 'fa-regular fa-file-lines'],
        [/\btalks\.html|\bidoai/, 'fa-solid fa-person-chalkboard'],
        [/\b(ta|rl|robot|robot_autonomy|aicps|cps|amfai)\.html|\/ta\?/, 'fa-solid fa-chalkboard-user'],
        [/\bbackground\.html/, 'fa-solid fa-graduation-cap'],
        [/\bphotography\.html/, 'fa-regular fa-image'],
        [/\bindex\.html/, 'fa-solid fa-house'],
        [/\bmaps\./, 'fa-solid fa-location-dot'],
        [/\bgithub\.com/, 'fa-brands fa-github'],
        [/\bunsplash\.com/, 'fa-brands fa-unsplash'],
        [/\b500px\.com/, 'fa-brands fa-500px'],
        [/\brhpilab\.in/, 'fa-solid fa-flask'],
        [/prabhatkmishra|adwayresearch|\/faculty\//, 'fa-solid fa-user-tie'],
        [/\biitkgp\.ac\.in|\bvidyamandira/, 'fa-solid fa-building-columns'],
    ];
    // parts of a page that already show an icon of their own: the result uses the same one
    const OWN_ICON = '.home-role, .home-bio dt, .research-card, .talk-meta li, .bg-columns > div, .cp-facts > div, .cp-section';
    const PLACE_ICONS = [
        ['.footer-contact', 'fa-solid fa-location-dot'],
        ['.home-lab', 'fa-solid fa-flask'],
        ['#news', 'fa-regular fa-newspaper'],
        ['#research', 'fa-solid fa-lightbulb'],
        ['#publications', 'fa-regular fa-file-lines'],
        ['[id$="-poster"]', 'fa-solid fa-file-pdf'],
        ['#seminars', 'fa-solid fa-person-chalkboard'],
        ['.cp-syllabus, [id^="cp-syllabus"]', 'fa-solid fa-book-open'],
        ['#TA, .course-page', 'fa-solid fa-chalkboard-user'],
        ['.photo-hero, .photo-section, .photo-story', 'fa-regular fa-image'],
    ];
    const KIND_ICONS = {
        page: 'fa-regular fa-file',
        heading: 'fa-solid fa-hashtag',
        link: 'fa-solid fa-link',
        text: 'fa-solid fa-align-left',
        notebook: 'fa-solid fa-code',
        recent: 'fa-solid fa-clock-rotate-left',
    };
    const iconHtml = (name) => `<i class="${name}"></i>`;
    const linkIcon = (href) => LINK_ICONS.find(([rule]) => rule.test(href))?.[1];
    const blockIcon = ({ element, nodes }, kind, pattern) => {
        if (!element) return iconHtml(KIND_ICONS[kind]);   // a notebook's text
        const link = element.closest('a') || nodes.map((node) => node.parentElement.closest('a'))
            .find((a) => a && foldInPlace(a.textContent).search(pattern) >= 0);
        // an icon-only link (LinkedIn, ORCID...) is shown by that icon
        const shown = link && !link.textContent.trim() && link.querySelector('i, svg');
        if (shown) return shown.outerHTML;
        const name = link && linkIcon(link.getAttribute('href'));
        if (name) return iconHtml(name);
        return element.closest(OWN_ICON)?.querySelector('i')?.outerHTML
            || iconHtml(PLACE_ICONS.find(([place]) => element.closest(place))?.[1] || KIND_ICONS[kind]);
    };

    const runSearch = ({ pages, vocabulary }, query) => {
        const terms = searchTerms(query);
        if (!terms.length) {
            return { results: [] };
        }
        const expandedTerms = expandTerms(terms, vocabulary);
        const pattern = matchPattern(expandedTerms);
        // the target page needs to know which words were matched as misspellings, and how closely
        // (see highlightSearchHits): "leanring:1"
        const fuzzy = expandedTerms.filter((expanded) => expanded.typoLimit !== null)
            .map((expanded) => `${expanded.term}:${expanded.typoLimit}`);

        const collect = (minCount) => {
            const results = [];
            const extra = `${fuzzy.length ? `&fuzzy=${encodeURIComponent(fuzzy.join(' '))}` : ''}${minCount < terms.length ? `&min=${minCount}` : ''}`;
            pages.forEach((page, pageOrder) => {
                const isNotebook = page.scope === 'notebook';
                const titleMatch = scoreTerms(expandedTerms, page.titleText);
                if (page.scope !== 'footer' && titleMatch.count >= minCount) {
                    results.push({
                        page,
                        icon: iconHtml(isNotebook ? KIND_ICONS.notebook : linkIcon(page.url) || KIND_ICONS.page),
                        score: 100 + titleMatch.score + titleMatch.count * 50,
                        order: -1,
                        href: isNotebook ? page.url : siteUrl(page.url),
                        title: markMatches(page.title, pattern),
                        snippet: isNotebook ? 'Open notebook on GitHub' : 'Open page',
                    });
                }
                searchBlocks(page.blocks, expandedTerms, minCount).forEach(({ block, count, score }, hit) => {
                    // notebook blocks come from the pre-built index and say whether they are headings
                    const { element } = block;
                    const isHeading = block.isHeading ?? SEARCH_HEADINGS.test(element.tagName);
                    const isLink = Boolean(element) && (element.matches('a') || (element.children.length === 1 && element.firstElementChild.matches('a')));
                    const kind = isNotebook ? 'notebook' : isHeading ? 'heading' : isLink ? 'link' : 'text';
                    results.push({
                        page,
                        icon: blockIcon(block, kind, pattern),
                        // blocks with more of the words first (when not all of them match), then the closest matches
                        score: count * 50 + score + (isHeading ? 20 : 0) - (isNotebook ? 2 : 0) - pageOrder * 0.01,
                        order: page.blocks.indexOf(block),
                        href: isNotebook
                            ? page.url
                            : siteUrl(`${page.url}?q=${encodeURIComponent(query.trim())}${page.scope ? `&in=${page.scope}` : ''}${extra}&hit=${hit}`),
                        // headings are their own title; other text sits under its section heading
                        title: isHeading ? snippetHtml(block.text, pattern) : markMatches(block.heading || page.title, pattern),
                        snippet: isHeading ? '' : snippetHtml(block.text, pattern),
                    });
                });
            });
            return results;
        };

        // every word; when nothing has them all, one word fewer at a time
        let minCount = terms.length;
        let results = collect(minCount);
        while (!results.length && minCount > 1) {
            minCount -= 1;
            results = collect(minCount);
        }
        // results from the page being viewed come first, then that course's notebooks,
        // then the best matches from everywhere else
        const isHere = ({ page }) => ((!page.scope && page.url === currentFile) ? 2 : page.coursePage === currentFile ? 1 : 0);
        const perNotebook = new Map();
        results = results
            .sort((a, b) => isHere(b) - isHere(a) || b.score - a.score || a.order - b.order)
            .filter(({ page }) => {
                if (page.scope !== 'notebook') {
                    return true;
                }
                perNotebook.set(page, (perNotebook.get(page) || 0) + 1);
                return perNotebook.get(page) <= NOTEBOOK_RESULTS;
            })
            .slice(0, MAX_RESULTS);
        return { results, partial: minCount < terms.length };
    };

    // Header button: it is written in each page's HTML (before the theme toggle) so the header
    // keeps its layout while the page loads; it is only created here if a page lacks it
    let searchButton = document.getElementById('search-button');
    if (!searchButton) {
        searchButton = document.createElement('button');
        searchButton.type = 'button';
        searchButton.id = 'search-button';
        searchButton.className = 'p-2 rounded-full themed-text-secondary focus:outline-none';
        searchButton.setAttribute('aria-label', 'Search this website');
        searchButton.innerHTML = `<svg class="h-6 w-6" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"
            stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
            d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z"/></svg>`;
        themeToggle.parentNode.insertBefore(searchButton, themeToggle);
    }
    // hover tooltip (data-tip, styled in style.css); Macs show the ⌘ key
    searchButton.dataset.tip = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Search (⌘K)' : 'Search (Ctrl+K)';

    const searchDialog = document.createElement('div');
    searchDialog.className = 'search-overlay search-skip';
    searchDialog.hidden = true;
    searchDialog.innerHTML = `
        <div class="search-panel" role="dialog" aria-modal="true" aria-label="Search this website">
            <div class="search-field">
                <svg class="search-field-icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"
                    stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round"
                    stroke-width="2" d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z"/></svg>
                <input type="search" id="search-input" placeholder="Type to search all pages of this website"
                    autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false"
                    aria-controls="search-results" aria-autocomplete="list">
                <kbd class="search-esc">Esc</kbd>
            </div>
            <div class="search-body">
                <div id="search-results" class="search-results" role="listbox" aria-label="Search results"></div>
                <div class="search-footer">
                    <span class="search-status" aria-live="polite"></span>
                    <span class="search-keys" aria-hidden="true">
                        <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
                        <span><kbd>↵</kbd> open</span>
                    </span>
                </div>
            </div>
        </div>`;
    document.body.appendChild(searchDialog);

    const searchPanel = searchDialog.querySelector('.search-panel');
    const searchInput = searchDialog.querySelector('#search-input');
    const searchStatus = searchDialog.querySelector('.search-status');
    const searchResults = searchDialog.querySelector('#search-results');
    let activeResult = -1;
    let searchIsOpen = false;
    let closeTimer = null;
    let panelResize = null;
    let shownResults = new Set(); // page + block of each result on screen (hrefs change with the query)
    const resultKey = (result) => `${result.page.title}|${result.order}`;

    const icon = (path) => `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"
        aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${path}"/></svg>`;
    const ENTER_ICON = icon('M9 10l-5 5 5 5M20 4v7a4 4 0 01-4 4H4');
    const EXTERNAL_ICON = icon('M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14');

    // Recent searches: kept in this browser only (localStorage) and listed when the box opens empty.
    // A search is remembered when one of its results is opened.
    const RECENT_KEY = 'recent-searches';
    const RECENT_MAX = 5;
    const loadRecent = () => {
        try {
            const list = JSON.parse(localStorage.getItem(RECENT_KEY));
            return Array.isArray(list) ? list.filter((item) => typeof item === 'string').slice(0, RECENT_MAX) : [];
        } catch (e) {
            return [];
        }
    };
    const saveRecent = (list) => {
        try {
            if (list.length) {
                localStorage.setItem(RECENT_KEY, JSON.stringify(list));
            } else {
                localStorage.removeItem(RECENT_KEY);
            }
        } catch (e) {
            // storage blocked (private mode etc.): recent searches are simply not kept
        }
    };
    // remove one recent search (the × on its row, or Delete while it is highlighted), then redraw the
    // list with the highlight on the row that took its place
    const forgetSearch = (query, keepHighlight) => {
        const left = loadRecent().filter((item) => item !== query);
        saveRecent(left);
        const next = Math.min(activeResult, left.length - 1);
        updatePanel(() => showIdle());
        if (keepHighlight && next >= 0) {
            setActiveResult(next);
        }
        searchInput.focus();
    };
    const REMOVE_ICON = icon('M6 18L18 6M6 6l12 12');
    const rememberSearch = (query) => {
        const clean = query.trim().replace(/\s+/g, ' ');
        if (clean) {
            saveRecent([clean, ...loadRecent().filter((item) => foldText(item) !== foldText(clean))].slice(0, RECENT_MAX));
        }
    };
    const EMPTY_ICON = icon('M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0zM8.5 8.5l4 4m0-4l-4 4');

    // Change the panel's contents and let its height glide to the new size instead of jumping
    const updatePanel = (change) => {
        const from = searchPanel.offsetHeight;
        panelResize?.cancel();
        change();
        const to = searchPanel.offsetHeight;
        if (from !== to && searchIsOpen && !prefersReducedMotion) {
            panelResize = searchPanel.animate([{ height: `${from}px` }, { height: `${to}px` }],
                { duration: 100, easing: 'ease-out' });
        }
    };

    const setActiveResult = (index, scroll = true) => {
        const items = searchResults.querySelectorAll('a');
        items.forEach((item, i) => item.setAttribute('aria-selected', String(i === index)));
        activeResult = index;
        if (items[index]) {
            if (scroll) {
                items[index].scrollIntoView({ block: 'nearest' });
            }
            searchInput.setAttribute('aria-activedescendant', items[index].id);
        } else {
            searchInput.removeAttribute('aria-activedescendant');
        }
    };

    const renderResults = async () => {
        const query = searchInput.value;
        if (searchTerms(query).length === 0) {
            // an empty box is just the input (plus recent searches, if there are any)
            updatePanel(() => showIdle());
            return;
        }
        let searchIndex;
        try {
            searchIndex = await loadSearchIndex();
        } catch (error) {
            updatePanel(() => showMessage(location.protocol === 'file:'
                ? 'Search needs the site to be served over http (GitHub Pages or a local server), not opened as a file.'
                : 'Search is unavailable right now. Please try again.'));
            return;
        }
        if (query !== searchInput.value) {
            return; // a newer keystroke has already rendered
        }
        const { results, partial } = runSearch(searchIndex, query);
        if (!results.length) {
            updatePanel(() => showMessage(`No results for “${query.trim()}”`, 'Try another word, or check the spelling.'));
            return;
        }

        // Group the results under their page; pages are ordered by their best result
        const groups = new Map();
        results.forEach((result) => {
            if (!groups.has(result.page)) {
                groups.set(result.page, []);
            }
            groups.get(result.page).push(result);
        });

        // only results that were not already on screen fade in,
        // so typing another letter does not make the whole list flicker
        let index = 0;
        const enterClass = (isNew) => (isNew ? ' is-entering' : '');
        const html = [...groups].map(([page, pageResults]) => {
            const isNotebook = page.scope === 'notebook';
            const groupIsNew = pageResults.some((result) => !shownResults.has(resultKey(result)));
            const items = pageResults.map((result) => `
                <a id="search-result-${index++}" role="option" aria-selected="false" href="${result.href}"
                    ${isNotebook ? 'target="_blank" rel="noopener"' : ''}
                    class="search-result${enterClass(!shownResults.has(resultKey(result)))}">
                    <span class="search-result-icon" aria-hidden="true">${result.icon}</span>
                    <span class="search-result-body">
                        <span class="search-result-title">${result.title}</span>
                        ${result.snippet ? `<span class="search-result-text">${result.snippet}</span>` : ''}
                    </span>
                    <span class="search-result-enter">${isNotebook ? EXTERNAL_ICON : ENTER_ICON}</span>
                </a>`).join('');
            return `
            <div class="search-group" role="group" aria-label="${escapeHtml(page.title)}${isNotebook ? ' (notebook)' : ''}">
                <div class="search-group-label${enterClass(groupIsNew)}" aria-hidden="true">${escapeHtml(page.title)}${isNotebook ? '<span class="search-group-badge">Notebook</span>' : ''}</div>
                ${items}
            </div>`;
        }).join('');
        shownResults = new Set(results.map(resultKey));

        updatePanel(() => {
            searchPanel.classList.remove('is-empty', 'is-message', 'is-recent');
            searchStatus.textContent = `${results.length}${results.length === MAX_RESULTS ? '+' : ''} result${results.length === 1 ? '' : 's'}`
                + (groups.size > 1 ? ` on ${groups.size} pages` : '')
                + (partial ? ' · no page has every word, showing the closest' : '');
            searchResults.innerHTML = html;
            searchResults.scrollTop = 0; // a new list starts at its first result
        });
        searchInput.setAttribute('aria-expanded', 'true');
        // no scrollIntoView here: the first result is already at the top, and scrolling while the
        // panel's height is still animating open would shift it
        setActiveResult(0, false);
    };

    // A centred message in place of the results ("No results", errors)
    function showMessage(title, hint = '') {
        searchPanel.classList.remove('is-empty', 'is-recent');
        searchPanel.classList.add('is-message');
        searchResults.innerHTML = `
            <div class="search-message">
                <span class="search-message-icon">${EMPTY_ICON}</span>
                <p class="search-message-title">${escapeHtml(title)}</p>
                ${hint ? `<p class="search-message-hint">${escapeHtml(hint)}</p>` : ''}
            </div>`;
        searchStatus.textContent = title;
        shownResults = new Set();
        searchInput.setAttribute('aria-expanded', 'false');
        setActiveResult(-1);
    }

    // Back to just the input box
    function clearResults() {
        searchPanel.classList.remove('is-message', 'is-recent');
        searchPanel.classList.add('is-empty');
        searchResults.innerHTML = '';
        searchStatus.textContent = '';
        shownResults = new Set();
        searchInput.setAttribute('aria-expanded', 'false');
        setActiveResult(-1);
    }

    // Empty box: the recent searches, or nothing but the input when there are none
    function showIdle() {
        const recent = loadRecent();
        if (!recent.length) {
            clearResults();
            return;
        }
        searchPanel.classList.remove('is-empty', 'is-message');
        searchPanel.classList.add('is-recent');
        searchResults.innerHTML = `
            <div class="search-group" role="group" aria-label="Recent searches">
                <div class="search-group-label search-recent-label">
                    <span>Recent searches</span>
                    <button type="button" class="search-recent-clear" aria-label="Clear all recent searches">Clear all</button>
                </div>
                ${recent.map((query, i) => `
                <div class="search-recent-row" role="none">
                    <a id="search-result-${i}" role="option" aria-selected="false" href="#" data-recent="${escapeHtml(query)}"
                        class="search-result is-recent">
                        <span class="search-result-icon" aria-hidden="true">${iconHtml(KIND_ICONS.recent)}</span>
                        <span class="search-result-body"><span class="search-result-title">${escapeHtml(query)}</span></span>
                        <span class="search-result-enter">${ENTER_ICON}</span>
                    </a>
                    <button type="button" class="search-recent-remove" data-remove="${escapeHtml(query)}"
                        aria-label="Remove ${escapeHtml(query)} from recent searches" title="Remove">${REMOVE_ICON}</button>
                </div>`).join('')}
            </div>`;
        searchStatus.textContent = '';
        shownResults = new Set();
        searchInput.setAttribute('aria-expanded', 'true');
        setActiveResult(-1); // nothing preselected: Enter in the empty box does nothing
    }

    // Opening and closing fade the backdrop and let the panel rise in / sink away (see .is-open in style.css)
    const openSearch = () => {
        clearTimeout(closeTimer);
        searchIsOpen = true;
        searchDialog.hidden = false;
        void searchDialog.offsetWidth; // start the transition from the closed state
        searchDialog.classList.add('is-open');
        document.documentElement.classList.add('search-open');
        searchInput.value = '';
        showIdle();
        searchInput.focus();
        // index after the opening animation, so parsing the pages never stalls it
        setTimeout(() => loadSearchIndex().catch(() => {}), prefersReducedMotion ? 0 : 100);
    };

    const closeSearch = () => {
        searchIsOpen = false;
        searchDialog.classList.remove('is-open');
        document.documentElement.classList.remove('search-open');
        // hand focus back to the header button without leaving its glow on (see .focus-quiet in style.css)
        searchButton.classList.add('focus-quiet');
        searchButton.focus({ focusVisible: false });
        // clear the query and results once the closing animation has finished
        closeTimer = setTimeout(() => {
            searchDialog.hidden = true;
            searchInput.value = '';
            clearResults();
        }, prefersReducedMotion ? 0 : 100);
    };

    searchButton.addEventListener('click', openSearch);
    // warm the index when the pointer heads for a search button, before the click
    document.querySelectorAll('#search-button, [data-open-search]').forEach((element) => element.addEventListener('pointerenter',
        () => (window.requestIdleCallback || setTimeout)(() => loadSearchIndex().catch(() => {})), { once: true }));
    // any other element can open the search too, e.g. the button on the 404 page
    document.querySelectorAll('[data-open-search]').forEach((element) => element.addEventListener('click', openSearch));
    searchButton.addEventListener('blur', () => searchButton.classList.remove('focus-quiet'));
    searchInput.addEventListener('input', renderResults);
    // the mouse moves the same selection as the arrow keys, so only one row is ever highlighted
    searchResults.addEventListener('mousemove', (event) => {
        const item = event.target.closest('a');
        const index = item ? [...searchResults.querySelectorAll('a')].indexOf(item) : -1;
        if (index >= 0 && index !== activeResult) {
            setActiveResult(index, false);
        }
    });
    searchResults.addEventListener('click', (event) => {
        if (event.target.closest('.search-recent-clear')) {
            saveRecent([]);
            updatePanel(() => showIdle());
            searchInput.focus();
            return;
        }
        const remove = event.target.closest('.search-recent-remove');
        if (remove) {
            forgetSearch(remove.dataset.remove, false);
            return;
        }
        const item = event.target.closest('a');
        if (!item) {
            return;
        }
        if (item.dataset.recent !== undefined) {
            // a recent search: run it again
            event.preventDefault();
            searchInput.value = item.dataset.recent;
            searchInput.focus();
            renderResults();
        } else {
            rememberSearch(searchInput.value);
        }
    });
    searchDialog.addEventListener('click', (event) => {
        if (event.target === searchDialog) {
            closeSearch();
        }
    });
    searchDialog.addEventListener('keydown', (event) => {
        const count = searchResults.querySelectorAll('a').length;
        if (event.key === 'Escape') {
            event.preventDefault();
            closeSearch();
        } else if (event.key === 'ArrowDown' && count) {
            event.preventDefault();
            setActiveResult((activeResult + 1) % count);
        } else if (event.key === 'ArrowUp' && count) {
            event.preventDefault();
            setActiveResult((activeResult - 1 + count) % count);
        } else if (event.key === 'Enter' && event.target === searchInput && activeResult >= 0) {
            event.preventDefault();
            searchResults.querySelectorAll('a')[activeResult].click();
        } else if (event.key === 'Delete' && event.target === searchInput && activeResult >= 0
            && searchPanel.classList.contains('is-recent')) {
            // Delete removes the highlighted recent search
            event.preventDefault();
            forgetSearch(searchResults.querySelectorAll('a')[activeResult].dataset.recent, true);
        } else if (event.key === 'Tab') {
            // keep focus inside the dialog
            const focusable = [searchInput, ...searchResults.querySelectorAll('a, button')];
            const index = focusable.indexOf(document.activeElement);
            const next = event.shiftKey ? index - 1 : index + 1;
            if (next < 0 || next >= focusable.length) {
                event.preventDefault();
                focusable[next < 0 ? focusable.length - 1 : 0].focus();
            }
        }
    });
    document.addEventListener('keydown', (event) => {
        const typing = event.target.closest('input, textarea, select, [contenteditable="true"]');
        if (!searchIsOpen && (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') || (event.key === '/' && !typing))) {
            event.preventDefault();
            openSearch();
        }
    });

    // Arriving from a search result: highlight the words and scroll to the chosen block
    const highlightSearchHits = () => {
        const params = new URLSearchParams(location.search);
        const query = params.get('q');
        const scope = document.querySelector(params.get('in') === 'footer' ? 'footer' : 'main');
        if (!query || !scope) {
            return;
        }
        // the same matching as the search that made the link (see runSearch), so hit=N is the same block
        const terms = searchTerms(query);
        const blocks = extractBlocks(scope);
        const typoLimits = new Map((params.get('fuzzy') || '').split(' ').filter(Boolean)
            .map((item) => item.split(':')).map(([term, limit]) => [term, Number(limit)]));
        const expandedTerms = expandTerms(terms, buildVocabulary(blocks), typoLimits);
        const minCount = Math.min(Number(params.get('min')) || terms.length, terms.length);
        const matches = searchBlocks(blocks, expandedTerms, minCount).map(({ block }) => block);
        const pattern = matchPattern(expandedTerms);

        matches.forEach((block) => {
            block.nodes.forEach((node) => {
                const text = node.nodeValue;
                const lower = foldInPlace(text);
                const fragment = document.createDocumentFragment();
                let last = 0;
                for (const match of lower.matchAll(pattern)) {
                    fragment.append(text.slice(last, match.index));
                    const mark = document.createElement('mark');
                    mark.className = 'search-hit';
                    mark.textContent = text.slice(match.index, match.index + match[0].length);
                    fragment.append(mark);
                    last = match.index + match[0].length;
                }
                if (last > 0) {
                    fragment.append(text.slice(last));
                    node.replaceWith(fragment);
                }
            });
        });

        const target = matches[Number(params.get('hit')) || 0] || matches[0];
        if (target) {
            if (target.element.closest('.hidden-news-item')) {
                expandOlderNews();   // the hit is in the collapsed older news: open it first
            }
            target.element.closest('details')?.setAttribute('open', '');   // or in a closed abstract
            const semester = target.element.closest('[role="tabpanel"][hidden]');   // or under another semester's tab
            if (semester) openSession(semester);
            target.element.classList.add('search-target');
            // wait a frame so layout (fonts, scroll animations) has settled
            requestAnimationFrame(() => window.siteScrollTo(target.element, { block: 'center' }));
        }
        // tidy the address bar; the highlights stay until the page is reloaded
        params.delete('q');
        params.delete('in');
        params.delete('hit');
        params.delete('fuzzy');
        params.delete('min');
        const rest = params.toString();
        history.replaceState(history.state, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
    };
    highlightSearchHits();

    // --- SCROLL TO TOP BUTTON + header depth once the page is scrolled ---
    const scrollToTopBtn = document.getElementById('scroll-to-top');
    const siteHeader = document.querySelector('header');
    // the header's extra top room (style.css "Blurry Header"): once the page has scrolled past it,
    // .is-scrolled slides the header up to compact
    const headerExtra = parseFloat(getComputedStyle(siteHeader).paddingTop) || 0;
    const onScroll = () => {
        if (window.scrollY > 600) {
            scrollToTopBtn.classList.add('show');
        } else {
            scrollToTopBtn.classList.remove('show');
        }
        siteHeader.classList.toggle('is-scrolled', window.scrollY >= Math.max(headerExtra, 1));
    };

    // Opening another page from a compact header: the <head> script of the next page reads this and
    // starts its header compact; here that start is cleared after the first paint, so it grows smoothly.
    // Left at the top, the page also opts out of the browser's scroll restoration for a reload or
    // Back: Chrome restores such a page a few pixels down (up to ~30px), which would already
    // use up the header's extra room. Left scrolled down, the position is restored as usual.
    window.addEventListener('pagehide', () => {
        const compact = window.scrollY >= Math.max(headerExtra, 1);
        try {
            sessionStorage.setItem('headerCompact', compact ? '1' : '0');
        } catch (e) { }
        if ('scrollRestoration' in history) {
            history.scrollRestoration = compact ? 'auto' : 'manual';
        }
    });
    if (document.documentElement.classList.contains('header-enter')) {
        requestAnimationFrame(() => requestAnimationFrame(() => {
            document.documentElement.classList.remove('header-enter');
        }));
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    scrollToTopBtn.addEventListener('click', () => {
        window.siteScrollTo(0);
    });

    // --- Back closes what is open ---
    // The phone menu, the search, a popup or the photo viewer opening adds a step to the browser's history, so
    // Back takes that step and closes it instead of leaving the page. Closed any other way (or left through a
    // link in it) the step stays behind, as taking it back could stop the link; Back then passes over it.
    // history.state.flyout: 'over' on the added step, 'under' on the page's own step below it.
    const isFlyoutOpen = () => pageRoot.matches('.menu-open, .search-open, .modal-open, .photo-lightbox-open');
    let flyoutOpen = false;
    let flyoutUrl = '';
    new MutationObserver(() => {
        if (isFlyoutOpen() === flyoutOpen) return;
        flyoutOpen = !flyoutOpen;
        if (!flyoutOpen) return;
        flyoutUrl = location.href;
        if (history.state?.flyout === 'over') return;   // the step from the last one is still there
        history.replaceState({ flyout: 'under' }, '');
        history.scrollRestoration = 'manual';   // the page stays where it is on the way back
        history.pushState({ flyout: 'over' }, '');
        history.scrollRestoration = 'auto';
    }).observe(pageRoot, { attributeFilter: ['class'] });
    window.addEventListener('popstate', () => {
        const open = isFlyoutOpen();
        if (!open && history.state?.flyout !== 'under') return;
        if (open) {
            // the address may have changed since that step was added (a semester or year chosen)
            history.replaceState(null, '', flyoutUrl);
            history.scrollRestoration = 'auto';
            if (isMenuOpen()) setMobileMenu(false);
            if (searchIsOpen) closeSearch();
            closeModal();
            closeCiteModal();
            window.dispatchEvent(new Event('flyout-back'));   // the photo viewer (js/photography.js)
        } else {
            history.replaceState(null, '');
            history.back();
        }
    });

    // --- FOOTER COPYRIGHT YEAR ---
    const footerBottom = document.querySelector('.footer-bottom');
    if (footerBottom) {
        const currentYear = String(new Date().getFullYear());
        for (const node of footerBottom.childNodes) {
            if (node.nodeType === Node.TEXT_NODE && /\b20\d{2}\b/.test(node.textContent)) {
                node.textContent = node.textContent.replace(/\b20\d{2}\b/, currentYear);
                break;
            }
        }
    }
})();
