/*
 * Messenger media downloader
 * --------------------------
 * Saves the full-size photos and videos from one Messenger chat's media panel,
 * for a date range you choose, into a folder on your computer. Each file is named
 * by the day it was sent and who sent it, for example:
 *     2026-11-30_barrington_venables.jpg
 *     2026-11-30_barrington_venables_2.jpg   (second one that person sent that day)
 *
 * Quick start (Chrome on messenger.com):
 *   1. Open the chat. Click the (i) chat info button, then "Media, files and links",
 *      and stay on the "Media" tab. No photo should be open in the viewer.
 *   2. Change SETTINGS below: the dates, the folder name and your own name.
 *   3. Run the script: paste it into the DevTools Console (F12) and press Enter,
 *      or run it as a saved DevTools Snippet (Ctrl+Enter).
 *   4. Keep the Messenger tab visible while it works (a few minutes for a year of a busy chat).
 *      It scrolls the media panel, steps through the photo viewer, then closes it and scrolls
 *      the chat back to find who sent each item. In a narrow window it presses Back on its own
 *      to get from the media panel to the chat.
 *   5. When the blue button says "Save N items", click it, pick a folder
 *      (for example Downloads), and click "Edit files" when Chrome asks.
 *
 * Logging: every step is logged to the Console with the time and seconds since the start,
 * grouped by step. Set verbose: false to see only results, warnings and errors.
 * To copy the whole log (for example to share it), run this in the Console:
 *     copy(__messengerMedia.logLines.join('\n'))
 *
 * Results and helpers are kept in the console variable  __messengerMedia
 * (for example __messengerMedia.phase, .toSave, .missing, .result, .logLines).
 *
 * Written for Messenger's English interface as of December 2026. If Messenger changes
 * its page or labels, parts of this may stop working.
 */
(async () => {
  'use strict';

  // ======================= SETTINGS =======================
  const SETTINGS = {
    from: '2026-01-01',       // first day to include, YYYY-MM-DD
    to: '2026-12-31',         // last day to include, YYYY-MM-DD
    folderName: 'FB-messenger-downloads',   // made inside the folder you pick (unless the picked folder already has this name)
    myName: 'Barrington Venables', // used for items you sent (Messenger calls you "You"); leave '' to use your first name
    photos: true,             // include photos
    videos: true,             // include videos
    dryRun: false,            // true = find and check everything, but don't save anything
    verbose: false,            // true = log every step to the Console; false = only results, warnings and errors
    parallelDownloads: 3,     // files saved at the same time
  };
  // ========================================================

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pad = (n) => String(n).padStart(2, '0');
  const fileName = (url) => { try { return new URL(url).pathname.split('/').pop(); } catch { return null; } };
  const param = (url, key) => { try { return new URL(url).searchParams.get(key); } catch { return null; } };
  const slug = (s) => (s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || 'unknown';
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

  const state = (window.__messengerMedia = { settings: SETTINGS, phase: 'starting', logLines: [] });

  // ---------- logging ----------
  // Every line starts with [media <clock time> +<seconds since start>] and is also kept in
  // __messengerMedia.logLines. log() is detail (only when verbose); info/warn/errors always show.
  const t0 = performance.now();
  const stamp = () => `[media ${new Date().toLocaleTimeString()} +${((performance.now() - t0) / 1000).toFixed(1)}s]`;
  const asText = (a) => { if (typeof a === 'string') return a; try { return JSON.stringify(a); } catch { return String(a); } };
  let openGroups = 0;
  const out = (method, always, args) => {
    const s = stamp();
    state.logLines.push(`${s} ${args.map(asText).join(' ')}`);
    if (always || SETTINGS.verbose) console[method](s, ...args);
  };
  const log = (...a) => out('log', false, a);
  const info = (...a) => out('log', true, a);
  const warn = (...a) => out('warn', true, a);
  const stepStart = (title) => {
    const s = stamp();
    state.logLines.push(`${s} ▶ ${title}`);
    if (SETTINGS.verbose) { console.group(`${s} ▶ ${title}`); openGroups++; } else console.log(`${s} ▶ ${title}`);
  };
  const closeGroups = () => { while (openGroups > 0) { console.groupEnd(); openGroups--; } };
  const stepEnd = (summary) => { closeGroups(); info('✔ ' + summary); };
  const fmt = (d) => (d ? d.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'unknown date');
  const short = (label) => (label || '').replace(/^View (photo|video) sent (?:on |at )?/i, '$1 sent ');
  const tail = (s, n = 24) => (s && s.length > n ? '…' + s.slice(-n) : s || '(none)');
  const secs = (ms) => (ms / 1000).toFixed(1) + ' s';

  // ---------- on-page status box (becomes the Save button at the end) ----------
  document.getElementById('mm-status')?.remove();
  const box = document.createElement('button');
  box.id = 'mm-status';
  box.disabled = true;
  Object.assign(box.style, {
    position: 'fixed', top: '16px', left: '50%', transform: 'translateX(-50%)', zIndex: 2147483647,
    padding: '12px 20px', fontSize: '15px', fontWeight: '600', fontFamily: 'system-ui, sans-serif',
    background: '#333', color: '#fff', border: 'none', borderRadius: '10px',
    boxShadow: '0 6px 24px rgba(0,0,0,.45)', maxWidth: '90vw', cursor: 'default',
  });
  document.body.appendChild(box);
  const status = (text) => { box.textContent = text; state.phase = text; };
  const fail = (text, err) => {
    closeGroups();
    status('Stopped: ' + text);
    box.style.background = '#c62828';
    out('error', true, ['✖ Stopped: ' + text].concat(err ? [err.stack || String(err)] : []));
  };
  const done = (text) => { closeGroups(); status(text); box.style.background = '#1e8e3e'; info('✔ ' + text); };

  // ---------- reading Messenger's dates ----------
  // Turns Messenger's "when" text into a date. Handles:
  //   "December 1, 2026, 7:17 PM"   "Wednesday 10:44pm"   "Yesterday at 3:05 PM"   "Today 9:00am"   "9:00am"
  const parseWhen = (s) => {
    s = (s || '').trim();
    const lower = s.toLowerCase();
    let h = 0, mi = 0;
    const t = s.match(/(\d{1,2}):(\d{2})\s*([ap])?\.?m?\.?/i);
    if (t) {
      h = +t[1]; mi = +t[2];
      if (t[3]) h = (h % 12) + (/p/i.test(t[3]) ? 12 : 0);
    }
    const now = new Date();
    const md = s.match(new RegExp('\\b(' + MONTHS.join('|') + ')\\s+(\\d{1,2})(?:,?\\s+(\\d{4}))?', 'i'));
    let y, mo, d;
    if (md) {
      mo = MONTHS.indexOf(md[1].toLowerCase()); d = +md[2];
      y = md[3] ? +md[3] : now.getFullYear();
      if (!md[3] && new Date(y, mo, d) > now) y -= 1;
    } else {
      const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const wd = DAYS.findIndex((x) => lower.startsWith(x) || lower.startsWith(x.slice(0, 3) + ' '));
      if (lower.startsWith('yesterday')) base.setDate(base.getDate() - 1);
      else if (wd >= 0) { let diff = (base.getDay() - wd + 7) % 7; if (diff === 0) diff = 7; base.setDate(base.getDate() - diff); }
      else if (!lower.startsWith('today') && !t) return null;
      y = base.getFullYear(); mo = base.getMonth(); d = base.getDate();
    }
    return new Date(y, mo, d, h, mi);
  };
  // Thumbnail label, e.g. "View photo sent on December 1, 2026, 7:17 PM"
  const parseLabel = (label) => {
    const m = (label || '').match(/^View (photo|video) sent (?:on |at )?(.*)$/i);
    if (!m) return null;
    const sent = parseWhen(m[2]);
    return sent ? { kind: m[1].toLowerCase(), sent } : null;
  };
  // Chat message label, e.g. "At Wednesday 10:44pm, Alexandria: One image attached"
  const parseRow = (label) => {
    const m = (label || '').match(/^At (.+?\d\s?[ap]\.?m\.?),\s+(.+?):(?:\s|$)/i);
    return m ? { when: parseWhen(m[1]), name: m[2].trim() } : null;
  };
  // Nearest scrollable box around an element. minHeight skips boxes that are hidden (zero height).
  const scrollParent = (el, minHeight = 0) => {
    while (el && el !== document.body) {
      const s = getComputedStyle(el);
      if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 5 && el.clientHeight >= minHeight) return el;
      el = el.parentElement;
    }
    return null;
  };

  const main = async () => {
    info('Messenger media downloader starting with these settings:', { ...SETTINGS });
    log(`Page: ${location.pathname} | window: ${innerWidth}×${innerHeight}px | tab visible: ${!document.hidden}`);
    let why = '';

    const day = (s, endOfDay) => {
      const [y, m, d] = s.split('-').map(Number);
      return endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d);
    };
    const from = day(SETTINGS.from, false);
    const to = day(SETTINGS.to, true);
    if (isNaN(from) || isNaN(to) || from > to) return fail('Check the from/to dates in SETTINGS (YYYY-MM-DD).');
    log(`Date range: ${from.toLocaleString()} to ${to.toLocaleString()}.`);

    // ---------- 1. read the media panel ----------
    stepStart('Step 1 of 6: read the media panel');
    if (location.pathname.startsWith('/messenger_media')) {
      return fail('A photo is open in the viewer. Close it (X at the top left) and run the script again.');
    }
    const panelLinks = () => [...document.querySelectorAll('a[aria-label^="View photo sent"], a[aria-label^="View video sent"]')];
    log(`${panelLinks().length} thumbnails on the page so far.`);
    if (!panelLinks().length) return fail('Open the chat\'s "Media, files and links" panel (Media tab) first.');
    const scroller = scrollParent(panelLinks()[0], 100);
    if (!scroller) return fail('Could not find the media panel\'s scroll area.');
    log(`Media panel scroll box: ${scroller.clientWidth}×${scroller.clientHeight}px, content ${scroller.scrollHeight}px tall.`);

    const all = new Map();
    let oldestPanel = null;
    const keyOf = (a) => { const img = a.querySelector('img'); return img ? img.alt || img.src : null; };
    const collect = () => {
      let added = 0;
      for (const a of panelLinks()) {
        const img = a.querySelector('img');
        const key = keyOf(a);
        if (!img || !key || all.has(key)) continue;
        const label = a.getAttribute('aria-label');
        const p = parseLabel(label);
        all.set(key, {
          key, label, index: all.size, thumbFile: fileName(img.src), messageId: param(a.href, 'message_id'),
          kind: p ? p.kind : (/video/i.test(label) ? 'video' : 'photo'), sent: p ? p.sent : null,
        });
        added++;
        if (p && (!oldestPanel || p.sent < oldestPanel)) oldestPanel = p.sent;
      }
      return added;
    };

    status('Scanning the media panel…');
    scroller.scrollTop = 0;
    log('Scrolled the panel to the top.');
    await sleep(1200);
    log(`Read ${collect()} thumbnails at the top. Oldest so far: ${fmt(oldestPanel)}.`);
    let lastTop = -1, stalls = 0, pastRange = 0, round = 0;
    for (;;) {
      if (oldestPanel && oldestPanel < from && ++pastRange > 2) { why = 'reached items older than the start date'; break; }
      if (scroller.scrollTop === lastTop) {
        if (++stalls > 5) { why = 'reached the end of the panel'; break; }
        log(`The panel didn't move (${stalls}/5); waiting for more thumbnails to load.`);
      } else stalls = 0;
      lastTop = scroller.scrollTop;
      scroller.scrollTop += 400;
      await sleep(900);
      const added = collect();
      round++;
      log(`Scroll ${round}: at ${Math.round(scroller.scrollTop)} of ${scroller.scrollHeight}px | +${added} new, ${all.size} total | oldest so far: ${fmt(oldestPanel)}`);
      status(`Scanning the media panel… ${all.size} items loaded`);
    }
    log(`Stopped scrolling the panel: ${why}.`);

    const items = [...all.values()].sort((a, b) => a.index - b.index); // newest first, like the panel
    const unparsed = items.filter((it) => !it.sent);
    const targets = items.filter((it) => it.sent && it.sent >= from && it.sent <= to && (it.kind === 'photo' ? SETTINGS.photos : SETTINGS.videos));
    Object.assign(state, { items, targets, unparsed });
    if (unparsed.length) warn(`${unparsed.length} thumbnails had a date this script could not read; they were skipped:`, unparsed.map((u) => u.label));
    if (!targets.length) return fail(`No photos or videos found between ${SETTINGS.from} and ${SETTINGS.to}.`);
    const byThumb = new Map(items.map((it) => [it.thumbFile, it]));
    const countKinds = (list) => `${list.filter((t) => t.kind === 'photo').length} photos, ${list.filter((t) => t.kind === 'video').length} videos`;
    stepEnd(`Step 1 done: read ${items.length} thumbnails; ${targets.length} are in range (${countKinds(targets)}), from ${fmt(targets[targets.length - 1].sent)} to ${fmt(targets[0].sent)}.`);

    // ---------- 2. open the viewer a few items above the newest one in range ----------
    stepStart('Step 2 of 6: open the photo viewer');
    const firstIdx = items.indexOf(targets[0]);
    const startIdx = Math.max(0, firstIdx - 5);
    const startItem = items[startIdx];
    log(`The newest item in range is #${firstIdx + 1} in the panel (${short(targets[0].label)}).`);
    log(`Starting at #${startIdx + 1} (${short(startItem.label)}), a few items above it, because the viewer can order same-minute items differently.`);
    scroller.scrollTop = 0;
    await sleep(800);
    let link = null;
    for (let i = 0; i < 1000 && !link; i++) {
      link = panelLinks().find((a) => keyOf(a) === startItem.key);
      if (!link) {
        scroller.scrollTop += 400;
        log(`Starting thumbnail isn't on the page yet; scrolled the panel to ${Math.round(scroller.scrollTop)}px (try ${i + 1}).`);
        await sleep(400);
      }
    }
    if (!link) return fail('Could not find the starting thumbnail again in the panel.');
    link.scrollIntoView({ block: 'center' });
    await sleep(300);
    log('Clicking the starting thumbnail.');
    link.click();
    const downloadHref = () => document.querySelector('a[aria-label="Download media attachment"]')?.href || null;
    const tOpen = performance.now();
    for (let i = 0; i < 100 && !downloadHref(); i++) await sleep(100);
    if (!downloadHref()) return fail('The photo viewer did not open, or it has no Download button.');
    log('Viewer is open; giving it a moment to finish loading before stepping through it.');
    await sleep(800); // without this pause the first "Previous" click is sometimes ignored
    stepEnd(`Step 2 done: the viewer opened in ${secs(performance.now() - tOpen)}.`);

    // ---------- 3. step through the viewer, matching each item to its thumbnail ----------
    stepStart(`Step 3 of 6: step through the viewer to collect ${targets.length} download links`);
    const step = async (direction) => {
      const before = downloadHref();
      const btn = [...document.querySelectorAll('[aria-label]')]
        .find((e) => new RegExp('^' + direction + ' (photo|video|media|item)', 'i').test(e.getAttribute('aria-label')));
      if (!btn) return 'no-button';
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      for (let i = 0; i < 80; i++) {
        await sleep(100);
        const h = downloadHref();
        if (h && h !== before) { await sleep(250); return 'ok'; }
      }
      return 'timeout';
    };
    // Photos: the full-size file has the same file name as its thumbnail.
    // Videos: the viewer shows a preview image with the same file name as the thumbnail.
    const snapshot = () => {
      const href = downloadHref();
      const file = fileName(href);
      const isVideo = /\.mp4$/i.test(file || '');
      let item = null;
      if (!isVideo) {
        const it = byThumb.get(file);
        if (it && it.kind === 'photo') item = it;
      } else {
        for (const img of document.querySelectorAll('img')) {
          if (img.getBoundingClientRect().height <= 200) continue;
          const it = byThumb.get(fileName(img.src));
          if (it && it.kind === 'video') { item = it; break; }
        }
      }
      return { href, file, isVideo, item };
    };

    const wanted = new Set(targets.map((t) => t.key));
    const found = new Map();
    let olderStreak = 0, misses = 0, steps = 0, extras = 0;
    const record = (s) => {
      if (!s.item) { extras++; return; }
      if (wanted.has(s.item.key) && !found.has(s.item.key)) found.set(s.item.key, { href: s.href, file: s.file });
      olderStreak = s.item.sent && s.item.sent < from ? olderStreak + 1 : 0;
    };
    const describe = (s) => {
      if (!s.item) return `not in the media panel (.${(s.file || '').split('.').pop()} file, usually a GIF), skipped`;
      const where = wanted.has(s.item.key) ? 'in range' : s.item.sent && s.item.sent < from ? 'older than the range' : 'newer than the range';
      return `${s.item.kind} sent ${fmt(s.item.sent)} (${where})`;
    };
    const first = snapshot();
    record(first);
    log(`Item 1: ${describe(first)} | file ${tail(first.file)} | links ${found.size}/${wanted.size}`);
    const maxSteps = targets.length * 2 + 300;
    for (;;) {
      if (found.size >= wanted.size) { why = 'found every item in range'; break; }
      if (olderStreak >= 12) { why = 'passed 12 items older than the range'; break; }
      if (steps >= maxSteps) { why = `hit the safety limit of ${maxSteps} steps`; break; }
      const r = await step('Previous');
      if (r === 'no-button') { why = 'there is no Previous button (reached the oldest item)'; break; }
      if (r === 'timeout') {
        log(`The viewer didn't change within 8 s (${misses + 1}/4).`);
        if (++misses > 3) { why = 'the viewer stopped moving (probably at the oldest item)'; break; }
        continue;
      }
      misses = 0; steps++;
      await sleep(150);
      let s = snapshot();
      if (s.isVideo && !s.item) {
        log('Video preview not on screen yet; checking again in 0.8 s.');
        await sleep(800);
        s = snapshot();
      }
      record(s);
      log(`Item ${steps + 1}: ${describe(s)} | file ${tail(s.file)} | links ${found.size}/${wanted.size}`);
      status(`Collecting download links… ${found.size}/${wanted.size}`);
    }
    log(`Stopped stepping through the viewer: ${why}.`);
    if (!found.size) return fail('No download links were found.');
    stepEnd(`Step 3 done: ${found.size}/${wanted.size} download links in ${steps} steps; skipped ${extras} viewer items that aren't in the panel.`);

    // ---------- 4. find who sent each item, by scrolling the chat back ----------
    // Each media item links to its message ID. Each chat message carries the same ID and a label
    // like "At Wednesday 10:44pm, Alexandria: …". Full names come from the avatar next to a
    // person's messages ("Alexandria Venables"). Your own messages are labelled "You".
    const senders = new Map();   // message ID -> name as shown in the chat
    const fullNames = new Map(); // name as shown -> Map(full name -> times seen)
    const needIds = new Set(targets.map((t) => t.messageId).filter(Boolean));
    stepStart(`Step 4 of 6: find who sent each item (${needIds.size} messages)`);

    // Close the photo viewer.
    status('Closing the photo viewer…');
    const closeBtn = document.querySelector('[aria-label="Close navigation"]');
    log(closeBtn ? 'Clicking the viewer\'s close (X) button.' : 'No close button found in the viewer.');
    closeBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    for (let i = 0; i < 30 && location.pathname.startsWith('/messenger_media'); i++) await sleep(100);
    if (location.pathname.startsWith('/messenger_media')) {
      log('The viewer is still open; pressing Escape.');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      await sleep(1000);
    }
    log(`Viewer ${location.pathname.startsWith('/messenger_media') ? 'is STILL open' : 'closed'} (page: ${location.pathname}).`);

    // In a narrow window Messenger shows one pane at a time, and the media panel hides the chat.
    // If so, press the panel's Back button (up to 4 times) until the chat is showing.
    const chatScroller = () => scrollParent(document.querySelector('[role="log"] [data-message-id]'), 150);
    log(`Chat visible: ${chatScroller() ? 'yes' : 'no'} (window ${innerWidth}px wide).`);
    for (let i = 0; i < 4 && !chatScroller(); i++) {
      const back = [...document.querySelectorAll('[aria-label="Back"]')].find((b) => b.getBoundingClientRect().width > 0);
      if (!back) { log('No Back button found.'); break; }
      status('Going back to the chat to find who sent each item…');
      log(`The chat is hidden (narrow window). Pressing Back (${i + 1}/4).`);
      back.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await sleep(1200);
      log(`Chat visible now: ${chatScroller() ? 'yes' : 'no'}.`);
    }
    const thread = chatScroller();
    if (!thread) {
      warn('Could not show the chat messages, so senders will be "unknown". Try a wider window.');
    } else {
      log(`Chat scroll box: ${thread.clientWidth}×${thread.clientHeight}px, content ${thread.scrollHeight}px tall.`);
      let oldestSeen = null, idle = 0, stuck = 0;
      const stopBefore = new Date(from); stopBefore.setDate(stopBefore.getDate() - 1);
      const grabRows = () => {
        let onPage = 0, added = 0;
        for (const r of document.querySelectorAll('[role="log"] [data-message-id]')) {
          onPage++;
          const p = parseRow(r.getAttribute('aria-label'));
          if (!p) continue;
          if (!senders.has(r.dataset.messageId)) { senders.set(r.dataset.messageId, p.name); added++; }
          if (p.when && (!oldestSeen || p.when < oldestSeen)) oldestSeen = p.when;
          if (/^you$/i.test(p.name)) continue;
          const group = r.closest('[role="article"]') || r.parentElement;
          for (const img of group.querySelectorAll('img[alt]')) {
            const alt = img.alt.trim();
            const w = img.getBoundingClientRect().width;
            if (w > 0 && w <= 48 && alt.toLowerCase().startsWith(p.name.toLowerCase() + ' ') && !/^seen by/i.test(alt)) {
              const m = fullNames.get(p.name) || new Map();
              if (!m.has(alt)) log(`Learned a full name: "${p.name}" is ${alt}.`);
              m.set(alt, (m.get(alt) || 0) + 1);
              fullNames.set(p.name, m);
            }
          }
        }
        return { onPage, added };
      };
      // The chat only keeps the messages near the screen on the page, so step up less than a
      // screen at a time to read every message, starting from the latest one.
      log('Scrolling the chat to the latest message.');
      for (let i = 0; i < 4; i++) { thread.scrollTop = thread.scrollHeight; await sleep(300); }
      for (;;) {
        const g = grabRows();
        const left = [...needIds].filter((id) => !senders.has(id)).length;
        log(`Chat at ${Math.round(thread.scrollTop)} of ${thread.scrollHeight}px | ${g.onPage} messages on the page, +${g.added} new (${senders.size} read) | senders found ${needIds.size - left}/${needIds.size} | read back to ${fmt(oldestSeen)}`);
        status(`Finding who sent each item… ${needIds.size - left}/${needIds.size}` + (oldestSeen ? ` (reading chat from ${oldestSeen.toDateString().slice(4)})` : ''));
        if (!left) { why = 'found the sender of every item'; break; }
        if (oldestSeen && oldestSeen < stopBefore) { why = `read back past ${fmt(stopBefore)}`; break; }
        if (thread.scrollTop <= 2) {
          // At the top of what's loaded: wait for Messenger to load older messages.
          const h = thread.scrollHeight;
          log(`At the top of the loaded chat; nudging it to load older messages (wait ${idle + 1}/12).`);
          thread.scrollTop = 40; await sleep(100); thread.scrollTop = 0;
          await sleep(700);
          if (thread.scrollHeight === h) {
            log('No older messages loaded yet.');
            if (++idle >= 12) { why = 'no older messages loaded (start of the chat, or Messenger stopped loading)'; break; }
          } else {
            log(`Older messages loaded (+${thread.scrollHeight - h}px).`);
            idle = 0;
          }
          continue;
        }
        idle = 0;
        const before = thread.scrollTop;
        thread.scrollTop = Math.max(0, before - Math.round(thread.clientHeight * 0.7));
        await sleep(200);
        // Safety check: if the chat refuses to scroll, stop instead of trying forever.
        if (Math.abs(thread.scrollTop - before) < 1) {
          log(`The chat didn't move (${stuck + 1}/10).`);
          if (++stuck >= 10) { why = 'the chat stopped scrolling'; warn('The chat stopped scrolling, so some senders may be "unknown".'); break; }
        } else stuck = 0;
      }
      log(`Stopped reading the chat: ${why}.`);
      log('Scrolling the chat back to the latest message.');
      for (let i = 0; i < 4; i++) { thread.scrollTop = thread.scrollHeight; await sleep(300); }
      log('Full names found from avatars:', Object.fromEntries([...fullNames].map(([k, v]) => [k, [...v.keys()].join(' / ')])));
    }
    const navLabel = document.querySelector('[aria-label$="Settings, help and more"]')?.getAttribute('aria-label') || '';
    const myName = SETTINGS.myName.trim() || (navLabel.match(/^(.+?) @/) || [])[1] || 'me';
    log(`Items you sent ("You") will use the name ${myName} (${SETTINGS.myName.trim() ? 'from SETTINGS' : 'from your Messenger profile'}).`);
    const senderOf = (item) => {
      const shown = senders.get(item.messageId);
      if (!shown) return 'unknown';
      if (/^you$/i.test(shown)) return myName;
      const m = fullNames.get(shown);
      return m && m.size === 1 ? [...m.keys()][0] : shown; // if two people share a first name, keep the first name
    };
    Object.assign(state, { senders, fullNames, myName });
    const sendersFound = [...needIds].filter((id) => senders.has(id)).length;
    stepEnd(`Step 4 done: found the sender for ${sendersFound}/${needIds.size} messages after reading ${senders.size} chat messages.`);

    // ---------- 5. build the save list (oldest first), named by day and sender ----------
    stepStart('Step 5 of 6: name the files');
    const missing = targets.filter((t) => !found.has(t.key));
    const toSave = targets.filter((t) => found.has(t.key)).reverse();
    const used = new Map();
    toSave.forEach((t) => {
      const f = found.get(t.key);
      const ext = ((f.file || '').split('.').pop() || 'bin').toLowerCase();
      const d = t.sent;
      t.href = f.href;
      t.sender = senderOf(t);
      const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${slug(t.sender)}`;
      const n = (used.get(base) || 0) + 1;
      used.set(base, n);
      t.saveAs = `${base}${n > 1 ? '_' + n : ''}.${ext}`;
      log(`${t.saveAs}  ←  ${t.kind} sent ${fmt(t.sent)} by ${t.sender}`);
    });
    Object.assign(state, { toSave, missing, viewerExtras: extras });
    console.table(toSave.map((t) => ({ saveAs: t.saveAs, sender: t.sender, type: t.kind, sent: t.label.replace(/^View (photo|video) sent on /i, '') })));
    if (extras) info(`Skipped ${extras} viewer items that are not in the media panel (usually GIFs).`);
    if (missing.length) warn(`${missing.length} items in range had no download link found:`, missing.map((m) => m.label));
    const unknown = toSave.filter((t) => t.sender === 'unknown');
    if (unknown.length) warn(`${unknown.length} items have no sender found; they are named "unknown":`, unknown.map((u) => u.saveAs));
    if (!toSave.length) return fail('No download links were found.');
    stepEnd(`Step 5 done: named ${toSave.length} files (${countKinds(toSave)}).`);

    // ---------- 6. save ----------
    state.saveTo = async (dir, list = toSave) => {
      let next = 0, saved = 0, bytes = 0;
      const failed = [];
      const tStart = performance.now();
      const worker = async () => {
        while (next < list.length) {
          const i = next++;
          const it = list[i];
          const tag = `[${i + 1}/${list.length}] ${it.saveAs}`;
          const t1 = performance.now();
          let ok = false, error = null, size = 0;
          for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
            try {
              log(`${tag}: downloading${attempt > 1 ? ` (attempt ${attempt}/3)` : ''}…`);
              const res = await fetch(it.href);
              if (!res.ok) throw new Error('HTTP ' + res.status);
              const fh = await dir.getFileHandle(it.saveAs, { create: true });
              await res.body.pipeTo(await fh.createWritable());
              size = (await fh.getFile()).size;
              bytes += size;
              ok = true;
            } catch (e) {
              error = String((e && e.message) || e);
              if (attempt < 3) {
                warn(`${tag}: attempt ${attempt}/3 failed (${error}); trying again in ${attempt} s.`);
                await sleep(1000 * attempt);
              }
            }
          }
          if (ok) {
            saved++;
            log(`${tag}: saved ${(size / 1e6).toFixed(2)} MB in ${secs(performance.now() - t1)}.`);
          } else {
            failed.push(Object.assign(it, { error }));
            warn(`${tag}: gave up after 3 attempts (${error}).`);
          }
          status(`Saving… ${saved}/${list.length}` + (failed.length ? ` (${failed.length} failed)` : ''));
        }
      };
      log(`Saving ${list.length} files, ${Math.max(1, SETTINGS.parallelDownloads)} at a time.`);
      await Promise.all(Array.from({ length: Math.max(1, SETTINGS.parallelDownloads) }, worker));
      info(`Saved ${saved}/${list.length} files (${(bytes / 1e6).toFixed(1)} MB) in ${secs(performance.now() - tStart)}${failed.length ? `; ${failed.length} failed` : ''}.`);
      return { saved, failed, bytes };
    };

    const summary = `${toSave.length} items (${countKinds(toSave)})`;
    if (SETTINGS.dryRun) return done(`Dry run finished: found ${summary}. Nothing was saved. See the Console for the file names.`);

    const ready = (text, color = '#0866ff') => {
      box.disabled = false;
      box.style.cursor = 'pointer';
      box.style.background = color;
      box.style.top = '50%';
      box.style.transform = 'translate(-50%,-50%)';
      box.style.fontSize = '18px';
      box.style.padding = '18px 26px';
      status(text);
    };
    ready(`Save ${summary} → choose a folder`);
    info('Ready to save. Click the blue button on the page to choose a folder.');

    box.onclick = async () => {
      try {
        if (state.saving) { log('Already saving; click ignored.'); return; }
        stepStart('Step 6 of 6: save the files');
        log('Save button clicked.');
        let list = toSave;
        if (!state.dir) {
          let root;
          log('Opening the folder picker.');
          try {
            root = await window.showDirectoryPicker({ id: 'messenger-media', mode: 'readwrite', startIn: 'downloads' });
          } catch (e) {
            closeGroups();
            info(`The folder picker closed without a folder (${e.name}). Click the button to try again.`);
            ready(`Folder not chosen. Click to try again (${summary})`);
            return;
          }
          const sameName = root.name.toLowerCase() === SETTINGS.folderName.toLowerCase();
          log(`You picked the folder "${root.name}".`);
          log(sameName
            ? `It's already called "${SETTINGS.folderName}", so files go straight into it.`
            : `Making (or reusing) a "${SETTINGS.folderName}" folder inside it.`);
          state.dir = sameName ? root : await root.getDirectoryHandle(SETTINGS.folderName, { create: true });
          state.where = sameName ? root.name : `${root.name}/${SETTINGS.folderName}`;
        } else if (state.result && state.result.failed.length) {
          list = state.result.failed; // retry only the ones that failed
          log(`Retrying the ${list.length} files that failed.`);
        }
        state.saving = true;
        box.disabled = true;
        box.style.cursor = 'default';
        const r = await state.saveTo(state.dir, list);
        state.saving = false;
        const prevSaved = state.result ? state.result.saved : 0;
        const prevBytes = state.result ? state.result.bytes : 0;
        state.result = { saved: prevSaved + r.saved, failed: r.failed, bytes: prevBytes + r.bytes };
        const mb = Math.round(state.result.bytes / 1e6);
        if (r.failed.length) {
          closeGroups();
          warn('Failed items:', r.failed.map((f) => `${f.saveAs}: ${f.error}`));
          ready(`Saved ${state.result.saved} to ${state.where} (${mb} MB). ${r.failed.length} failed. Click to retry them`, '#e37400');
        } else {
          done(`Done: ${state.result.saved} files saved to ${state.where} (${mb} MB)`);
        }
      } catch (e) {
        state.saving = false;
        fail('Unexpected error while saving: ' + ((e && e.message) || e), e);
      }
    };
  };

  try {
    await main();
  } catch (e) {
    fail('Unexpected error: ' + ((e && e.message) || e), e);
  }
})();
