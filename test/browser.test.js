// Browser-level verification for nobsdl-download-button.user.js (v2,
// in-page downloads). Every page and every NoBsDL API answer is fulfilled
// in-process; no public site or NoBsDL endpoint is contacted. GM_xmlhttpRequest
// is provided by a small test polyfill on top of the intercepted network.
//
// Run (Playwright for Node installed anywhere outside the repo, e.g. a scratch dir):
//   npm install && CHROME_BIN=/path/to/chrome npm run test:browser
'use strict';

const fs = require('fs');
const path = require('path');
const {chromium} = require('playwright');

const ROOT = path.join(__dirname, '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'nobsdl-download-button.user.js'), 'utf8');
const MB = 1024 * 1024;
let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) { console.log('[PASS] ' + name); passed += 1; }
  else { console.log('[FAIL] ' + name + (detail === undefined ? '' : '  (' + JSON.stringify(detail) + ')')); failed += 1; }
}

// Minimal GM_xmlhttpRequest on top of fetch (the userscript itself never calls fetch).
const GM_POLYFILL = `
  window.GM_xmlhttpRequest = function (opts) {
    fetch(opts.url, {method: opts.method || 'GET', headers: opts.headers || {}})
      .then(async (r) => opts.onload({status: r.status, responseText: await r.text()}))
      .catch(() => opts.onerror && opts.onerror({}));
  };
  window.__gmStore = {};
  window.GM_getValue = (k, d) => (k in window.__gmStore ? window.__gmStore[k] : d);
  window.GM_setValue = (k, v) => { window.__gmStore[k] = v; };
`;

const MOCK_PAGE = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main>Mock media page</main></body></html>';

function json(route, body, status) {
  return route.fulfill({status: status || 200, contentType: 'application/json', body: JSON.stringify(body)});
}

function shadow(page, selector) {
  return page.locator('#nobsdl-download-widget').locator(selector);
}

async function setup(browser, {viewport, gm = true, api, html, contextOptions}) {
  const context = await browser.newContext(Object.assign({viewport: viewport || {width: 1280, height: 800}, acceptDownloads: true}, contextOptions || {}));
  const calls = [];
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'nobsdl.com' || url.hostname === 'dl.nobsdl.com') {
      calls.push(url.pathname + url.search);
      return api(route, url, calls);
    }
    if (request.isNavigationRequest()) return route.fulfill({contentType: 'text/html', body: html || MOCK_PAGE});
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  return {context, page, calls, errors, gm};
}

async function inject(page, gm) {
  if (gm) await page.addScriptTag({content: GM_POLYFILL});
  await page.addScriptTag({content: SCRIPT});
  await page.waitForTimeout(150);
}

const VIDEO_INFO = {
  title: 'Fixture <b>title</b>', duration: 212, is_supporter: false,
  youtube_video_choices: {
    free: [{choice_id: 'yt:135:140', height: 480, size_mb: 26.9, tier: 'free'}, {choice_id: 'yt:299:140', height: 1080, size_mb: 214.5, tier: 'free', fps: 60}],
    supporter: [{choice_id: 'yt:401:251', height: 2160, size_mb: 900, tier: 'supporter'}],
  },
  youtube_mp3_choices: [{choice_id: 'yt3:128', bitrate_kbps: 128, size_mb: 3.3, tier: 'free'}],
};

function happyApi(script) {
  const polls = script || [
    {status: 'processing', phase: 'queued'},
    {status: 'processing', phase: 'connecting'},
    {status: 'processing', phase: 'downloading', progress: {downloaded_bytes: 50 * MB, total_bytes: 200 * MB, fraction: 0.25, speed_bps: 5 * MB, eta_seconds: 30}},
    {status: 'processing', phase: 'merging', progress: {fraction: 1}},
    {status: 'ready', direct_url: '/api/free-download/file/fixturejob1'},
  ];
  let poll = 0;
  return (route, url) => {
    if (url.pathname === '/api/video-info') return json(route, VIDEO_INFO);
    if (url.pathname === '/download') return json(route, {ok: true, status: 'processing', status_url: '/api/free-download/status/fixturejob1'});
    if (url.pathname === '/api/free-download/status/fixturejob1') return json(route, polls[Math.min(poll++, polls.length - 1)]);
    // Production answers with a 302 to dl.nobsdl.com/d/<token>; Playwright
    // cannot follow a fulfilled redirect on a navigation, so the attachment is
    // served here directly. The real redirect is covered by the live E2E check.
    if (url.pathname === '/api/free-download/file/fixturejob1') {
      return route.fulfill({status: 200, headers: {'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename="fixture.mp4"'}, body: 'mp4-bytes'});
    }
    return route.fulfill({contentType: 'text/html', body: '<h1>NoBsDL page</h1>'});
  };
}

async function main() {
  const browser = await chromium.launch({executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', args: ['--no-sandbox']});

  // 1. Full in-page flow on a YouTube video.
  {
    const {context, page, calls, errors} = await setup(browser, {api: happyApi()});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await inject(page, true);
    check('nothing is requested before the user opens the panel', calls.length === 0, calls);
    check('dock offers one in-page Download button', (await shadow(page, '.dock .btn-primary').textContent()) === 'Download');

    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card').first().waitFor();
    check('opening lists formats via /api/video-info only', calls.length === 1 && calls[0].startsWith('/api/video-info?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ&intent=mp4'), calls);
    check('untrusted title is rendered as text, never markup', (await shadow(page, '.title').textContent()) === 'Fixture <b>title</b>' && (await shadow(page, '.title b').count()) === 0);
    const cards = await shadow(page, '.card').evaluateAll((els) => els.map((e) => [e.querySelector('.q').textContent, e.classList.contains('locked')]));
    check('real choices with the Supporter one locked', JSON.stringify(cards) === JSON.stringify([['480p', false], ['1080p', false], ['2160p', true], ['128 kbps', false]]), cards);
    check('locked choice is explained honestly', (await shadow(page, '.note').textContent()).includes('Locked qualities need a paid'));
    check('locked card keeps its size next to the lock', (await shadow(page, '.card.locked .s').textContent()) === '~900 MB · 🔒 Supporter', await shadow(page, '.card.locked .s').textContent());
    check('before any 🔒 click, "Already paid? Refresh" is a small inline link, not a full-width button',
      (await shadow(page, '.note .linkbtn').textContent()) === 'Already paid? Refresh' && (await shadow(page, '.body .row .btn-ghost').count()) === 0);

    const popupPromise = context.waitForEvent('page');
    await shadow(page, '.card.locked').click();
    const popup = await popupPromise;
    await popup.waitForURL('https://nobsdl.com/supporter', {timeout: 5000}).catch(() => {});
    check('a locked choice opens the Supporter page and starts no job', popup.url() === 'https://nobsdl.com/supporter' && !calls.some((c) => c.startsWith('/download')), {url: popup.url(), calls});
    await popup.close();

    const downloadPromise = page.waitForEvent('download');
    await shadow(page, '.card:not(.locked)').nth(1).click();
    await page.waitForFunction(() => {
      const t = document.getElementById('nobsdl-download-widget').shadowRoot.querySelector('.status-line');
      return t && t.textContent.startsWith('25%');
    });
    check('measured download progress is shown', (await shadow(page, '.status-line').textContent()) === '25% · 50.0 MB of 200 MB · 5.0 MB/s · ~30s left');
    // Close mid-job: the job keeps going and the dock shows progress.
    await shadow(page, '.head .btn-icon').click();
    const download = await downloadPromise;
    check('the finished file is saved as a browser download', download.suggestedFilename() === 'fixture.mp4');
    check('the media page itself stays in place', page.url() === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', page.url());
    const job = calls.find((c) => c.startsWith('/download?'));
    check('job uses the exact chosen YouTube choice, async', /format=mp4&async=1&yt_choice=yt%3A299%3A140$/.test(job || ''), job);
    await page.waitForFunction(() => document.getElementById('nobsdl-download-widget').shadowRoot.querySelector('.dock .btn-primary').textContent === '✓ Saved');
    check('closing the panel did not cancel the download; dock shows it saved', true);
    await shadow(page, '.dock .btn-primary').click();
    check('reopening keeps the result view', (await shadow(page, '.result-ok').count()) === 1);
    check('no rating note after the first saved file', (await shadow(page, '.rate').count()) === 0 && await page.evaluate(() => window.__gmStore.savedCount === 1));
    check('finished bar is full and plain (no result-box styling)', await shadow(page, '.bar').evaluate((n) => n.className === 'bar done' && getComputedStyle(n).paddingTop === '0px'));
    check('no page errors', errors.length === 0, errors);
    await context.close();
  }

  // 1a. 2.6.1: a pass bought after a 🔒 click unlocks the panel when the
  // user comes back to the tab, without a page reload.
  {
    let supporter = false;
    const api = (route, url) => {
      if (url.pathname === '/api/video-info') return json(route, Object.assign({}, VIDEO_INFO, {is_supporter: supporter}));
      return route.fulfill({contentType: 'text/html', body: '<h1>NoBsDL page</h1>'});
    };
    const {context, page, calls, errors} = await setup(browser, {api});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await inject(page, true);
    const infoCalls = () => calls.filter((c) => c.startsWith('/api/video-info')).length;
    const returnToTab = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));

    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card').first().waitFor();
    await returnToTab();
    await page.waitForTimeout(200);
    check('coming back to the tab without a 🔒 click sends nothing', infoCalls() === 1, calls);
    check('the lock note offers "Already paid? Refresh" as a small inline link', (await shadow(page, '.note .linkbtn').textContent()) === 'Already paid? Refresh' && (await shadow(page, '.body .row .btn-ghost').count()) === 0);

    const popupPromise = context.waitForEvent('page');
    await shadow(page, '.card.locked').click();
    const popup = await popupPromise;
    await popup.close();
    supporter = true;                       // the pass is bought in that tab
    await page.bringToFront();
    await returnToTab();
    await page.waitForFunction(() => {
      const r = document.getElementById('nobsdl-download-widget').shadowRoot;
      return r.querySelectorAll('.card').length === 4 && !r.querySelector('.card.locked');
    });
    check('back on the tab after paying: formats listed again, nothing locked', infoCalls() === 2, calls);
    check('the panel says Supporter is active', (await shadow(page, '.note').textContent()) === '✓ Supporter active on this browser.');
    await returnToTab();
    await page.waitForTimeout(200);
    check('once Supporter is seen, coming back again sends nothing', infoCalls() === 2, calls);
    await context.close();
    check('no page errors in the Supporter re-check flow', errors.length === 0, errors);
  }

  // 1a2. "Already paid? Refresh" lists the formats again by hand.
  {
    let supporter = false;
    const api = (route, url) => {
      if (url.pathname === '/api/video-info') return json(route, Object.assign({}, VIDEO_INFO, {is_supporter: supporter}));
      return route.fulfill({contentType: 'text/html', body: '<h1>NoBsDL page</h1>'});
    };
    const {context, page, calls} = await setup(browser, {api});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await inject(page, true);
    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card.locked').waitFor();
    supporter = true;
    await shadow(page, '.note .linkbtn').click();
    await page.waitForFunction(() => {
      const r = document.getElementById('nobsdl-download-widget').shadowRoot;
      return r.querySelectorAll('.card').length === 4 && !r.querySelector('.card.locked');
    });
    check('"Already paid? Refresh" re-lists and unlocks', calls.filter((c) => c.startsWith('/api/video-info')).length === 2, calls);
    await context.close();
  }

  // 1a3. Just back from the Supporter page without a pass yet: the full-width button is for this window only.
  {
    const api = (route, url) => (url.pathname === '/api/video-info' ? json(route, VIDEO_INFO) : route.fulfill({contentType: 'text/html', body: '<h1>NoBsDL page</h1>'}));
    const {context, page} = await setup(browser, {api});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await inject(page, true);
    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card.locked').waitFor();
    const popupPromise = context.waitForEvent('page');
    await shadow(page, '.card.locked').click();
    (await popupPromise).close();
    await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await shadow(page, '.body .row .btn-ghost').waitFor();
    check('after a 🔒 click the panel shows the full "Already paid? Refresh" button and no duplicate inline link',
      (await shadow(page, '.body .row .btn-ghost').textContent()) === 'Already paid? Refresh' && (await shadow(page, '.note .linkbtn').count()) === 0);
    await context.close();
  }

  // 1v. 2.9.1: a 2xx answer that is not a JSON object is "unexpected answer, try again", never "no formats" and never progress.
  {
    const {context, page, errors} = await setup(browser, {api: (route, url) => (url.pathname === '/api/video-info'
      ? route.fulfill({status: 200, contentType: 'text/html', body: '<html>Captive portal</html>'}) : route.fulfill({contentType: 'text/html', body: '<h1>x</h1>'}))});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await inject(page, true);
    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.error').waitFor();
    check('formats: an HTML 200 shows "unexpected answer" with Try again, not "No downloadable format"',
      (await shadow(page, '.error').textContent()) === 'NoBsDL returned an unexpected answer. Try again.' && (await shadow(page, '.row .btn-primary').textContent()) === 'Try again' && (await shadow(page, '.center').count()) === 0);
    await context.close();
    check('formats: no page errors', errors.length === 0, errors);
  }
  {
    let statusCalls = 0;
    const api = (route, url) => {
      if (url.pathname === '/api/video-info') return json(route, VIDEO_INFO);
      if (url.pathname === '/download') return json(route, {ok: true, status: 'processing', status_url: '/api/free-download/status/fixturejob1'});
      if (url.pathname === '/api/free-download/status/fixturejob1') { statusCalls += 1; return route.fulfill({status: 200, contentType: 'text/html', body: ''}); }
      return route.fulfill({contentType: 'text/html', body: '<h1>x</h1>'});
    };
    const {context, page} = await setup(browser, {api});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await page.addScriptTag({content: GM_POLYFILL});
    await page.addScriptTag({content: SCRIPT.replace('1000 * misses', '10 * misses')});   // the retry wait, shortened for the test
    await page.waitForTimeout(150);
    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card:not(.locked)').first().click();
    await shadow(page, '.error').waitFor({timeout: 8000});
    check('polling: non-JSON 200 answers count as misses (5, then an error), they never reset the count or show progress',
      statusCalls === 5 && (await shadow(page, '.error').textContent()) === 'NoBsDL returned an unexpected answer. Try again.', statusCalls);
    await context.close();
  }

  // 1w. 2.9.1: the 2 s cache of a clip's link is per page: a single-page app that reuses the player gets the new clip.
  {
    const html = '<!doctype html><html><body style="margin:0"><div id="movie_player" style="position:absolute;left:20px;top:20px;width:640px;height:360px;background:#000"><video style="position:absolute;top:-500px;width:640px;height:360px"></video></div></body></html>';
    const {context, page, calls} = await setup(browser, {api: happyApi(), html});
    await page.goto('https://www.youtube.com/watch?v=aaaaaaaaaaa');
    await inject(page, true);
    await page.mouse.move(300, 200);
    const button = page.locator('#nobsdl-video-button');
    await button.waitFor({state: 'visible', timeout: 3000});
    await page.evaluate(() => history.pushState({}, '', '/watch?v=bbbbbbbbbbb'));   // same player node, new clip, within 2 s
    await page.mouse.move(310, 210);
    await page.waitForTimeout(100);
    await button.locator('button').click();
    await shadow(page, '.card').first().waitFor();
    check('SPA switch within 2 s opens the new clip, not the previous one', calls.some((c) => c.includes('v%3Dbbbbbbbbbbb')) && !calls.some((c) => c.includes('v%3Daaaaaaaaaaa')), calls);
    await context.close();
  }

  // 1x2. 2.9.1: redd.it short links and v.redd.it only; image hosts get no button.
  {
    const {context, page} = await setup(browser, {api: happyApi()});
    await page.goto('https://i.redd.it/abcdef123456.jpg');
    await inject(page, true);
    check('i.redd.it (an image) gets no button', (await page.locator('#nobsdl-download-widget').count()) === 0);
    await page.goto('https://v.redd.it/abcdef123456');
    await inject(page, true);
    check('v.redd.it (a video) gets the button', (await page.locator('#nobsdl-download-widget').count()) === 1);
    await context.close();
  }

  // 1b. The third saved file asks once for a Greasy Fork rating; "Not now" sticks.
  {
    const {context, page} = await setup(browser, {api: happyApi([{status: 'ready', direct_url: '/api/free-download/file/fixturejob1'}])});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await page.addScriptTag({content: GM_POLYFILL + 'window.__gmStore.savedCount = 2;'});
    await page.addScriptTag({content: SCRIPT});
    await page.waitForTimeout(150);
    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card').first().waitFor();
    const downloadPromise = page.waitForEvent('download');
    await shadow(page, '.card:not(.locked)').first().click();
    await downloadPromise;
    await shadow(page, '.rate').waitFor();
    check('the third saved file shows one rating note', (await shadow(page, '.rate').count()) === 1);
    check('the note links to the Greasy Fork feedback page in a new tab', await shadow(page, '.rate a').evaluate((a) => a.href === 'https://greasyfork.org/scripts/597631/feedback' && a.target === '_blank'));
    await shadow(page, '.rate .linkbtn').click();
    check('"Not now" removes the note and remembers it', (await shadow(page, '.rate').count()) === 0 && await page.evaluate(() => window.__gmStore.rateState === 'later' && window.__gmStore.savedCount === 3));
    await context.close();
  }

  // 1c. Following the rating link also ends the note for good.
  {
    const {context, page} = await setup(browser, {api: happyApi([{status: 'ready', direct_url: '/api/free-download/file/fixturejob1'}])});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await page.addScriptTag({content: GM_POLYFILL + 'window.__gmStore.savedCount = 5;'});
    await page.addScriptTag({content: SCRIPT});
    await page.waitForTimeout(150);
    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card').first().waitFor();
    const downloadPromise = page.waitForEvent('download');
    await shadow(page, '.card:not(.locked)').first().click();
    await downloadPromise;
    await shadow(page, '.rate a').waitFor();
    const popupPromise = context.waitForEvent('page');
    await shadow(page, '.rate a').click();
    await (await popupPromise).close();
    check('"Rate it" opens the listing and the note never comes back', (await shadow(page, '.rate').count()) === 0 && await page.evaluate(() => window.__gmStore.rateState === 'done'));
    await context.close();
  }

  // 1c2. After "Not now" the note comes back once, after the 15th file;
  // a pre-2.7 answer (rateDismissed) counts as "Not now"; "done" never asks.
  async function rateNoteAfterSave(store) {
    const {context, page} = await setup(browser, {api: happyApi([{status: 'ready', direct_url: '/api/free-download/file/fixturejob1'}])});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await page.addScriptTag({content: GM_POLYFILL + 'Object.assign(window.__gmStore, ' + JSON.stringify(store) + ');'});
    await page.addScriptTag({content: SCRIPT});
    await page.waitForTimeout(150);
    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card').first().waitFor();
    const downloadPromise = page.waitForEvent('download');
    await shadow(page, '.card:not(.locked)').first().click();
    await downloadPromise;
    await shadow(page, '.result-ok').waitFor();
    return {context, page, count: await shadow(page, '.rate').count()};
  }
  {
    const r = await rateNoteAfterSave({savedCount: 13, rateState: 'later'});
    check('after "Not now" the 14th file shows no note', r.count === 0);
    await r.context.close();
  }
  {
    const r = await rateNoteAfterSave({savedCount: 14, rateState: 'later'});
    check('after "Not now" the 15th file asks once more', r.count === 1);
    await shadow(r.page, '.rate .linkbtn').click();
    check('the second "Not now" ends it for good', (await shadow(r.page, '.rate').count()) === 0 && await r.page.evaluate(() => window.__gmStore.rateState === 'done'));
    await r.context.close();
  }
  {
    const r = await rateNoteAfterSave({savedCount: 3, rateDismissed: true});
    check('a pre-2.7 answer is not asked again on the 4th file', r.count === 0);
    await r.context.close();
  }
  {
    const r = await rateNoteAfterSave({savedCount: 20, rateDismissed: true});
    check('a pre-2.7 answer gets the one second ask after 15 files', r.count === 1);
    await r.context.close();
  }
  {
    const r = await rateNoteAfterSave({savedCount: 40, rateState: 'done'});
    check('"done" never shows the note again', r.count === 0);
    await r.context.close();
  }

  // 1d. Buttons on videos: a YouTube thumbnail on the home page (no corner
  // button there) and a video in an X timeline open the panel for exactly
  // that clip; hovering alone sends nothing; avatars and photos get none.
  {
    const html = '<!doctype html><html><body style="margin:0">'
      + '<a id="thumb" href="/watch?v=abcdefghijk&list=PLabcdefghijkl&pp=xyz" style="position:absolute;left:20px;top:20px;width:320px;height:180px;display:block"><img alt="" style="width:320px;height:180px;display:block;background:#333"></a>'
      + '<a id="title" href="/watch?v=zzzzzzzzzzz" style="position:absolute;left:20px;top:220px;width:320px;height:40px;display:block">Title only</a>'
      + '<a id="channel" href="/@someone" style="position:absolute;left:400px;top:20px;width:160px;height:160px;display:block"><img alt="" style="width:160px;height:160px;display:block"></a>'
      + '</body></html>';
    const {context, page, calls, errors} = await setup(browser, {api: happyApi(), html});
    await page.goto('https://www.youtube.com/');
    await inject(page, true);
    const button = page.locator('#nobsdl-video-button');
    check('no corner button on the YouTube home page', (await page.locator('#nobsdl-download-widget').count()) === 0);
    await page.mouse.move(150, 100);
    await button.waitFor({state: 'visible', timeout: 3000}).catch(() => {});
    check('hovering a thumbnail shows the Download button on it', await button.isVisible());
    const box = await button.boundingBox();
    check('the button sits at the thumbnail\'s top-left corner', box && Math.abs(box.x - 28) <= 2 && Math.abs(box.y - 28) <= 2, box);
    await page.mouse.move(150, 240);
    await page.waitForTimeout(500);
    check('a title link without a picture gets no button', !(await button.isVisible()));
    await page.mouse.move(480, 100);
    await page.waitForTimeout(500);
    check('a channel avatar gets no button', !(await button.isVisible()));
    check('hovering sends nothing', calls.length === 0, calls);
    await page.mouse.move(150, 100);
    await button.waitFor({state: 'visible'});
    await button.locator('button').click();
    await shadow(page, '.card').first().waitFor();
    check('the panel lists formats for that bare video only', calls.length === 1 && calls[0].startsWith('/api/video-info?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabcdefghijk&intent=mp4'), calls);
    check('the picked video stays open while the page has no video of its own', await (async () => { await page.waitForTimeout(1600); return (await shadow(page, '.panel:not([hidden])').count()) === 1; })());
    check('no page errors on the YouTube home page', errors.length === 0, errors);
    await context.close();
  }
  {
    const html = '<!doctype html><html><body style="margin:0">'
      + '<article style="position:absolute;left:20px;top:20px;width:520px"><a href="/someone"><img alt="" style="width:40px;height:40px"></a> <a href="/someone/status/1790000000000000001">2h</a>'
      + '<div style="width:480px;height:270px"><video muted style="width:480px;height:270px;background:#000"></video></div></article>'
      + '<article style="position:absolute;left:20px;top:380px;width:520px"><a href="/other/status/1790000000000000002">3h</a>'
      + '<a href="/other/status/1790000000000000002/photo/1" style="display:block;width:480px;height:200px"><img alt="" style="width:480px;height:200px;display:block"></a></article>'
      + '</body></html>';
    const {context, page, calls} = await setup(browser, {api: happyApi(), html});
    await page.goto('https://x.com/home');
    await inject(page, true);
    const button = page.locator('#nobsdl-video-button');
    await page.mouse.move(300, 500);
    await page.waitForTimeout(500);
    check('an X photo gets no button', !(await button.isVisible()));
    await page.mouse.move(300, 150);
    await button.waitFor({state: 'visible', timeout: 3000}).catch(() => {});
    check('a video in an X timeline gets the button', await button.isVisible());
    await button.locator('button').click();
    await shadow(page, '.card').first().waitFor();
    check('it opens the post around that video', calls.some((c) => c.startsWith('/api/video-info?url=https%3A%2F%2Fx.com%2Fsomeone%2Fstatus%2F1790000000000000001')), calls);
    await context.close();
  }

  {
    // Live YouTube keeps an unrelated a#thumbnail underneath the main player
    // (seen 2026-10-11); the player on top must win, even before playback.
    const html = '<!doctype html><html><body style="margin:0">'
      + '<a id="thumbnail" href="/watch?v=wrongwrong1" style="position:absolute;left:20px;top:20px;width:640px;height:360px;display:block"><img alt="" style="width:640px;height:360px;display:block"></a>'
      + '<div id="movie_player" style="position:absolute;left:20px;top:20px;width:640px;height:360px;background:#000"><video style="position:absolute;top:-500px;width:640px;height:360px"></video></div>'
      + '</body></html>';
    const {context, page, calls} = await setup(browser, {api: happyApi(), html});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijkl&t=30s');
    await inject(page, true);
    await page.mouse.move(300, 200);
    const button = page.locator('#nobsdl-video-button');
    await button.waitFor({state: 'visible', timeout: 3000}).catch(() => {});
    check('the main YouTube player gets the button before it plays', await button.isVisible());
    await button.locator('button').click();
    await shadow(page, '.card').first().waitFor();
    check('it is for the page\'s own video, without the playlist, not the thumbnail underneath', calls.some((c) => c.startsWith('/api/video-info?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ&')) && !calls.some((c) => c.includes('wrongwrong1')), calls);
    await context.close();
  }

  // 1e. A Chinese browser gets the panel in Chinese; numbers and sizes stay as measured.
  {
    const {page, context, errors} = await setup(browser, {api: happyApi(), contextOptions: {locale: 'zh-CN'}});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await inject(page, true);
    check('zh-CN: the dock says 下载', (await shadow(page, '.dock .btn-primary').textContent()) === '下载');
    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card').first().waitFor();
    const headings = await shadow(page, '.section h4').allTextContents();
    check('zh-CN: format groups are translated', JSON.stringify(headings) === JSON.stringify(['视频 · MP4', '音频 · MP3']), headings);
    check('zh-CN: the Supporter note is translated around its link', (await shadow(page, '.note').textContent()) === '🔒 锁定的画质需要付费的NoBsDL Supporter 密钥。其他全部免费。 已付款？刷新');
    const downloadPromise = page.waitForEvent('download');
    await shadow(page, '.card:not(.locked)').first().click();
    await page.waitForFunction(() => {
      const t = document.getElementById('nobsdl-download-widget').shadowRoot.querySelector('.status-line');
      return t && t.textContent.startsWith('25%');
    });
    check('zh-CN: measured progress keeps its numbers', (await shadow(page, '.status-line').textContent()) === '25% · 50.0 MB / 200 MB · 5.0 MB/s · 剩余约 30 秒');
    check('zh-CN: the steps are translated', JSON.stringify(await shadow(page, '.steps li').allTextContents()) === JSON.stringify(['排队', '下载', '处理', '完成']));
    await downloadPromise;
    await shadow(page, '.result-ok').waitFor();
    check('zh-CN: the result is translated', (await shadow(page, '.result-ok').textContent()).startsWith('✅ 文件已就绪'));
    check('zh-CN: no page errors', errors.length === 0, errors);
    await context.close();
  }

  // 2. Stale format: backend asks to choose again -> Refresh formats, no blind retry.
  {
    const api = (route, url) => {
      if (url.pathname === '/api/video-info') return json(route, VIDEO_INFO);
      if (url.pathname === '/download') return json(route, {error: 'format_unavailable', detail: 'This exact format is not available anymore. Please choose another quality.', suggested_action: 'choose_another_quality', supporter_cta: false}, 409);
      return route.fulfill({status: 404, body: ''});
    };
    const {context, page, calls} = await setup(browser, {api});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await inject(page, true);
    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card').first().click();
    await shadow(page, '.error').waitFor();
    check('backend error message is shown', (await shadow(page, '.error').textContent()).includes('not available anymore'));
    check('stale format offers Refresh formats', (await shadow(page, '.row .btn-primary').textContent()) === 'Refresh formats');
    check('no Supporter CTA when the backend says supporter_cta=false', (await shadow(page, 'a[href="https://nobsdl.com/supporter"]').count()) === 0);
    await shadow(page, '.row .btn-primary').click();
    await shadow(page, '.card').first().waitFor();
    check('refresh re-reads formats instead of resubmitting the same job', calls.filter((c) => c.startsWith('/api/video-info')).length === 2 && calls.filter((c) => c.startsWith('/download')).length === 1, calls);
    await context.close();
  }

  // 3. No GM transport -> v1 behaviour: plain MP4/MP3 links, no requests.
  {
    const {context, page, calls} = await setup(browser, {api: happyApi()});
    await page.goto('https://www.tiktok.com/@user/video/123456789');
    await inject(page, false);
    const links = await shadow(page, 'a.action').evaluateAll((els) => els.map((a) => [a.textContent, a.href, a.rel]));
    check('fallback shows MP4/MP3 links to the intent-specific page', links.length === 2 && links[0][1].startsWith('https://nobsdl.com/tiktok-downloader?url=') && links[1][1].endsWith('prefer=mp3') && links.every((l) => l[2] === 'noopener noreferrer'), links);
    check('fallback makes no network requests', calls.length === 0, calls);
    await context.close();
  }

  // 4. Playlist keeps the separate playlist workflow link.
  {
    const {context, page} = await setup(browser, {api: happyApi()});
    await page.goto('https://www.youtube.com/playlist?list=PL1234567890AB');
    await inject(page, true);
    const links = await shadow(page, 'a.action').evaluateAll((els) => els.map((a) => a.textContent));
    check('playlist shows Open playlist, not an in-page single download', JSON.stringify(links) === '["Open playlist"]', links);
    await context.close();
  }

  // 5. Phone: round button, bottom sheet inside the viewport, Escape closes.
  {
    const {context, page} = await setup(browser, {viewport: {width: 360, height: 740}, api: happyApi(), contextOptions: {hasTouch: true, isMobile: true}});
    await page.goto('https://www.instagram.com/reel/ABC_123/');
    await inject(page, true);
    check('phone layout shows one round button', (await shadow(page, '.dock .fab').count()) === 1 && (await shadow(page, '.brand').count()) === 0);
    const fab = await shadow(page, '.fab').boundingBox();
    check('round button is a comfortable touch target above the bottom bars', fab.width >= 48 && fab.height >= 48 && 740 - (fab.y + fab.height) >= 90, fab);
    await shadow(page, '.fab').click();
    await shadow(page, '.card').first().waitFor();
    const sheet = await page.evaluate(() => {
      const root = document.getElementById('nobsdl-download-widget').shadowRoot;
      const r = root.querySelector('.panel').getBoundingClientRect();
      return {left: r.left, right: r.right, top: r.top, bottom: r.bottom, scrim: !root.querySelector('.scrim').hidden,
        fabHidden: getComputedStyle(root.querySelector('.dock')).display === 'none', overflow: document.documentElement.scrollWidth > innerWidth + 1};
    });
    check('panel is a full-width bottom sheet inside the viewport', sheet.left === 0 && sheet.right === 360 && Math.round(sheet.bottom) === 740 && sheet.top >= 0 && !sheet.overflow, sheet);
    check('sheet has a backdrop and the round button does not cover it', sheet.scrim && sheet.fabHidden, sheet);
    await page.keyboard.press('Escape');
    check('Escape closes the sheet', await shadow(page, '.panel').evaluate((n) => n.hidden));
    // Drag the button up and to the left: it moves, is remembered, and does not open the panel.
    const box = await shadow(page, '.fab').boundingBox();
    await page.mouse.move(box.x + 28, box.y + 28);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 28 - i * 25, box.y + 28 - i * 20);
    await page.mouse.up();
    const moved = await shadow(page, '.fab').boundingBox();
    const stored = await page.evaluate(() => window.__gmStore.dock && window.__gmStore.dock.compact);
    check('dragging moves the button to the other side and remembers it', moved.x < 60 && moved.y < box.y - 150 && stored && stored.side === 'left' && stored.bottom > 250, {moved, stored});
    check('a drag is not a tap: the panel stays closed', await shadow(page, '.panel').evaluate((n) => n.hidden));
    await context.close();
  }

  // 6. Desktop: minimize is remembered.
  {
    const {context, page} = await setup(browser, {api: happyApi()});
    await page.goto('https://www.instagram.com/reel/ABC_123/');
    await inject(page, true);
    await shadow(page, '.dock button[aria-label="Minimize the NoBsDL button"]').click();
    check('minimize collapses to a small round button and is stored', (await shadow(page, '.collapsed-pill').count()) === 1 && await page.evaluate(() => window.__gmStore.collapsed === true));
    await context.close();
  }

  // 7. TikTok For You feed (desktop): the URL never changes while scrolling.
  // The fixture copies the live structure seen on 2026-10-06: each clip is an
  // article with div#xgwrapper-<n>-<videoId> around the <video> and an
  // a[data-e2e=video-author-avatar] link, and no per-clip link at all.
  {
    const clip = (n, id, author) => `<article data-e2e="recommend-list-item-container" style="height:820px"><section data-e2e="feed-video"><div><div id="xgwrapper-0-${id}"><div><video style="display:block;width:460px;height:800px"></video></div></div></div></section>
      <a data-e2e="video-author-avatar" href="/@${author}">avatar</a></article>`;
    const html = `<!doctype html><html><body style="margin:0"><main>${clip(0, '7000000000000000001', 'alice')}${clip(1, '7000000000000000002', 'bob.b')}</main></body></html>`;
    const {context, page, calls} = await setup(browser, {api: happyApi(), html});
    await page.goto('https://www.tiktok.com/foryou');
    await inject(page, true);
    await page.waitForTimeout(900);
    check('feed with a clip on screen shows the button', await page.evaluate(() => document.getElementById('nobsdl-download-widget')?.dataset.workflow === 'feed'));
    check('scrolling a feed sends nothing', calls.length === 0, calls);
    await shadow(page, '.dock .btn-primary').click();
    await shadow(page, '.card').first().waitFor();
    check('click lists the clip on screen, built from its id and author', calls[0] === '/api/video-info?url=' + encodeURIComponent('https://www.tiktok.com/@alice/video/7000000000000000001') + '&intent=mp4', calls);
    check('the chosen clip is briefly outlined', await shadow(page, '.hl').evaluate((n) => n.classList.contains('on')));
    await shadow(page, '.head .btn-icon').click();
    await page.evaluate(() => window.scrollTo(0, 820));
    await shadow(page, '.dock .btn-primary').click();
    await page.waitForTimeout(400);
    check('after scrolling, the next clip is used', calls[calls.length - 1] === '/api/video-info?url=' + encodeURIComponent('https://www.tiktok.com/@bob.b/video/7000000000000000002') + '&intent=mp4', calls);
    await context.close();
  }

  // 8. TikTok mobile web hides the clip id from isolated userscripts: ask for the link.
  {
    const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div data-e2e="video-slide-active"><video style="display:block;width:360px;height:700px"></video><a href="/@carol">carol</a></div></body></html>';
    const {context, page, calls} = await setup(browser, {viewport: {width: 360, height: 740}, api: happyApi(), html, contextOptions: {hasTouch: true, isMobile: true}});
    await page.goto('https://www.tiktok.com/foryou');
    await inject(page, true);
    await page.waitForTimeout(900);
    await shadow(page, '.fab').click();
    check('unreadable clip asks for its link instead of guessing', (await shadow(page, '.paste input').count()) === 1 && calls.length === 0, calls);
    await shadow(page, '.paste input').fill('https://example.com/not-a-video');
    await shadow(page, '.paste .btn-primary').click();
    check('an unsupported link is refused with a message', (await shadow(page, '.hint[role=status]').textContent()).includes('isn’t a supported') && calls.length === 0);
    await shadow(page, '.paste input').fill('https://vm.tiktok.com/ZM6abc123/');
    await shadow(page, '.paste .btn-primary').click();
    await shadow(page, '.card').first().waitFor();
    check('a pasted link is listed like any other', calls[0] === '/api/video-info?url=' + encodeURIComponent('https://vm.tiktok.com/ZM6abc123/') + '&intent=mp4', calls);
    await context.close();
  }

  // 9. X timeline: permalink of the post around the video; ambiguous containers are never guessed.
  {
    const post = (id, extra) => `<article style="display:block;height:600px"><a href="/user${id}/status/${id}"><time>now</time></a><a href="/user${id}/status/${id}/analytics">stats</a>${extra || ''}<div><div><video style="display:block;width:500px;height:300px"></video></div></div></article>`;
    const html = `<!doctype html><html><body style="margin:0">${post('111')}<section><a href="/a/status/1">a</a><a href="/b/status/2">b</a><div><video style="display:block;width:500px;height:300px"></video></div></section><div style="height:900px"></div></body></html>`;
    const {context, page, calls} = await setup(browser, {api: happyApi(), html});
    await page.goto('https://x.com/home');
    await inject(page, true);
    await page.waitForTimeout(900);
    await shadow(page, '.dock .btn-primary').click();
    await page.waitForTimeout(400);
    check('X: the video\'s own post is used (duplicate links to it count once)', calls[0] === '/api/video-info?url=' + encodeURIComponent('https://x.com/user111/status/111') + '&intent=mp4', calls);
    await shadow(page, '.head .btn-icon').click();
    await page.evaluate(() => window.scrollTo(0, 600));
    await page.waitForTimeout(3300);
    check('a video whose container links to two posts gets no button', await page.evaluate(() => !document.getElementById('nobsdl-download-widget')));
    await context.close();
  }

  // 10. Reddit: the player is a web component; the post's permalink attribute is used.
  {
    const html = '<!doctype html><html><body style="margin:0"><shreddit-post permalink="/r/videos/comments/abc123/a_title/"><shreddit-player style="display:block;width:640px;height:360px"></shreddit-player></shreddit-post></body></html>';
    const {context, page, calls} = await setup(browser, {api: happyApi(), html});
    await page.goto('https://www.reddit.com/r/videos/');
    await inject(page, true);
    await page.waitForTimeout(900);
    await shadow(page, '.dock .btn-primary').click();
    await page.waitForTimeout(400);
    check('Reddit: shreddit-post permalink is used', calls[0] === '/api/video-info?url=' + encodeURIComponent('https://www.reddit.com/r/videos/comments/abc123/a_title') + '&intent=mp4', calls);
    await context.close();
  }

  // 11. Phone: a running download shows real progress on the round button; keyboard works too.
  {
    const {context, page} = await setup(browser, {viewport: {width: 390, height: 664}, api: happyApi(), contextOptions: {hasTouch: true, isMobile: true}});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await inject(page, true);
    await shadow(page, '.fab').focus();
    await page.keyboard.press('Enter');
    await shadow(page, '.card').first().waitFor();
    check('the round button also opens from the keyboard', !(await shadow(page, '.panel').evaluate((n) => n.hidden)));
    const downloadPromise = page.waitForEvent('download');
    await shadow(page, '.card:not(.locked)').nth(1).click();
    await shadow(page, '.head .btn-icon').click();
    await page.waitForFunction(() => document.getElementById('nobsdl-download-widget').shadowRoot.querySelector('.fab').textContent === '25%');
    check('closed sheet: the round button shows the measured percentage as a ring', await shadow(page, '.fab').evaluate((n) => n.classList.contains('ring') && n.style.getPropertyValue('--p') === '0.25'));
    await downloadPromise;
    await page.waitForFunction(() => document.getElementById('nobsdl-download-widget').shadowRoot.querySelector('.fab').textContent === '✓');
    check('finished download shows a check on the round button', true);
    await context.close();
  }

  // Subtle mode, off by default: a small icon on videos that spells out
  // "Download" when pointed at, and no corner button where the icon works.
  {
    const html = '<!doctype html><html><body style="margin:0">'
      + '<div id="movie_player" style="position:absolute;left:20px;top:20px;width:640px;height:360px;background:#000"><video style="width:640px;height:360px"></video></div>'
      + '</body></html>';
    const {context, page, errors} = await setup(browser, {api: happyApi(), html});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijkl');
    await page.addScriptTag({content: GM_POLYFILL + 'window.__menuFns = {}; window.GM_registerMenuCommand = (label, fn) => { window.__menuFns[label] = fn; };'});
    await inject(page, false);
    const corner = page.locator('#nobsdl-download-widget');
    const icon = page.locator('#nobsdl-video-button');
    const menu = (label) => page.evaluate((l) => window.__menuFns[l](), label);
    const SUBTLE = 'Subtle mode on/off (small icon, no corner button)';
    const VIDEOS = 'Turn the buttons on videos on/off';
    check('the corner button is there by default', (await corner.count()) === 1);
    await page.mouse.move(400, 250);
    await icon.waitFor({state: 'visible'});
    check('the full Download button is the default', (await icon.boundingBox()).width > 80 && await icon.locator('.ico').isVisible() && !(await icon.locator('svg').isVisible()));
    await menu(SUBTLE);
    check('subtle mode hides the corner button, and it is stored', (await corner.count()) === 0 && await page.evaluate(() => window.__gmStore['subtle'] === true));
    const small = await icon.boundingBox();
    check('subtle mode makes the button on a video a small icon', small.width <= 34 && small.height <= 34, small);
    await page.mouse.move(small.x + 10, small.y + 10);
    await page.waitForTimeout(200);
    check('pointing at the icon spells out Download', (await icon.boundingBox()).width > 80 && await icon.locator('.lbl').isVisible());
    await page.waitForTimeout(900);
    check('the corner button stays away', (await corner.count()) === 0);
    await page.mouse.move(400, 250);
    await icon.waitFor({state: 'visible'});
    await icon.locator('button').click();
    await shadow(page, '.card').first().waitFor();
    check('the icon still opens the panel, without the corner button under it', await shadow(page, '.panel').isVisible() && !(await shadow(page, '.dock .btn-primary').isVisible()));
    const downloadPromise = page.waitForEvent('download');
    await shadow(page, '.card:not(.locked)').nth(1).click();
    await shadow(page, '.head .btn-icon').click();
    await page.waitForFunction(() => { const w = document.getElementById('nobsdl-download-widget'); const n = w && w.shadowRoot.querySelector('.dock .btn-primary'); return n && /%$/.test(n.textContent); });
    check('a closed panel still shows the progress of its download', await shadow(page, '.dock .btn-primary').isVisible());
    await downloadPromise;
    await page.waitForTimeout(1000);
    check('the saved file stays reachable for a moment', await shadow(page, '.dock .btn-primary').isVisible());
    await shadow(page, '.dock .btn-primary').click();
    check('opening it shows the result, not a new lookup', await shadow(page, '.panel').isVisible() && (await shadow(page, '.steps').count()) === 1);
    await menu(SUBTLE);
    check('leaving subtle mode with the panel open brings the dock back at once', await shadow(page, '.dock .btn-primary').isVisible());
    await menu(SUBTLE);
    check('and entering it hides the dock at once', !(await shadow(page, '.dock .btn-primary').isVisible()));
    await shadow(page, '.head .btn-icon').click();
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 21000; });
    await page.mouse.move(400, 251);
    await page.waitForTimeout(900);
    check('it goes away by itself after that', (await corner.count()) === 0);
    await menu(VIDEOS);
    check('turning the icons off too brings the corner button back', (await corner.count()) === 1);
    await menu(SUBTLE);
    check('subtle mode off: the corner button stays', (await corner.count()) === 1 && await page.evaluate(() => window.__gmStore['subtle'] === false));
    await menu(SUBTLE);
    check('subtle mode on again turns the icons back on', (await corner.count()) === 0 && await page.evaluate(() => window.__gmStore['videoButtons'] === true));
    check('no page errors with the switches', errors.length === 0, errors);
    await context.close();
  }
  await Promise.all([
    ['a playlist page', 'https://www.youtube.com/playlist?list=PLabcdefghijkl', {}],
    ['a SoundCloud track', 'https://soundcloud.com/artist/track-name', {}],
    ['a phone', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', {viewport: {width: 390, height: 664}, contextOptions: {hasTouch: true, isMobile: true}}],
    ['an Instagram login wall', 'https://www.instagram.com/reel/ABC_123/', {}],
    ['a Shorts page without its player', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', {}],
    ['a TikTok clip whose link can\'t be read', 'https://www.tiktok.com/foryou', {html: '<!doctype html><body><div data-e2e="video-slide-active"><video style="display:block;width:460px;height:700px"></video></div></body>'}],
    ['a TikTok clip that can\'t be read next to one off screen', 'https://www.tiktok.com/foryou', {html: '<!doctype html><body style="margin:0"><div data-e2e="video-slide-active" style="height:2000px"><video style="display:block;width:460px;height:700px"></video></div><article><div id="xgwrapper-0-7000000000000000002"><video style="display:block;width:460px;height:700px"></video></div><a data-e2e="video-author-avatar" href="/@bob">b</a></article></body>'}],
    ['an X post with a hidden player', 'https://x.com/someone/status/1790000000000000001', {html: '<!doctype html><body><article><a href="/someone/status/1790000000000000001">1h</a><video style="display:block;width:460px;height:300px;visibility:hidden"></video></article></body>'}],
  ].map(async ([name, url, options]) => {
    const {context, page} = await setup(browser, Object.assign({api: happyApi()}, options));
    await page.goto(url);
    await page.addScriptTag({content: GM_POLYFILL + "window.__gmStore['subtle'] = true;"});
    await inject(page, false);
    const shown = await page.locator('#nobsdl-download-widget').waitFor({state: 'visible', timeout: 9000}).then(() => true, () => false);
    check('subtle mode keeps the corner button on ' + name, shown);
    await context.close();
  }));

  // Subtle mode: a download that finishes after going to a page without a
  // player stays reachable; and the grown icon stays on screen in German.
  await Promise.all([(async () => {
    const html = '<!doctype html><body style="margin:0"><div id="movie_player" style="width:640px;height:360px;background:#000"></div></body>';
    const {context, page} = await setup(browser, {api: happyApi(), html});
    await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await page.addScriptTag({content: GM_POLYFILL + "window.__gmStore['subtle'] = true;"});
    await inject(page, false);
    await page.mouse.move(300, 200);
    await page.locator('#nobsdl-video-button button').click();
    await shadow(page, '.card').first().waitFor();
    const saved = page.waitForEvent('download');
    await shadow(page, '.card:not(.locked)').nth(1).click();
    await shadow(page, '.head .btn-icon').click();
    await page.evaluate(() => { document.getElementById('movie_player').remove(); history.pushState({}, '', '/shorts/abcdefghijk'); });
    await saved;
    await page.waitForTimeout(6000);
    await shadow(page, '.dock .btn-primary').click();
    check('subtle mode: the result stays reachable after going to another page', (await shadow(page, '.steps').count()) === 1);
    await context.close();
  })(), (async () => {
    const html = '<!doctype html><body style="margin:0"><a href="/watch?v=abcdefghijk" style="position:absolute;left:1130px;top:20px;width:150px;height:90px;display:block"><img alt="" style="width:150px;height:90px;display:block"></a></body>';
    const {context, page} = await setup(browser, {api: happyApi(), html, contextOptions: {locale: 'de-DE'}});
    await page.goto('https://www.youtube.com/');
    await page.addScriptTag({content: GM_POLYFILL + "window.__gmStore['subtle'] = true;"});
    await inject(page, false);
    await page.mouse.move(1200, 80);
    const icon = page.locator('#nobsdl-video-button');
    await icon.waitFor({state: 'visible'});
    const box = await icon.boundingBox();
    await page.mouse.move(box.x + 8, box.y + 8);
    await page.waitForTimeout(250);
    const grown = await icon.boundingBox();
    check('subtle mode: the icon with its text stays on screen', grown.width > 60 && grown.x + grown.width <= 1280, grown);
    await context.close();
  })()]);

  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((error) => { console.error(error); process.exit(1); });
