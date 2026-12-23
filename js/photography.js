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

    // --- Gallery scroll reveal ---
    // Photos rise smoothly with a subtle curtain wipe as they enter the viewport.
    // Reduced-motion users (and browsers without IntersectionObserver) see every photo straight away.
    let photoRevealObserver = null;
    const initPhotoReveal = () => {
        if (reduceMotion.matches || !('IntersectionObserver' in window)) {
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
    // The accent pill behind the chosen chip flows to the next one (.photo-filter-pill in style.css)
    const filterBar = document.querySelector('.photo-filters');
    const pill = document.createElement('span');
    pill.className = 'photo-filter-pill';
    pill.setAttribute('aria-hidden', 'true');
    let pillFlowEnds = 0;
    const placePill = (animate) => {
        const chip = chips.find((c) => c.classList.contains('is-active'));
        if (!chip) return;
        const left = chip.offsetLeft;
        if (!animate) pill.style.transition = 'none';
        pill.classList.toggle('is-back', left < parseFloat(pill.style.left));
        pill.style.left = `${left}px`;
        pill.style.right = `${filterBar.clientWidth - left - chip.offsetWidth}px`;
        pill.style.top = `${chip.offsetTop}px`;
        pill.style.bottom = `${filterBar.clientHeight - chip.offsetTop - chip.offsetHeight}px`;
        if (!animate) {
            void pill.offsetWidth;   // apply the jump before transitions come back
            pill.style.transition = '';
        }
    };
    if (filterBar && chips.length) {
        filterBar.appendChild(pill);
        placePill(false);
        filterBar.classList.add('has-pill');
        // the chips change size (window width, fonts, the bar docking at the top): stay on the chip
        const chipSizes = new ResizeObserver(() => placePill(performance.now() < pillFlowEnds));
        [filterBar, ...chips].forEach((element) => chipSizes.observe(element));
    }

    const applyFilter = (filter) => {
        const shouldScrollToResults = Boolean(
            allHeader && allSentinel && allHeader.classList.contains('is-stuck')
        );
        chips.forEach((c) => {
            const on = c.dataset.filter === filter;
            c.classList.toggle('is-active', on);
            c.setAttribute('aria-pressed', String(on));
        });
        pillFlowEnds = performance.now() + 600;
        placePill(true);
        let shown = 0;
        items.forEach((item) => {
            const show = filter === 'all' || item.dataset.group === filter;
            item.hidden = !show;
            if (show) {
                item.style.setProperty('--i', String(shown++));
                if (photoRevealObserver) {
                    item.classList.add('is-revealed');
                    photoRevealObserver.unobserve(item);
                }
                // replay the fade-in for the photos that stay
                item.classList.remove('is-entering');
                void item.offsetWidth;
                item.classList.add('is-entering');
            }
        });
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

    // --- Hero prints on phones ---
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
        slideTimer = setTimeout(() => show(index + 1), slideLeft);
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

    const show = (i) => {
        index = (i + list.length) % list.length;
        const frame = list[index];
        const figure = frame.closest('.photo-item');
        const thumb = frame.querySelector('img');

        // show the large version straight away if it is already loaded (the neighbours are fetched
        // ahead, so during a slideshow it usually is); otherwise show the already-loaded thumbnail
        // at once and swap in the large version when it arrives
        img.classList.add('is-swapping');
        img.alt = thumb.alt;
        const full = new Image();
        full.src = fullUrl(frame);
        if (full.complete && full.naturalWidth) {
            img.src = full.src;
        } else {
            img.src = thumb.currentSrc || thumb.src;
            full.onload = () => {
                if (list[index] === frame) {
                    img.src = full.src;
                    img.classList.remove('is-swapping');
                }
            };
        }
        requestAnimationFrame(() => img.classList.remove('is-swapping'));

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

        // warm the neighbours so next / previous feel instant
        [index + 1, index - 1].forEach((n) => {
            const neighbour = list[(n + list.length) % list.length];
            if (neighbour) new Image().src = fullUrl(neighbour);
        });

        if (immersive) startMotion();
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
            show(index + (key === 'ArrowRight' ? 1 : -1));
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

    // swipe left / right on the photo (touch screens); swipes on the photo list just scroll the list
    let touchX = null;
    dialog.addEventListener('touchstart', (event) => {
        touchX = event.target.closest('.photo-lb-sidebar') ? null : event.touches[0].clientX;
    }, { passive: true });
    dialog.addEventListener('touchend', (event) => {
        if (touchX === null) return;
        const dx = event.changedTouches[0].clientX - touchX;
        touchX = null;
        if (Math.abs(dx) > 50) show(index + (dx < 0 ? 1 : -1));
    }, { passive: true });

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

        const updateStory = () => {
            storyFrame = 0;
            // pin just under the header (its height changes when it turns compact)
            const top = Math.round(header ? header.getBoundingClientRect().bottom : 0);
            if (Math.abs(parseFloat(story.style.getPropertyValue('--story-top') || '0') - top) > 1) {
                story.style.setProperty('--story-top', `${Math.max(0, top)}px`);
            }
            const travel = story.offsetHeight - sticky.offsetHeight;
            const progress = travel > 0 ? clamp01((top - story.getBoundingClientRect().top) / travel) : 0;
            const pos = progress * (count - 1);

            // how far each photo is in: its wipe runs over the middle of its step, with a short
            // hold on each photo before the next one starts
            const r = storySlides.map((_, i) => {
                if (i === 0) return 1;
                if (reduceMotion.matches) return pos >= i - 0.5 ? 1 : 0;
                return ease(clamp01((pos - (i - 1) - 0.15) / 0.7));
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
