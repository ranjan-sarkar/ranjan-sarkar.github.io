// Photography page: the "Selected Frames" carousel, place filters for the gallery and a full-screen
// photo viewer. Photos come from Unsplash or 500px (data-source on each .photo-frame). The page works without this script (every photo and caption is in the HTML; the
// carousel is a plain scrollable strip); this adds the controls. Styles: "Photography page" in style.css.
document.addEventListener('DOMContentLoaded', () => {
    // --- Photo protection ---
    // No right-click / long-press menu ("Save image as", "Open image in new tab") and no dragging a
    // photo out of the page, on every image here, including ones the viewer adds later. Ctrl/Cmd+S
    // (save page, which would save the photos with it) is blocked too. The CSS half is in style.css.
    const isPhoto = (target) => target instanceof Element && target.closest('img, .photo-frame, .photo-slide-btn, .story-frames, .photo-lb-frame, .photo-print');
    document.addEventListener('contextmenu', (event) => { if (isPhoto(event.target)) event.preventDefault(); });
    document.addEventListener('dragstart', (event) => { if (isPhoto(event.target)) event.preventDefault(); });
    document.addEventListener('keydown', (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') event.preventDefault();
    });
    const noDrag = (root) => root.querySelectorAll('img').forEach((img) => { img.draggable = false; });
    noDrag(document);
    new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.tagName === 'IMG') node.draggable = false;
        else noDrag(node);
    }))).observe(document.body, { childList: true, subtree: true });

    const grid = document.getElementById('photo-grid');
    const dialog = document.getElementById('photo-lightbox');
    if (!grid || !dialog) return;

    const items = Array.from(grid.querySelectorAll('.photo-item'));
    const chips = Array.from(document.querySelectorAll('.photo-chip'));
    const status = document.getElementById('photo-filter-status');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    // --- Photo wall ---
    // The gallery's columns become a wall of mixed sizes: photos fill the shortest column in turn, and a wide
    // photo takes two columns where those two are nearly level. The shorter column's photos then grow a
    // little (cropped by a tenth at most), so the edges line up. On phones, where a column is too narrow for a
    // wide photo, the wall is rows instead (phoneRows). --cols and the gap come from style.css, which
    // also deals the photos into their places as the page scrolls ("Photo wall"): --from-x is the way from a
    // photo's place to the middle of the wall, --tilt and --turn how it lies on the stack there.
    const MAX_GROWTH = 1.12;
    let places = new Map();   // each photo shown and its place on the wall: { x, y, w, h }
    const ratioOf = (item) => {
        const img = item.querySelector('img');
        return img.getAttribute('width') / img.getAttribute('height');
    };
    // Phones: a wide photo fills a row; tall ones go two to a row at one height, uncropped, so a tall photo
    // waits for the next tall one (the last fills a row if none is left). Returns where the last row ends.
    const phoneRows = (shown, gap) => {
        let y = 0;
        let waiting = null;
        const addRow = (...row) => {
            const h = (grid.clientWidth - gap * (row.length - 1)) / row.reduce((sum, item) => sum + ratioOf(item), 0);
            let x = 0;
            row.forEach((item) => {
                const w = h * ratioOf(item);
                places.set(item, { x, y, w, h });
                x += w + gap;
            });
            y += h + gap;
        };
        shown.forEach((item) => {
            if (ratioOf(item) > 1.3) {
                addRow(item);
            } else if (waiting) {
                addRow(waiting, item);
                waiting = null;
            } else {
                waiting = item;
            }
        });
        if (waiting) addRow(waiting);
        return y;
    };
    const layoutWall = () => {
        const style = getComputedStyle(grid);
        const gap = parseFloat(style.columnGap);
        const shown = items.filter((item) => !item.hidden);
        const most = Number(style.getPropertyValue('--cols'));
        const onPhone = grid.clientWidth < 640;
        const cols = onPhone ? most : Math.min(most, shown.length);   // a filter with only a photo or two: side by side
        const colWidth = (grid.clientWidth + gap) / cols - gap;
        const ends = Array(cols).fill(0);
        const runs = ends.map(() => []);   // the photos in each column below its last wide one
        const growth = (k, bottom) => (bottom === ends[k] ? 1
            : 1 + (bottom - ends[k]) / runs[k].reduce((sum, place) => sum + place.h, 0));
        const growTo = (k, bottom) => {
            const by = growth(k, bottom);
            let y = runs[k][0]?.y;
            runs[k].forEach((place) => {
                place.h *= by;
                place.y = y;
                y += place.h + gap;
            });
            ends[k] = bottom;
        };
        let sinceWide = cols;
        places = new Map();
        if (onPhone) ends.fill(phoneRows(shown, gap));
        else shown.forEach((item) => {
            const ratio = ratioOf(item);
            let k = ends.indexOf(Math.min(...ends));
            let span = 1;
            if (ratio > 1.3 && sinceWide >= cols && shown.length > most) {
                const pair = [k, k - 1].find((left) => left >= 0 && left + 1 < cols
                    && [left, left + 1].every((c) => growth(c, Math.max(ends[left], ends[left + 1])) <= MAX_GROWTH));
                if (pair !== undefined) {
                    k = pair;
                    span = 2;
                    const bottom = Math.max(ends[k], ends[k + 1]);
                    growTo(k, bottom);
                    growTo(k + 1, bottom);
                }
            }
            const w = colWidth * span + gap * (span - 1);
            const place = { x: k * (colWidth + gap), y: ends[k], w, h: w / ratio };
            for (let c = k; c < k + span; c++) {
                ends[c] += place.h + gap;
                runs[c] = span === 1 ? [...runs[c], place] : [];
            }
            sinceWide = span === 1 ? sinceWide + 1 : 0;
            places.set(item, place);
        });
        const bottom = Math.max(...ends);
        ends.forEach((_, k) => { if (growth(k, bottom) <= MAX_GROWTH) growTo(k, bottom); });

        grid.classList.add('is-wall');
        grid.style.height = `${bottom - gap}px`;
        [...places].forEach(([item, { x, y, w, h }], n) => {
            const side = n % 2 ? 1 : -1;
            const toMiddle = grid.clientWidth / 2 - (x + w / 2);
            const fromX = Math.abs(toMiddle) > 1 ? toMiddle : side * colWidth * 0.4;   // those in the middle sway in too
            item.classList.toggle('is-wide', w > grid.clientWidth * 0.6);
            item.style.cssText = `--i: ${n}; left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px; `
                + `--from-x: ${fromX}px; --tilt: ${side * (7 + (n * 5) % 11)}deg; --turn: ${Math.sign(fromX) * 42}deg`;
            item.querySelector('img').sizes = `${Math.ceil(w)}px`;
        });
    };
    let wallWidth = 0;
    new ResizeObserver(() => {   // the window or the layout button changed the width (not the wall its own height)
        if (grid.clientWidth === wallWidth) return;
        wallWidth = grid.clientWidth;
        layoutWall();
    }).observe(grid);
    layoutWall();

    // A new filter: photos that stay glide from their old places to the new ones, the others fade in
    const shuffleWall = () => {
        const before = places;
        layoutWall();
        if (reduceMotion.matches) return;
        const far = window.innerHeight;
        [...places].forEach(([item, to], n) => {
            const from = before.get(item);
            const start = from ? {
                translate: `${from.x + from.w / 2 - to.x - to.w / 2}px `
                    + `${Math.max(-far, Math.min(far, from.y + from.h / 2 - to.y - to.h / 2))}px`,
                scale: from.w / to.w,
            } : { opacity: 0, scale: 0.8 };
            item.animate([start, {}], {
                duration: 750, delay: Math.min(n, 8) * 30, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards',
            });
        });
    };

    // --- Gallery scroll reveal ---
    // Only for browsers without scroll-driven animations, which can't deal the photos in (see above):
    // photos rise smoothly with a subtle curtain wipe as they enter the viewport.
    // Reduced-motion users (and browsers without IntersectionObserver) see every photo straight away.
    let photoRevealObserver = null;
    const initPhotoReveal = () => {
        if (reduceMotion.matches || CSS.supports('animation-timeline: view()') || !('IntersectionObserver' in window)) {
            items.forEach((item) => item.classList.add('is-revealed'));
            return;
        }
        grid.classList.add('photo-reveal-ready');
        photoRevealObserver = new IntersectionObserver((entries) => {
            let batch = 0;
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                const el = entry.target;
                el.style.setProperty('--reveal-delay', `${Math.min(batch++, 4) * 65}ms`);
                el.classList.add('is-revealed');
                photoRevealObserver.unobserve(el);
            });
        }, { threshold: 0.05, rootMargin: '0px 0px -5% 0px' });
        items.forEach((item) => photoRevealObserver.observe(item));
    };
    initPhotoReveal();

    // --- Sticky "All Photos" bar when sidebar layout is active ---
    // A 1px sentinel just above .photo-all-header tells CSS when the header has docked at the top,
    // switching it from an open centred heading to a sleek frosted single-row bar. Checked on every
    // scroll, not with an IntersectionObserver: a fast scroll can carry the sentinel past the window
    // between two frames, the observer then never fires and the bar stays without its background.
    const allHeader = document.querySelector('.photo-all-header');
    const allSentinel = document.querySelector('.photo-all-sentinel');
    if (allHeader && allSentinel) {
        const syncStuck = () => allHeader.classList.toggle('is-stuck', allSentinel.getBoundingClientRect().top < 0);
        window.addEventListener('scroll', syncStuck, { passive: true });
        window.addEventListener('resize', syncStuck);
        syncStuck();
    }

    // --- Filters ---
    const applyFilter = (filter) => {
        const shouldScrollToResults = Boolean(
            allHeader && allSentinel && allHeader.classList.contains('is-stuck')
        );
        // the accent drains from the old chip towards the new one, which fills from the old one's side
        // (.photo-chip::before in style.css)
        const oldChip = chips.find((c) => c.classList.contains('is-active'));
        const newChip = chips.find((c) => c.dataset.filter === filter);
        if (oldChip && newChip && oldChip !== newChip) {
            const toRight = newChip.offsetLeft > oldChip.offsetLeft;
            oldChip.style.setProperty('--fill-x', toRight ? '100%' : '0%');
            newChip.style.setProperty('--fill-x', toRight ? '0%' : '100%');
        }
        chips.forEach((c) => {
            const on = c.dataset.filter === filter;
            c.classList.toggle('is-active', on);
            c.setAttribute('aria-pressed', String(on));
        });
        let shown = 0;
        items.forEach((item) => {
            const show = filter === 'all' || item.dataset.group === filter;
            item.hidden = !show;
            if (show) {
                shown++;
                if (photoRevealObserver) {
                    item.classList.add('is-revealed');
                    photoRevealObserver.unobserve(item);
                }
            }
        });
        shuffleWall();
        if (status) status.textContent = `Showing ${shown} photo${shown === 1 ? '' : 's'}`;
        if (shouldScrollToResults) {
            requestAnimationFrame(() => {
                if (typeof window.siteScrollTo === 'function') {
                    window.siteScrollTo(allSentinel);
                } else {
                    allSentinel.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
                }
            });
        }
    };

    chips.forEach((chip) => chip.addEventListener('click', () => applyFilter(chip.dataset.filter)));

    // --- Leaving the banner ---
    // The banner is pinned while the page slides up over it. Meanwhile its photo drifts up more slowly,
    // just so far that its sun reaches the header's lower edge together with the page. There the header,
    // clear until then, turns to sunset glass and its own sun takes over, and sinks as the page goes on.
    // The sidebar layout has no header: there its light passes along the top edge instead.
    // This only sets numbers; what moves by them is in style.css ("Banner", "Sunset header", "Passing light").
    const siteHeader = document.querySelector('body > header');
    const sunset = document.querySelector('.header-sunset');
    const sunPass = document.querySelector('.sun-pass');
    const hero = document.querySelector('.photo-hero');
    const heroPhoto = document.querySelector('.photo-hero-img');
    if (siteHeader && sunset && sunPass && hero && heroPhoto) {
        const [sunX, sunY] = heroPhoto.dataset.sun.split(' ').map(Number);
        const clamp = (value) => Math.min(Math.max(value, 0), 1);
        let screen = 0;
        let meet = 1;   // the scroll position at which the page reaches the header (or the top edge)
        let rise = 0;   // how far the sun has to go until then
        const updateBanner = () => {
            const leave = clamp(window.scrollY / meet);
            hero.style.setProperty('--leave', leave);
            hero.classList.toggle('is-text-gone', leave > 0.45);
            siteHeader.classList.toggle('is-over-photo', window.scrollY < meet - 8);
            const set = clamp((window.scrollY - meet) / (screen * 1.5));
            sunset.style.setProperty('--set', set);
            siteHeader.classList.toggle('is-sunlit', window.scrollY >= meet - 8 && set < 1);
            // from a quarter of a screen before the banner is covered to a little over half a screen after
            const pass = clamp((window.scrollY - meet + screen * 0.25) / (screen * 0.85));
            sunPass.hidden = pass === 0 || pass === 1;
            sunPass.style.setProperty('--pass', pass);
            sunPass.style.setProperty('--sun-y', `${(1 - window.scrollY / meet) * rise}px`);   // right on the photo's sun, then on past the edge
        };
        const measureBanner = () => {
            screen = document.documentElement.clientHeight;
            const bar = Math.max(siteHeader.offsetHeight - (parseFloat(getComputedStyle(siteHeader).paddingTop) || 0), 0);
            const top = Math.min(screen - hero.offsetHeight, 0);   // a banner taller than the window is pinned by its lower edge
            meet = Math.max(hero.offsetHeight - bar, 1);
            // the sun's place in the banner: the photo covers its box (object-fit), --pan is its sideways position
            const { offsetWidth: width, offsetHeight: height } = heroPhoto;
            const [fullWidth, fullHeight] = ['width', 'height'].map((side) => Number(heroPhoto.getAttribute(side)));
            const scale = Math.max(width / fullWidth, height / fullHeight);
            const pan = Number(getComputedStyle(heroPhoto).getPropertyValue('--pan'));
            const x = (width - fullWidth * scale) * pan + fullWidth * scale * sunX;
            const y = (height - fullHeight * scale) / 2 + fullHeight * scale * sunY;
            hero.style.setProperty('--pin', `${top}px`);
            hero.style.setProperty('--sun-x', `${x}px`);
            hero.style.setProperty('--sun-y', `${y}px`);
            rise = Math.max(heroPhoto.offsetTop + y + top - bar, 0);
            hero.style.setProperty('--rise', `${rise}px`);
            [sunset, sunPass].forEach((light) => light.style.setProperty('--sun-x', `${x}px`));
            updateBanner();
        };
        window.addEventListener('scroll', updateBanner, { passive: true });
        window.addEventListener('resize', measureBanner);
        new ResizeObserver(measureBanner).observe(hero);   // the layout button changes its width, not the window's
        measureBanner();
        // tabbing back into the banner while the page covers it
        hero.addEventListener('focusin', (event) => {
            if (event.target.matches(':focus-visible') && window.scrollY > meet * 0.2) window.siteScrollTo(0);
        });
    }

    // --- Light on the banner's name ---
    // Tells the glow in the name where the mouse is (.photo-hero h1 in style.css).
    const heroTitle = document.getElementById('photo-hero-title');
    heroTitle?.addEventListener('pointermove', ({ clientX, clientY }) => {
        const box = heroTitle.getBoundingClientRect();
        heroTitle.style.setProperty('--light-x', `${clientX - box.left}px`);
        heroTitle.style.setProperty('--light-y', `${clientY - box.top}px`);
    });

    // --- Prints on phones ---
    // Phones have no hover, so there the fanned prints spread apart as the page scrolls instead:
    // --spread goes from 0 (resting) to 1 (fully spread) while the stack moves up the screen.
    // The transforms that use it are in style.css (max-width: 767px).
    const fan = document.querySelector('.photo-fan');
    const phone = window.matchMedia('(max-width: 767px)');
    if (fan) {
        let fanFrame = 0;
        const updateFan = () => {
            fanFrame = 0;
            if (!phone.matches || reduceMotion.matches) {
                fan.style.removeProperty('--spread');
                return;
            }
            const rect = fan.getBoundingClientRect();
            const vh = window.innerHeight;
            const centre = rect.top + rect.height / 2;
            const spread = Math.min(1, Math.max(0, (vh * 0.9 - centre) / (vh * 0.45)));
            fan.style.setProperty('--spread', spread.toFixed(3));
        };
        const queueFan = () => { if (!fanFrame) fanFrame = requestAnimationFrame(updateFan); };
        window.addEventListener('scroll', queueFan, { passive: true });
        window.addEventListener('resize', queueFan);
        updateFan();
    }

    // --- Doodles drawn again ---
    // While one of these is on screen it fades away every few seconds and draws itself anew (.visible starts
    // the pen, see "Doodles" in style.css). A timer, not an endless animation, so nothing runs in between.
    const REDRAW_MS = 10000;
    const ERASE_MS = 400;   // the fade of .is-erased
    const redraw = (doodle) => {
        if (document.hidden || reduceMotion.matches || document.documentElement.classList.contains('perf-lite')) return;
        doodle.classList.add('is-erased');
        setTimeout(() => {
            doodle.classList.remove('visible', 'is-erased');
            doodle.getBoundingClientRect();   // the strokes are gone before they start again
            doodle.classList.add('visible');
        }, ERASE_MS);
    };
    const redrawTimers = new Map();
    const doodlesOnScreen = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
        clearInterval(redrawTimers.get(target));
        if (isIntersecting) redrawTimers.set(target, setInterval(redraw, REDRAW_MS, target));
    }), { threshold: 0.4 });
    document.querySelectorAll('.doodle-camera, .doodle-places .doodle, .doodle-plane').forEach((doodle) => doodlesOnScreen.observe(doodle));

    // --- Viewer ---
    // Prev / next walk through the gallery photos currently shown by the filter. Beside the photo
    // (under it on phones) a list of all those photos shows where you are and jumps to any of them;
    // it can be hidden, and that choice is remembered. A slideshow button plays the photos one after
    // another; a bar along the bottom of the photo counts down to the next one, and pausing freezes
    // the bar so playing again carries on from there.
    const img = dialog.querySelector('.photo-lb-img');
    const count = dialog.querySelector('.photo-lb-count');
    const title = dialog.querySelector('.photo-lb-title');
    const text = dialog.querySelector('.photo-lb-text');
    const meta = dialog.querySelector('.photo-lb-meta');
    const thumbsList = dialog.querySelector('.photo-lb-thumbs');
    const sidebar = dialog.querySelector('.photo-lb-sidebar');
    const sidebarCount = dialog.querySelector('.photo-lb-sidebar-count');
    const sidebarBtn = dialog.querySelector('[data-lb="sidebar"]');
    const playBtn = dialog.querySelector('[data-lb="play"]');
    const fullBtn = dialog.querySelector('[data-lb="fullscreen"]');
    const musicBtn = dialog.querySelector('[data-lb="music"]');
    const inner = dialog.querySelector('.photo-lightbox-inner');
    const stage = dialog.querySelector('.photo-lb-stage');
    const lbFigure = dialog.querySelector('.photo-lb-figure');
    const lbFrame = dialog.querySelector('.photo-lb-frame');
    const progress = dialog.querySelector('.photo-lb-progress');
    let list = [];
    let thumbs = [];
    let index = 0;
    let opener = null;
    let immersive = false;   // full-screen slideshow mode (see "Full screen" below)

    // the large version of a photo; in full screen, Unsplash photos are asked for at the screen's
    // real pixel width (up to 3000px) instead of the usual 1800px, so they stay sharp on big screens
    const fullUrl = (frame) => {
        const url = frame.dataset.full;
        if (!immersive || !/images\.unsplash\.com/.test(url)) return url;
        const want = Math.min(3000, Math.ceil((screen.width * (window.devicePixelRatio || 1)) / 200) * 200);
        return want > 1800 ? url.replace(/([?&])w=\d+/, `$1w=${want}`) : url;
    };

    const escapeHtml = (value) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

    // slideshow clock: SLIDE_MS per photo, paused / resumed without losing the time already run
    const SLIDE_MS = 4000;
    dialog.style.setProperty('--slide-ms', `${SLIDE_MS}ms`);
    let playing = false;
    let slideTimer = null;
    let slideLeft = SLIDE_MS;
    let slideStarted = 0;
    const startSlideClock = () => {
        slideStarted = performance.now();
        slideTimer = setTimeout(() => show(index + 1, true), slideLeft);
    };
    const stopSlideClock = () => {
        if (!slideTimer) return;
        clearTimeout(slideTimer);
        slideTimer = null;
        slideLeft = Math.max(0, slideLeft - (performance.now() - slideStarted));
    };
    const setPlaying = (on) => {
        playing = on;
        dialog.classList.toggle('is-playing', on);
        playBtn.setAttribute('aria-pressed', String(on));
        const label = on ? 'Pause slideshow' : 'Play slideshow';
        playBtn.setAttribute('aria-label', label);
        playBtn.dataset.tip = `${label} (Space)`;
        playBtn.querySelector('i').className = `fa-solid ${on ? 'fa-pause' : 'fa-play'}`;
        if (on) {
            dialog.classList.add('has-slideshow');
            if (!progress.classList.contains('is-counting')) progress.classList.add('is-counting');
            startSlideClock();
        } else {
            stopSlideClock();
        }
    };

    // the photo list: shown by default on tablets and desktops, hidden on phones, until the visitor chooses
    let sidebarShown = window.innerWidth >= 768;
    try {
        const saved = localStorage.getItem('photoViewerSidebar');
        if (saved === 'shown' || saved === 'hidden') sidebarShown = saved === 'shown';
    } catch (e) { }
    const applySidebar = () => {
        dialog.classList.toggle('is-sidebar-hidden', !sidebarShown);
        sidebar.inert = !sidebarShown || immersive;   // a hidden list is out of the tab order
        sidebarBtn.setAttribute('aria-pressed', String(sidebarShown));
        const label = sidebarShown ? 'Hide photo list' : 'Show photo list';
        sidebarBtn.setAttribute('aria-label', label);
        sidebarBtn.dataset.tip = label;
    };
    applySidebar();

    const buildThumbs = () => {
        thumbsList.textContent = '';
        thumbs = list.map((frame, n) => {
            const figure = frame.closest('.photo-item');
            const small = frame.querySelector('img');
            const li = document.createElement('li');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'photo-lb-thumb';
            btn.setAttribute('aria-label', `Photo ${n + 1}: ${figure.querySelector('.photo-title').textContent}`);
            const pic = document.createElement('img');
            pic.src = small.currentSrc || small.src;
            pic.alt = '';
            pic.loading = 'lazy';
            pic.decoding = 'async';
            btn.appendChild(pic);
            btn.addEventListener('click', () => show(n));
            li.appendChild(btn);
            thumbsList.appendChild(li);
            return btn;
        });
        sidebarCount.textContent = String(list.length);
    };

    // --- Moving from photo to photo ---
    // The photo on screen leaves as a short-lived copy (.photo-lb-ghost) while the new one comes in, so
    // the two are always moving together. By hand (arrows, keys, swipe, the photo list) they glide past
    // each other, in the direction of travel, and the caption changes with them; the full-screen slideshow
    // dissolves one into the other instead. With reduced motion it is a short cross-fade.
    // The moves use the translate / scale properties, which add to the slow motion's own transform.
    const GLIDE = 'cubic-bezier(0.22, 1, 0.36, 1)';
    let moves = [];   // the running animations of the photo and caption coming in
    // the part that moves: the photo in its frame, or in full screen the photo alone
    const mover = () => (immersive ? img : lbFrame);
    const slowMotionOf = (el) => el.getAnimations().find((a) => a.animationName === 'photo-kenburns');
    const moveStyle = (auto) => {
        if (reduceMotion.matches) return { reach: 0, depth: 1, ms: 300 };
        if (immersive && auto) return { reach: 0, depth: 1, ms: 1200 };
        return { reach: Math.min(stage.clientWidth, 460), depth: 0.94, ms: auto ? 900 : 650 };
    };
    const stopMoves = () => {
        moves.forEach((move) => move.cancel());
        moves = [];
    };
    const clearMoves = () => {
        stopMoves();
        stage.querySelectorAll('.photo-lb-ghost').forEach((ghost) => ghost.remove());
        lbFrame.style.translate = img.style.translate = '';
    };
    // dir: 1 forwards, -1 backwards. Called while the old photo is still in place.
    const leave = (dir, auto) => {
        const { reach, depth, ms } = moveStyle(auto);
        // it leaves from wherever it is: under a finger, or halfway in when changing photos quickly
        const { translate, scale, opacity } = getComputedStyle(mover());
        const end = `${(parseFloat(translate) || 0) - dir * reach}px 0`;
        const slowMotion = slowMotionOf(img);
        const slowMotionTime = slowMotion && slowMotion.currentTime;

        const earlier = stage.querySelectorAll('.photo-lb-ghost');
        if (earlier.length > 1) earlier[0].remove();   // quick clicks don't pile them up
        const ghost = lbFigure.cloneNode(true);
        ghost.classList.add('photo-lb-ghost');
        ghost.inert = true;
        if (!immersive) {
            ghost.style.left = `${lbFigure.offsetLeft}px`;
            ghost.style.top = `${lbFigure.offsetTop}px`;
            ghost.style.width = `${lbFigure.offsetWidth}px`;
        }
        const ghostImg = ghost.querySelector('.photo-lb-img');
        ghostImg.decoding = 'sync';   // no empty frame before the copy paints
        lbFigure.before(ghost);
        if (slowMotion) {
            const carriedOn = slowMotionOf(ghostImg);
            if (carriedOn) carriedOn.currentTime = slowMotionTime;
        }
        stopMoves();
        mover().style.translate = '';

        const leaving = immersive ? ghostImg : ghost.querySelector('.photo-lb-frame');
        ghost.querySelector('.photo-lb-caption').animate({ opacity: 0 }, { duration: 180, fill: 'forwards' });
        leaving.animate({ translate: [translate, end], scale: [scale, String(depth)] }, { duration: ms, easing: GLIDE, fill: 'forwards' });
        leaving.animate({ opacity: [opacity, 0] }, reach
            ? { duration: ms * 0.6, easing: 'ease-out', fill: 'forwards' }
            : { duration: ms * 0.7, delay: ms * 0.3, easing: 'ease-in-out', fill: 'both' });
        setTimeout(() => ghost.remove(), ms);
    };
    const enter = (dir, auto) => {
        const { reach, depth, ms } = moveStyle(auto);
        const fade = { duration: reach ? ms * 0.6 : ms, easing: reach ? 'ease-out' : 'ease-in-out' };
        moves.push(mover().animate({ opacity: [0, 1] }, fade));
        if (reach) moves.push(mover().animate({ translate: [`${dir * reach}px 0`, '0 0'], scale: [depth, 1] }, { duration: ms, easing: GLIDE }));
        // the caption's lines fade in as one, once the old ones are gone; the source link does too, except
        // where it is the pill at the top of the stage, which stays put
        const link = meta.querySelector('a');
        const pill = getComputedStyle(link).position === 'absolute';
        [title, meta.querySelector('span'), pill ? null : link, text].filter(Boolean).forEach((line) => {
            moves.push(line.animate({ opacity: [0, 1] }, { ...fade, delay: 150, fill: 'backwards' }));
        });
    };

    // auto: the slideshow's own change of photo
    const show = (i, auto = false) => {
        const dir = dialog.open ? Math.sign(i - index) : 0;   // 0: opening, or the same photo again
        if (dir) leave(dir, auto);
        index = (i + list.length) % list.length;
        const frame = list[index];
        const figure = frame.closest('.photo-item');
        const thumb = frame.querySelector('img');

        // show the large version straight away if it is already loaded (the neighbours are fetched
        // ahead, so during a slideshow it usually is); otherwise show the already-loaded thumbnail
        // at once and swap in the large version when it arrives. The photo's shape and the large
        // version's width set its size from the start, so the swap only sharpens it
        img.style.setProperty('--photo-ratio', ratioOf(figure));
        img.style.setProperty('--photo-w', `${(/[?&]w=(\d+)/.exec(frame.dataset.full) || [])[1] || thumb.getAttribute('width')}px`);
        img.alt = thumb.alt;
        const full = new Image();
        full.src = fullUrl(frame);
        if (full.complete && full.naturalWidth) {
            img.src = full.src;
        } else {
            img.src = thumb.currentSrc || thumb.src;
            full.onload = () => {
                if (list[index] === frame) img.src = full.src;
            };
        }

        count.textContent = `${index + 1} / ${list.length}`;
        title.textContent = figure.querySelector('.photo-title').textContent;
        text.textContent = figure.querySelector('.photo-text').textContent;
        // place (some photos have none) and a link back to the photo's page on Unsplash or 500px
        const place = figure.querySelector('.photo-place');
        const source = frame.dataset.source || 'Unsplash';
        const icon = source === '500px' ? 'fa-500px' : 'fa-unsplash';
        meta.innerHTML =
            (place ? `<span><i class="fa-solid fa-location-dot" aria-hidden="true"></i>${escapeHtml(place.textContent.trim())}</span>` : '') +
            `<a href="${escapeHtml(frame.dataset.page)}" target="_blank" rel="noopener"><i class="fa-brands ${icon}" aria-hidden="true"></i>View on ${escapeHtml(source)}<i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></a>`;

        // highlight it in the list and keep it in view there
        thumbs.forEach((btn, n) => {
            btn.classList.toggle('is-current', n === index);
            if (n === index) btn.setAttribute('aria-current', 'true');
            else btn.removeAttribute('aria-current');
        });
        if (sidebarShown && thumbs[index] && dialog.open) {
            thumbs[index].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
        }

        // a new photo gets the full slideshow time, and its countdown bar starts from empty
        clearTimeout(slideTimer);
        slideTimer = null;
        slideLeft = SLIDE_MS;
        progress.classList.remove('is-counting');
        void progress.offsetWidth;
        progress.classList.add('is-counting');
        if (playing) startSlideClock();

        // warm the neighbours (loaded and decoded) so next / previous feel instant
        [index + 1, index - 1].forEach((n) => {
            const neighbour = list[(n + list.length) % list.length];
            if (!neighbour) return;
            const ahead = new Image();
            ahead.src = fullUrl(neighbour);
            ahead.decode().catch(() => { });   // only a head start: show() loads it again if this fails
        });

        if (immersive) startMotion();
        if (dir) enter(dir, auto);
    };

    // --- Slow motion on each photo in full screen ---
    // Every photo gets a random, slow move for the length of its slide: a zoom in or out, a pan to
    // the left or right, a drift up or down, or a zoom towards a corner, never the same kind twice
    // in a row. The keyframes are in style.css (photo-kenburns); they pause with the slideshow.
    // The zoom is always enough to cover the pan, so a photo that fills the screen never shows an edge.
    let lastMotion = -1;
    // Moves only go along a direction the photo fills: a wide photo on a tall phone screen has black
    // bands above and below it, and drifting it up or down would leave it sitting off-centre, so it
    // only pans sideways or zooms (from its centre); a tall photo on a wide screen only moves up and down.
    const pickMotion = (canX, canY) => {
        const kinds = [0, 1];                     // zoom in, zoom out: always fine
        if (canX) kinds.push(2);                  // pan left / right
        if (canY) kinds.push(3);                  // drift up / down
        if (canX || canY) kinds.push(4);          // zoom towards a corner (or an edge)
        let kind;
        do { kind = kinds[Math.floor(Math.random() * kinds.length)]; } while (kind === lastMotion && kinds.length > 1);
        lastMotion = kind;
        const dx = canX ? (Math.random() < 0.5 ? -1 : 1) : 0;
        const dy = canY ? (Math.random() < 0.5 ? -1 : 1) : 0;
        switch (kind) {
            case 0: return ['scale(1)', 'scale(1.15)'];
            case 1: return ['scale(1.15)', 'scale(1)'];
            case 2: return [`scale(1.12) translateX(${4 * dx}%)`, `scale(1.12) translateX(${-4 * dx}%)`];
            case 3: return [`scale(1.12) translateY(${3 * dy}%)`, `scale(1.12) translateY(${-3 * dy}%)`];
            default: return ['scale(1) translate(0%, 0%)', `scale(1.18) translate(${3 * dx}%, ${2 * dy}%)`];
        }
    };
    function startMotion() {
        // the photo's shape (from its gallery thumbnail, known before the large file loads) against
        // the shape of the box it is shown in
        const small = list[index] && list[index].querySelector('img');
        const w = small ? small.naturalWidth || parseFloat(small.getAttribute('width')) : 0;
        const h = small ? small.naturalHeight || parseFloat(small.getAttribute('height')) : 0;
        const photoRatio = w && h ? w / h : 1.5;
        const boxRatio = img.clientWidth && img.clientHeight ? img.clientWidth / img.clientHeight : window.innerWidth / window.innerHeight;
        const canX = photoRatio >= boxRatio * 0.98;   // fills the width
        const canY = photoRatio <= boxRatio * 1.02;   // fills the height
        const [from, to] = pickMotion(canX, canY);
        img.style.setProperty('--kb-from', from);
        img.style.setProperty('--kb-to', to);
        img.classList.remove('is-kenburns');
        void img.offsetWidth;   // restart the animation for the new photo
        img.classList.add('is-kenburns');
    }
    const stopMotion = () => {
        img.classList.remove('is-kenburns');
        img.style.removeProperty('--kb-from');
        img.style.removeProperty('--kb-to');
    };

    // --- Full screen ---
    // The photo fills the whole screen (the browser's own full screen where it is supported; on
    // iPhones, which only allow that for videos, the viewer simply drops everything around the
    // photo) and the slideshow starts. The photo's title, description and place stay on screen; the
    // toolbar, arrows, counter and music label fade away after a moment and come back when the mouse
    // moves, the screen is tapped or a key is pressed. F or the button toggles it; Esc leaves it.
    let wakeTimer = null;
    let trackTimer = null;
    const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    const quietly = (result) => { if (result && result.catch) result.catch(() => { }); };
    const wakeUi = () => {
        dialog.classList.add('is-ui-awake');
        clearTimeout(wakeTimer);
        wakeTimer = setTimeout(() => dialog.classList.remove('is-ui-awake'), 2500);
    };
    // the music label also shows by itself for a few seconds when a new piece starts
    const flashTrack = () => {
        dialog.classList.add('is-track-shown');
        clearTimeout(trackTimer);
        trackTimer = setTimeout(() => dialog.classList.remove('is-track-shown'), 4000);
    };
    const setImmersive = (on) => {
        if (on === immersive) return;
        clearMoves();
        immersive = on;
        dialog.classList.toggle('is-immersive', on);
        applySidebar();
        fullBtn.setAttribute('aria-pressed', String(on));
        const label = on ? 'Exit full screen' : 'Full screen slideshow';
        fullBtn.setAttribute('aria-label', label);
        fullBtn.dataset.tip = `${label} (F)`;
        fullBtn.querySelector('i').className = `fa-solid ${on ? 'fa-compress' : 'fa-expand'}`;
        if (on) {
            const request = inner.requestFullscreen || inner.webkitRequestFullscreen;
            if (request && !fsElement()) {
                try { quietly(request.call(inner)); } catch (e) { }
            }
            show(index);   // reload the photo at full-screen size
            moves.push(img.animate({ opacity: [0, 1] }, { duration: 800, easing: 'ease' }));
            if (!playing) setPlaying(true);
            applyMusic();
            wakeUi();
            // focus off the (fading) button, so Space plays / pauses instead of pressing it again
            dialog.focus({ preventScroll: true });
        } else {
            const exit = document.exitFullscreen || document.webkitExitFullscreen;
            if (exit && fsElement()) {
                try { quietly(exit.call(document)); } catch (e) { }
            }
            stopMotion();
            applyMusic();
            clearTimeout(wakeTimer);
            clearTimeout(trackTimer);
            dialog.classList.remove('is-ui-awake', 'is-track-shown');
            // the photo list is back in view: bring the current photo into view in it again
            requestAnimationFrame(() => {
                if (sidebarShown && thumbs[index]) thumbs[index].scrollIntoView({ block: 'center', inline: 'center' });
            });
        }
    };
    // --- Music (full screen only) ---
    // Piano music (a playlist of recordings, js/slideshow-music.js) can play during the full-screen
    // slideshow: the music button (or M) turns it on and off, and the choice is remembered, so it
    // starts again the next time full screen is entered. It fades out when full screen ends or the
    // viewer closes. The piece playing and its credit are named at the top centre of the screen,
    // between buttons for the previous and next piece (also Shift+← / Shift+→), shown with the
    // controls and for a few seconds whenever a new piece starts.
    const nowPlaying = dialog.querySelector('.photo-lb-music-now');
    let musicWanted = false;
    try { musicWanted = localStorage.getItem('photoViewerMusic') === 'on'; } catch (e) { }
    if (!window.SlideshowMusic) musicBtn.hidden = true;
    const showTrack = () => {
        const track = window.SlideshowMusic && window.SlideshowMusic.current;
        nowPlaying.innerHTML = track
            ? `<i class="fa-solid fa-music" aria-hidden="true"></i><span class="photo-lb-music-text"><strong>${escapeHtml(track.title)}</strong><span class="photo-lb-music-sep"> &middot; </span>${escapeHtml(track.credit || track.artist)}</span>`
            : '';
    };
    window.addEventListener('slideshow-music-track', () => {
        showTrack();
        if (immersive) flashTrack();
    });
    const skipTrack = (direction) => {
        if (window.SlideshowMusic && dialog.classList.contains('has-music')) window.SlideshowMusic.skip(direction);
    };
    function applyMusic() {
        const music = window.SlideshowMusic;
        const on = Boolean(music) && musicWanted && immersive;
        if (music) {
            if (on) music.start();
            else music.stop();
        }
        if (on) {
            showTrack();
            flashTrack();
        }
        dialog.classList.toggle('has-music', on);
        musicBtn.setAttribute('aria-pressed', String(on));
        const label = on ? 'Turn music off' : 'Play piano music';
        musicBtn.setAttribute('aria-label', label);
        musicBtn.dataset.tip = `${label} (M)`;
    }
    const setMusic = (on) => {
        musicWanted = on;
        try { localStorage.setItem('photoViewerMusic', on ? 'on' : 'off'); } catch (e) { }
        applyMusic();
    };

    // the browser's own way out of full screen (Esc, or its exit control) leaves full-screen mode too
    ['fullscreenchange', 'webkitfullscreenchange'].forEach((type) => document.addEventListener(type, () => {
        if (!fsElement() && immersive) setImmersive(false);
    }));
    // without the browser's full screen (iPhone), Esc leaves full-screen mode instead of closing the viewer
    dialog.addEventListener('cancel', (event) => {
        if (immersive) {
            event.preventDefault();
            setImmersive(false);
        }
    });
    dialog.addEventListener('pointermove', (event) => { if (immersive && event.pointerType === 'mouse') wakeUi(); });

    // Closing fades the viewer out (.is-closing in style.css) before the dialog really closes. From
    // full screen it closes straight away, as it does with reduced motion; a timer stands in if the
    // fade's animationend never arrives (a hidden tab, say).
    let closing = false;
    const closeViewer = () => {
        if (!dialog.open || closing) return;
        if (immersive || reduceMotion.matches) {
            dialog.close();
            return;
        }
        closing = true;
        dialog.classList.add('is-closing');
        let fallback = null;
        const finish = (event) => {
            if (event && event.target !== dialog) return;   // the photo's own fade ends too
            dialog.removeEventListener('animationend', finish);
            clearTimeout(fallback);
            closing = false;
            dialog.classList.remove('is-closing');
            if (dialog.open) dialog.close();
        };
        dialog.addEventListener('animationend', finish);
        fallback = setTimeout(finish, 400);
    };
    // Esc fades out the same way (in full screen it leaves full-screen mode instead: see above)
    // (the key itself is caught in the keydown handler below; this covers other close requests,
    // such as the Android back gesture)
    dialog.addEventListener('cancel', (event) => {
        if (event.defaultPrevented) return;   // the listener above has just left full-screen mode
        event.preventDefault();
        closeViewer();
    });

    window.addEventListener('flyout-back', closeViewer);   // the browser's Back ("Back closes what is open" in js/main.js)

    // returnTo: the element that gets focus back when the viewer closes
    const open = (frame, returnTo = frame) => {
        list = items.filter((item) => !item.hidden).map((item) => item.querySelector('.photo-frame'));
        opener = returnTo;
        buildThumbs();
        show(list.indexOf(frame));
        dialog.showModal();
        // focus the viewer itself, not its first button: no stray focus ring or label on "play",
        // and Space plays / pauses straight away
        dialog.focus();
        dialog.dispatchEvent(new Event('photo-viewer-open'));   // the carousel holds its countdown
        document.documentElement.classList.add('photo-lightbox-open');
        // bring the current photo into view in the list once the viewer has its size
        requestAnimationFrame(() => {
            if (sidebarShown && thumbs[index]) thumbs[index].scrollIntoView({ block: 'center', inline: 'center' });
        });
    };

    grid.querySelectorAll('.photo-frame').forEach((frame) => {
        frame.addEventListener('click', () => open(frame));
    });

    dialog.addEventListener('close', () => {
        clearMoves();
        setImmersive(false);
        setPlaying(false);
        dialog.classList.remove('has-slideshow');
        progress.classList.remove('is-counting');
        document.documentElement.classList.remove('photo-lightbox-open');
        if (opener) opener.focus({ preventScroll: true });
    });

    dialog.addEventListener('click', (event) => {
        const action = event.target.closest('[data-lb]')?.dataset.lb;
        // a button clicked with the mouse hands focus back to the viewer, so the keys below keep
        // working (otherwise Space would press that button again: the next arrow, say)
        if (action && action !== 'close' && event.detail > 0) dialog.focus({ preventScroll: true });
        if (action === 'close') closeViewer();
        else if (action === 'prev') show(index - 1);
        else if (action === 'next') show(index + 1);
        else if (action === 'play') setPlaying(!playing);
        else if (action === 'fullscreen') setImmersive(!immersive);
        else if (action === 'music') setMusic(!musicWanted);
        else if (action === 'track-prev' || action === 'track-next') {
            skipTrack(action === 'track-next' ? 1 : -1);
            wakeUi();
        }
        // in full screen, a tap or click anywhere off the controls brings the controls back
        else if (immersive) { if (!event.target.closest('a')) wakeUi(); }
        // the toolbar's list button shows / hides the photo list; the × in the list's corner hides it
        else if (action === 'sidebar' || action === 'sidebar-close') {
            sidebarShown = action === 'sidebar' ? !sidebarShown : false;
            try { localStorage.setItem('photoViewerSidebar', sidebarShown ? 'shown' : 'hidden'); } catch (e) { }
            applySidebar();
            if (sidebarShown && thumbs[index]) {
                setTimeout(() => thumbs[index].scrollIntoView({ block: 'center', inline: 'center' }), 360);
            }
            // the × is gone with the list: keyboard focus moves to the toolbar button that brings it back
            if (action === 'sidebar-close' && event.detail === 0) sidebarBtn.focus();
        }
        // a click on the dark background around the photo (not on it or its caption) closes the viewer
        else if (event.target === dialog || event.target.matches('.photo-lightbox-inner, .photo-lb-stage')) closeViewer();
    });

    // Keys while the viewer is open: ← / → previous / next photo, Space play / pause, F full screen,
    // and in full screen M music on / off and Shift+← / Shift+→ previous / next piece of music.
    // Listened for on the whole document, so they work wherever focus has ended up, including
    // inside the browser's full screen.
    document.addEventListener('keydown', (event) => {
        if (!dialog.open || event.ctrlKey || event.metaKey || event.altKey) return;
        if (immersive) wakeUi();
        const key = event.key;
        const onControl = event.target instanceof Element && event.target.closest('button, a');
        if (key === 'Escape' && !immersive) {
            event.preventDefault();   // fade out instead of the dialog's instant close
            closeViewer();
        } else if ((key === 'ArrowRight' || key === 'ArrowLeft') && event.shiftKey && dialog.classList.contains('has-music')) {
            event.preventDefault();
            if (!event.repeat) skipTrack(key === 'ArrowRight' ? 1 : -1);
        } else if (key === 'ArrowRight' || key === 'ArrowLeft') {
            event.preventDefault();
            // a held-down key moves on once each photo has arrived, rather than flickering through them
            if (!event.repeat || !stage.querySelector('.photo-lb-ghost')) show(index + (key === 'ArrowRight' ? 1 : -1));
        } else if (key === ' ' && (immersive || !onControl)) {
            // on a focused button Space presses that button, except in full screen, where the
            // buttons are mostly hidden and Space always plays / pauses
            event.preventDefault();
            if (!event.repeat) setPlaying(!playing);
        } else if ((key === 'f' || key === 'F') && !event.repeat) {
            event.preventDefault();
            setImmersive(!immersive);
        } else if ((key === 'm' || key === 'M') && immersive && !event.repeat && window.SlideshowMusic) {
            event.preventDefault();
            setMusic(!musicWanted);
        }
    });

    // Swipe left / right (touch screens): the photo follows the finger, and letting go either sends it
    // on its way (dragged far enough, or flicked) or lets it settle back. The slideshow waits
    // meanwhile. Swipes on the photo list just scroll the list, and a pinch or a pinch-zoomed page
    // is left to the browser.
    let drag = null;   // { x, y, time, dx, active }
    const endDrag = (go) => {
        const { active, dx } = drag || {};
        drag = null;
        if (!active) return;
        dialog.classList.remove('is-dragging');
        if (go) {
            show(index + (dx < 0 ? 1 : -1));
            return;
        }
        mover().style.translate = '';
        moves.push(mover().animate({ translate: [`${dx}px 0`, '0 0'] }, { duration: reduceMotion.matches ? 0 : 400, easing: GLIDE }));
        if (playing) startSlideClock();
    };
    dialog.addEventListener('touchstart', (event) => {
        endDrag(false);   // a second finger ends the swipe
        const zoomed = window.visualViewport && window.visualViewport.scale > 1.01;
        if (event.touches.length > 1 || zoomed || event.target.closest('.photo-lb-sidebar')) return;
        const { clientX: x, clientY: y } = event.touches[0];
        drag = { x, y, time: event.timeStamp, dx: 0, active: false };
    }, { passive: true });
    dialog.addEventListener('touchmove', (event) => {
        if (!drag) return;
        const dx = event.touches[0].clientX - drag.x;
        const dy = event.touches[0].clientY - drag.y;
        if (!drag.active) {
            if (Math.hypot(dx, dy) < 6) return;
            if (Math.abs(dx) <= Math.abs(dy)) {
                drag = null;
                return;
            }
            drag.active = true;
            stopMoves();
            stopSlideClock();
            dialog.classList.add('is-dragging');
        }
        if (event.cancelable) event.preventDefault();   // the browser's own back / forward swipe
        drag.dx = dx;
        mover().style.translate = `${dx}px 0`;
    }, { passive: false });
    dialog.addEventListener('touchend', (event) => {
        if (!drag) return;
        const far = Math.abs(drag.dx);
        endDrag(far > 50 || (far > 20 && far / (event.timeStamp - drag.time) > 0.3));
    }, { passive: true });
    dialog.addEventListener('touchcancel', () => endDrag(false), { passive: true });

    // --- Photo story ("Frame by Frame") ---
    // The section is tall and its .story-sticky part stays pinned under the header while that height
    // scrolls past; the scroll position inside it drives the story. pos runs from 0 (first photo) to
    // count - 1 (last photo). Each photo's --r (0 to 1) wipes it in over the one before, which gets
    // --out (dims and shrinks behind it); the caption, counter and glow switch once a photo is mostly
    // in; the progress bar fills one segment per photo. Styles: "Photo story" in style.css.
    const story = document.getElementById('photo-story');
    if (story) {
        const sticky = story.querySelector('.story-sticky');
        const storySlides = Array.from(story.querySelectorAll('.story-slide'));
        const captions = Array.from(story.querySelectorAll('.story-caption'));
        const fills = Array.from(story.querySelectorAll('.story-seg > span'));
        const counter = story.querySelector('.story-now');
        const glow = story.querySelector('.story-glow');
        const frames = story.querySelector('.story-frames');
        const header = document.querySelector('header');
        const count = storySlides.length;
        const clamp01 = (v) => Math.min(1, Math.max(0, v));
        const ease = (t) => t * t * (3 - 2 * t);
        let shown = -1;
        let storyFrame = 0;
        let glide = null;   // the running move: { photo or passing, progress, frame }

        // the caption, counter and glow for photo n
        const showCaption = (n) => {
            captions.forEach((caption, i) => {
                caption.classList.toggle('is-active', i === n);
                caption.classList.toggle('is-before', i < n);
                caption.setAttribute('aria-hidden', String(i !== n));
            });
            counter.textContent = String(n + 1).padStart(2, '0');
            counter.classList.remove('is-flipping');
            void counter.offsetWidth;
            counter.classList.add('is-flipping');
            const pic = storySlides[n].querySelector('img');
            glow.style.backgroundImage = `url("${pic.currentSrc || pic.src}")`;
            story.classList.toggle('is-end', n === count - 1);
            shown = n;
        };

        // pin just under the header (its height changes when it turns compact)
        const pinTop = () => Math.round(header ? header.getBoundingClientRect().bottom : 0);

        const updateStory = () => {
            storyFrame = 0;
            const top = pinTop();
            // while the phone menu slides the page, the header sits lower than where it pins
            const pin = top - (header && parseFloat(getComputedStyle(header).translate.split(' ')[1]) || 0);
            if (Math.abs(parseFloat(story.style.getPropertyValue('--story-top') || '0') - pin) > 1) {
                story.style.setProperty('--story-top', `${Math.max(0, pin)}px`);
            }
            if (glide && glide.passing) return;   // passed as one screen: the photo stays as it is
            const travel = story.offsetHeight - sticky.offsetHeight;
            const progress = travel > 0 ? clamp01((top - story.getBoundingClientRect().top) / travel) : 0;
            const pos = progress * (count - 1);

            // how far each photo is in (the ends are cut a little, so a resting photo is fully in)
            const r = storySlides.map((_, i) => {
                if (i === 0) return 1;
                if (reduceMotion.matches) return pos >= i - 0.5 ? 1 : 0;
                return clamp01((pos - (i - 1) - 0.02) / 0.96);
            });
            storySlides.forEach((slide, i) => {
                slide.style.setProperty('--r', r[i].toFixed(4));
                slide.style.setProperty('--out', (r[i + 1] || 0).toFixed(4));
            });
            fills.forEach((fill, i) => fill.style.setProperty('--fill', r[i].toFixed(4)));

            const current = r.reduce((n, value, i) => (value >= 0.5 ? i : n), 0);
            if (current !== shown) showCaption(current);
        };
        const queueStory = () => { if (!storyFrame) storyFrame = requestAnimationFrame(updateStory); };
        window.addEventListener('scroll', queueStory, { passive: true });
        window.addEventListener('resize', queueStory);
        updateStory();

        // --- One gesture, one photo ---
        // While the story is pinned, a scroll gesture moves it by exactly one photo and the rest of that
        // gesture does nothing; the next gesture moves it again. A finger wipes the photo in directly
        // and letting go finishes (or undoes) it; the wheel, trackpad and keys glide to it. Scrolling in
        // from outside stops at the first (or last) photo, and past either end the page scrolls on.
        // The scroll position still drives everything, so the scrollbar works too. Longer trips (links,
        // Home / End, back to top) slide past the story as if it were one screen tall.
        const GLIDE_MS = 800;
        const NEXT_FROM = 0.6;        // how far a glide must be before a new gesture counts
        const GESTURE_GAP_MS = 200;   // wheel events closer together than this are one gesture
        const last = count - 1;
        const settleEase = (t) => 1 - (1 - t) ** 3;            // carries on at the speed of the finger
        const stepEase = (t) => ease(1 - (1 - t) ** 2);        // starts softly but soon, lands gently
        const jumpTo = (y) => window.scrollTo({ top: y, behavior: 'instant' });
        const pageHeld = () => document.documentElement.matches('.modal-open, .search-open, .photo-lightbox-open, .menu-open');
        const elsewhere = (target) => target instanceof Element && target.closest('dialog, header, [data-lenis-prevent]');

        const stopGlide = () => {
            if (glide) cancelAnimationFrame(glide.frame);
            glide = null;
            queueStory();
            // the smooth page scrolling lets go too
            if (window.siteLenis) window.siteLenis.scrollTo(window.scrollY, { immediate: true });
        };

        // where the story is: the scroll positions of its first and last photo, and the photo in front
        const place = () => {
            const y = window.scrollY;
            const start = y + story.getBoundingClientRect().top - pinTop();
            const step = (story.offsetHeight - sticky.offsetHeight) / last;
            const end = start + step * last;
            return {
                y, start, step, end,
                pinned: step > 0 && y >= start - 2 && y <= end + 2,
                between: step > 0 && y > start + 2 && y < end - 2,
                photo: glide && !glide.passing ? glide.photo : Math.min(last, Math.max(0, Math.round((y - start) / step))),
            };
        };

        // move the page for a while: path(t) is the scroll position at t (0 to 1)
        const run = (duration, path, move) => {
            const begun = performance.now();
            const tick = (now) => {
                // a link or button has started a page scroll of its own: let that one through
                if (window.siteLenis && window.siteLenis.isScrolling === 'smooth') { stopRun(); return; }
                move.progress = clamp01((now - begun) / duration);
                jumpTo(path(move.progress));
                if (move.progress < 1) move.frame = requestAnimationFrame(tick);
                else stopRun();
            };
            const stopRun = () => { glide = null; queueStory(); };
            glide = Object.assign(move, { progress: 0, frame: requestAnimationFrame(tick) });
        };

        const glideTo = (photo, duration, curve) => {
            stopGlide();
            const { y, start, step } = place();
            const distance = start + photo * step - y;
            if (reduceMotion.matches || Math.abs(distance) < 1) {
                jumpTo(y + distance);
                return;
            }
            run(duration, (t) => y + distance * curve(t), { photo });
        };

        // A trip to a place on the other side of the story (called by siteScrollTo, smooth-scroll.js).
        // The pinned stretch looks the same from its start to its end while the photo is held still, so
        // it is left out of the way there: the story slides past once, like any other section.
        window.sitePassStory = (to) => {
            const { y: from, start, end, step } = place();
            const crosses = step > 0 && Math.min(from, to) < end - 2 && Math.max(from, to) > start + 2;
            if (!crosses || (to > start + 2 && to < end - 2)) return false;
            stopGlide();
            const down = to > from;
            // measured afresh each time: the header turns compact on the way
            const path = (t) => {
                if (t === 1) return to;
                const at = place();
                const stretch = at.end - at.start;
                const without = (y) => (y <= at.start ? y : Math.max(at.start, y - stretch));
                const y = without(from) + (without(to) - without(from)) * stepEase(t);
                return (down ? y >= at.start : y > at.start) ? y + stretch : y;
            };
            const distance = Math.abs(to - from) - (end - start);
            run(Math.min(1800, Math.max(1000, 900 + distance * 0.15)), path, { passing: true });
            return true;
        };

        // Wheel and trackpad. A gesture ends with a pause, a change of direction, or (a trackpad still
        // coasting from the last swipe) a clear new push. It is 'new' until used, then 'spent' (does
        // nothing more) or 'free' (scrolls the page).
        const wheel = { state: 'new', time: -Infinity, dir: 0, peak: 0, low: 0, sum: 0 };
        window.addEventListener('wheel', (event) => {
            if (event.ctrlKey || event.shiftKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)
                || pageHeld() || elsewhere(event.target)) return;
            const size = Math.abs(event.deltaY) * [1, 100 / 6, window.innerHeight][event.deltaMode];
            const dir = Math.sign(event.deltaY);
            const pushed = wheel.low < Math.min(30, wheel.peak * 0.4) && size > wheel.low * 3 + 12;
            if (event.timeStamp - wheel.time > GESTURE_GAP_MS || (dir !== wheel.dir && size >= 4) || pushed) {
                Object.assign(wheel, { state: 'new', dir, peak: size, low: size, sum: 0 });
            } else if (size > wheel.peak) {
                wheel.peak = wheel.low = size;
            } else {
                wheel.low = Math.min(wheel.low, size);
            }
            wheel.time = event.timeStamp;
            if (glide && glide.passing && wheel.state === 'new') stopGlide();   // the visitor takes over

            // keep the event from the page and from the smooth page scrolling
            const take = () => { event.preventDefault(); event.stopPropagation(); };
            if (glide && (wheel.state !== 'new' || glide.progress < NEXT_FROM)) wheel.state = 'spent';
            if (wheel.state === 'spent') { take(); return; }

            const at = place();
            const next = at.photo + wheel.dir;
            if (at.pinned && wheel.state === 'new') {
                if (next < 0 || next > last) {   // past either end: the page scrolls on
                    if (glide) {
                        jumpTo(at.start + at.photo * at.step);
                        stopGlide();
                    }
                    wheel.state = 'free';
                    return;
                }
                take();
                wheel.sum += size;
                if (wheel.sum < 6) return;   // a finger resting on a trackpad
                wheel.state = 'spent';
                glideTo(next, GLIDE_MS, stepEase);
                return;
            }
            // coming in from outside: stop at the first or last photo
            wheel.state = 'free';
            const from = window.siteLenis ? window.siteLenis.targetScroll : at.y;
            const entering = at.step > 0 && (wheel.dir > 0
                ? from < at.start && from + size >= at.start
                : from > at.end && from - size <= at.end);
            if (!entering && !at.between) return;
            take();
            wheel.state = 'spent';
            glideTo(at.between ? at.photo : wheel.dir > 0 ? 0 : last, 450, settleEase);
        }, { capture: true, passive: false });

        // Keys: one press, one photo
        document.addEventListener('keydown', (event) => {
            if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || pageHeld()) return;
            const target = event.target instanceof Element ? event.target : document.body;
            if (target.closest('input, textarea, select, dialog, [contenteditable="true"]')) return;
            const space = event.key === ' ';
            if (space && target.closest('button, a, [role="button"]')) return;
            if ((event.key === 'End' || event.key === 'Home') && !event.shiftKey && window.siteScrollTo) {
                event.preventDefault();
                const bottom = document.documentElement.scrollHeight - window.innerHeight;
                if (!event.repeat) window.siteScrollTo(event.key === 'End' ? bottom : 0);
                return;
            }
            const forward = event.key === 'ArrowDown' || event.key === 'PageDown' || (space && !event.shiftKey);
            if (!forward && !space && event.key !== 'ArrowUp' && event.key !== 'PageUp') return;
            if (glide && glide.passing) stopGlide();
            const at = place();
            const next = at.photo + (forward ? 1 : -1);
            if (!at.pinned || next < 0 || next > last) return;
            event.preventDefault();
            if (event.repeat || (glide && glide.progress < NEXT_FROM)) return;
            glideTo(next, GLIDE_MS, stepEase);
        });

        // Touch
        let fingers = 0;
        let swipe = null;         // the finger on the page: { x, y, mode: undecided / drag / native, ... }
        let coasting = false;     // the browser itself is scrolling the page from a swipe
        let lastY = window.scrollY;
        let restTimer = 0;

        // the page came to rest between two photos (the scrollbar, a link, a turned phone): finish the move
        const rest = () => {
            if (fingers) return;
            coasting = false;
            if (glide || pageHeld() || (window.siteLenis && window.siteLenis.isScrolling === 'smooth')) return;
            const at = place();
            if (at.between && Math.abs(at.start + at.photo * at.step - at.y) > 1) glideTo(at.photo, 450, settleEase);
        };
        const restSoon = () => {
            clearTimeout(restTimer);
            restTimer = setTimeout(rest, 180);
        };

        // A swipe can only be stopped by making the page unscrollable: until the finger is up, and for a
        // moment so that its momentum is gone
        let letGoTimer = 0;
        const letGo = () => {
            clearTimeout(letGoTimer);
            letGoTimer = setTimeout(() => { if (!fingers) document.documentElement.style.overflow = ''; }, 150);
        };
        window.addEventListener('scroll', () => {
            const at = place();
            const edge = lastY <= at.start + 2 ? 0 : lastY >= at.end - 2 ? last : null;
            if (coasting && !glide && at.between && edge !== null) {
                coasting = false;
                document.documentElement.style.overflow = 'hidden';
                jumpTo(at.start + edge * at.step);
                letGo();
            }
            lastY = window.scrollY;
            restSoon();
        }, { passive: true });
        window.addEventListener('resize', restSoon);

        window.addEventListener('touchstart', (event) => {
            fingers = event.touches.length;
            coasting = false;
            if (glide && glide.passing) stopGlide();   // a finger down stops the page, as it stops any scroll
            const { clientX: x, clientY: y } = event.touches[0];
            swipe = fingers > 1 || pageHeld() || elsewhere(event.target) ? null : { x, y, mode: 'undecided' };
        }, { capture: true, passive: true });

        window.addEventListener('touchmove', (event) => {
            if (!swipe) return;
            const { clientX, clientY } = event.touches[0];
            if (swipe.mode === 'undecided') {
                const dx = clientX - swipe.x;
                const dy = clientY - swipe.y;
                if (!dx && !dy) return;
                const at = place();
                const next = at.photo + (dy < 0 ? 1 : -1);
                const ours = at.pinned && event.cancelable && event.touches.length === 1
                    && Math.abs(dy) >= Math.abs(dx) && next >= 0 && next <= last;
                swipe.mode = ours ? 'drag' : 'native';
                if (ours) {
                    stopGlide();
                    Object.assign(swipe, at, { from: (at.y - at.start) / at.step, fromY: swipe.y, time: event.timeStamp, speed: 0 });
                    swipe.y = clientY;
                }
            }
            if (swipe.mode === 'native') { coasting = true; return; }
            event.preventDefault();
            event.stopPropagation();
            // the edge of the new photo stays under the finger, and stops once the photo is in
            const moved = swipe.from + (swipe.fromY - clientY) / frames.clientHeight;
            swipe.at = Math.min(last, swipe.photo + 1, Math.max(0, swipe.photo - 1, moved));
            if (event.timeStamp > swipe.time) swipe.speed = (swipe.y - clientY) / (event.timeStamp - swipe.time);   // px per ms
            swipe.y = clientY;
            swipe.time = event.timeStamp;
            jumpTo(swipe.start + swipe.at * swipe.step);
        }, { capture: true, passive: false });

        const endSwipe = (event) => {
            fingers = event.touches.length;
            const done = swipe;
            swipe = null;
            if (!fingers && document.documentElement.style.overflow) letGo();
            if (!done || done.mode !== 'drag') { restSoon(); return; }
            event.stopPropagation();
            const moved = done.at - done.from;   // by this swipe alone: the last photo may still be gliding in
            const speed = event.timeStamp - done.time < 80 ? done.speed : 0;   // held still before letting go
            // a flick decides by its direction, a slow drag by how far it got
            const onward = Math.abs(speed) > 0.3 ? speed * moved > 0 : Math.abs(moved) >= 0.15;
            const photo = done.photo + (onward ? Math.sign(moved) : 0);
            glideTo(photo, 260 + 340 * Math.min(1, Math.abs(photo - done.at)), settleEase);
        };
        window.addEventListener('touchend', endSwipe, { capture: true });
        window.addEventListener('touchcancel', endSwipe, { capture: true });

        // the stage opens the current photo in the viewer (click, or Enter / Space when focused)
        const openCurrent = () => {
            const figure = document.getElementById(storySlides[shown].dataset.open);
            if (!figure) return;
            if (figure.hidden) applyFilter('all');
            open(figure.querySelector('.photo-frame'), frames);
        };
        frames.addEventListener('click', openCurrent);
        frames.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openCurrent();
            }
        });
    }

    // the banner's photo title opens that photo in the viewer
    document.querySelector('.photo-hero-credit')?.addEventListener('click', (event) => {
        const figure = document.getElementById(event.currentTarget.dataset.open);
        if (!figure) return;
        if (figure.hidden) applyFilter('all');
        open(figure.querySelector('.photo-frame'), event.currentTarget);
    });

    // --- Carousel ---
    // A scroll-snapping strip: arrows and dots scroll it, swiping / trackpad scrolling work natively,
    // and it advances on its own every few seconds (paused on hover, on focus, when the tab is hidden,
    // and never with reduced motion). A slide opens the same photo from the gallery in the viewer.
    const carousel = document.querySelector('.photo-carousel');
    const track = document.getElementById('photo-track');
    if (!carousel || !track) return;

    const slides = Array.from(track.querySelectorAll('.photo-slide'));
    const dotsBox = carousel.querySelector('.photo-dots');
    let current = 0;

    const dots = slides.map((slide, i) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'photo-dot';
        dot.setAttribute('aria-label', `Go to slide ${i + 1}: ${slide.querySelector('.photo-slide-title').textContent}`);
        dot.addEventListener('click', () => goTo(i));
        dotsBox.appendChild(dot);
        return dot;
    });

    const markCurrent = (i) => {
        const changed = i !== current;
        current = i;
        slides.forEach((slide, n) => slide.classList.toggle('is-current', n === i));
        dots.forEach((dot, n) => {
            dot.classList.toggle('is-active', n === i);
            dot.setAttribute('aria-current', n === i ? 'true' : 'false');
        });
        // a newly shown slide always gets a full countdown (its bar starts from empty in style.css)
        if (changed) restartCountdown();
    };

    // scroll so the slide sits in the middle of the strip
    const goTo = (i) => {
        const n = (i + slides.length) % slides.length;
        const slide = slides[n];
        const left = slide.offsetLeft - (track.clientWidth - slide.offsetWidth) / 2;
        programmatic = Math.abs(track.scrollLeft - left) > 1;
        track.scrollTo({ left, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
        markCurrent(n);
    };

    // while the strip moves (arrows, swipe, trackpad), the slide nearest the middle is highlighted
    // live, once per frame, so the highlight and dots follow the finger during a swipe
    let scrollFrame = 0;
    let programmatic = false;   // an arrow / dot / auto move is under way: it already set the target
    let programmaticTimer = null;
    const nearestSlide = () => {
        const middle = track.scrollLeft + track.clientWidth / 2;
        let best = 0;
        let bestDistance = Infinity;
        slides.forEach((slide, n) => {
            const distance = Math.abs(slide.offsetLeft + slide.offsetWidth / 2 - middle);
            if (distance < bestDistance) { bestDistance = distance; best = n; }
        });
        return best;
    };
    track.addEventListener('scroll', () => {
        if (scrollFrame) return;
        scrollFrame = requestAnimationFrame(() => {
            scrollFrame = 0;
            const best = nearestSlide();
            // during a smooth scroll started by a button, don't flicker through the slides passed on the way
            if (!programmatic && best !== current) markCurrent(best);
        });
        // a scroll that has gone quiet ends any button-driven move
        clearTimeout(programmaticTimer);
        programmaticTimer = setTimeout(() => {
            programmatic = false;
            const best = nearestSlide();
            if (best !== current) markCurrent(best);
        }, 150);
    }, { passive: true });

    carousel.querySelector('[data-carousel="prev"]').addEventListener('click', () => goTo(current - 1));
    carousel.querySelector('[data-carousel="next"]').addEventListener('click', () => goTo(current + 1));

    track.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowRight') { event.preventDefault(); goTo(current + 1); }
        if (event.key === 'ArrowLeft') { event.preventDefault(); goTo(current - 1); }
    });

    slides.forEach((slide, n) => {
        slide.querySelector('.photo-slide-btn').addEventListener('click', (event) => {
            // a slide that isn't centred yet just moves to the middle first
            if (n !== current) { goTo(n); return; }
            const figure = document.getElementById(event.currentTarget.dataset.open);
            if (!figure) return;
            if (figure.hidden) applyFilter('all');
            open(figure.querySelector('.photo-frame'), event.currentTarget);
        });
    });

    // Auto-advance: each slide gets AUTO_MS, then the next one comes in. A bar along the bottom edge
    // of the current slide fills up to show the countdown (.photo-slide-progress in style.css).
    // The countdown pauses where it is, and later carries on from there (it does not restart), while
    // any "hold" applies: the mouse is over the slides, keyboard focus is in it, a finger is on the
    // strip, the photo viewer is open, the tab is hidden, or the carousel is off screen. Never runs
    // with reduced motion.
    const AUTO_MS = 4000;
    let remaining = AUTO_MS;   // time left on the current slide
    let startedAt = 0;         // when the clock last (re)started
    let advanceTimer = null;   // set while the clock runs
    const holds = new Set(['offscreen']);
    carousel.style.setProperty('--auto-ms', `${AUTO_MS}ms`);
    slides.forEach((slide) => {
        const bar = document.createElement('span');
        bar.className = 'photo-slide-progress';
        bar.setAttribute('aria-hidden', 'true');
        slide.querySelector('.photo-slide-btn').appendChild(bar);
    });

    const startClock = () => {
        startedAt = performance.now();
        // the timer stays set while goTo runs, so the new slide's countdown starts straight away
        advanceTimer = setTimeout(() => goTo(current + 1), remaining);
    };
    const stopClock = () => {
        clearTimeout(advanceTimer);
        advanceTimer = null;
        remaining = Math.max(0, remaining - (performance.now() - startedAt));
    };
    // run or hold, whichever applies now; .is-held freezes the bar where it is
    const sync = () => {
        const run = !reduceMotion.matches && holds.size === 0;
        if (run && !advanceTimer) {
            carousel.classList.add('is-playing');
            carousel.classList.remove('is-held');
            startClock();
        } else if (!run && advanceTimer) {
            stopClock();
            carousel.classList.add('is-held');
        }
    };
    const hold = (reason) => { holds.add(reason); sync(); };
    const release = (reason) => { holds.delete(reason); sync(); };
    // a new slide: full time again (keeps running if it was running, stays held if held)
    function restartCountdown() {
        const running = advanceTimer !== null;
        clearTimeout(advanceTimer);
        advanceTimer = null;
        remaining = AUTO_MS;
        if (running) startClock();
    }

    // only a real mouse pauses on hover (a tap on a phone also fires mouse events, with no "leave"),
    // and only over the slides themselves: hovering the arrows / dots below keeps it running
    track.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') hold('hover'); });
    track.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') release('hover'); });
    // keyboard focus holds it; the focus a click or tap leaves on a button does not (no focus ring)
    carousel.addEventListener('focusin', (event) => {
        if (event.target.matches(':focus-visible')) hold('focus');
        else release('focus');
    });
    carousel.addEventListener('focusout', (event) => { if (!carousel.contains(event.relatedTarget)) release('focus'); });
    // a finger on the strip takes over from any button-driven move and holds the countdown;
    // it carries on shortly after the finger lifts
    let touchReleaseTimer = null;
    track.addEventListener('touchstart', () => {
        programmatic = false;
        clearTimeout(touchReleaseTimer);
        hold('touch');
    }, { passive: true });
    track.addEventListener('touchend', () => {
        clearTimeout(touchReleaseTimer);
        touchReleaseTimer = setTimeout(() => release('touch'), 1500);
    }, { passive: true });
    document.addEventListener('visibilitychange', () => (document.hidden ? hold('hidden') : release('hidden')));
    dialog.addEventListener('photo-viewer-open', () => hold('viewer'));
    dialog.addEventListener('close', () => release('viewer'));

    // only run while the carousel is on screen
    new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting) release('offscreen');
        else hold('offscreen');
    }, { threshold: 0.4 }).observe(carousel);

    // pad both ends so the first and last slides can also sit in the middle (sizes change with the
    // screen, so this is redone on resize)
    const padEnds = () => {
        const first = slides[0];
        const last = slides[slides.length - 1];
        track.style.paddingLeft = `${Math.max(16, (track.clientWidth - first.offsetWidth) / 2)}px`;
        track.style.paddingRight = `${Math.max(16, (track.clientWidth - last.offsetWidth) / 2)}px`;
    };
    let resizeTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { padEnds(); goTo(current); }, 150);
    });

    // start centred on the first slide once the strip has its size
    requestAnimationFrame(() => {
        padEnds();
        const first = slides[0];
        track.scrollLeft = first.offsetLeft - (track.clientWidth - first.offsetWidth) / 2;
        markCurrent(0);
    });
});
