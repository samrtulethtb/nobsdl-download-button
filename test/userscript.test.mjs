import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const SCRIPT = new URL("../nobsdl-download-button.user.js", import.meta.url);
const {pageFor, targetUrl} = require(SCRIPT.pathname);

const page = (href) => pageFor(new URL(href));
const target = (href, output) => {
  const matched = page(href);
  return matched && targetUrl(matched, href, output);
};

test("recognizes representative public media pages on every supported platform", () => {
  const cases = [
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube", "single"],
    ["https://music.youtube.com/watch?v=dQw4w9WgXcQ", "youtube", "single"],
    ["https://youtu.be/dQw4w9WgXcQ", "youtube", "single"],
    ["https://www.youtube.com/shorts/BDejsh5TVWM", "youtube", "short"],
    ["https://www.youtube.com/playlist?list=PL1234567890AB", "youtube", "playlist"],
    ["https://www.youtube.com/watch?v=abc123&list=PL1234567890AB", "youtube", "playlist"],
    ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "youtube", "single"],
    ["https://www.tiktok.com/@user/video/123456789", "tiktok", "single"],
    ["https://vm.tiktok.com/ZM6abc123/", "tiktok", "single"],
    ["https://www.instagram.com/reel/ABC_123/", "instagram", "single"],
    ["https://www.instagram.com/p/ABC_123/", "instagram", "single"],
    ["https://www.facebook.com/watch/?v=123456", "facebook", "single"],
    ["https://www.facebook.com/user/videos/123456/", "facebook", "single"],
    ["https://www.facebook.com/reel/123456", "facebook", "single"],
    ["https://www.reddit.com/r/videos/comments/abc123/title/", "reddit", "single"],
    ["https://redd.it/abc123", "reddit", "single"],
    ["https://v.redd.it/abc123", "reddit", "single"],
    ["https://x.com/user/status/123456789", "twitter", "single"],
    ["https://mobile.twitter.com/user/status/123456789", "twitter", "single"],
    ["https://soundcloud.com/artist/track", "soundcloud", "single"],
    ["https://on.soundcloud.com/AbCdE", "soundcloud", "single"],
  ];
  for (const [href, platform, workflow] of cases) {
    assert.deepEqual([page(href)?.platform, page(href)?.workflow], [platform, workflow], href);
  }
});

test("does not appear on listings, profiles, unsupported content, or lookalike hosts", () => {
  for (const href of [
    "https://www.youtube.com/",
    "https://www.youtube.com/results?search_query=test",
    "https://www.youtube.com/@creator/videos",
    "https://www.tiktok.com/@creator",
    "https://www.instagram.com/creator/",
    "https://www.facebook.com/creator",
    "https://www.reddit.com/r/videos/",
    "https://www.reddit.com/gallery/abc123",
    "https://x.com/home",
    "https://x.com/user",
    "https://vimeo.com/watch",
    // Vimeo was removed from NoBsDL on 2026-10-05 (AGENTS.md §11).
    "https://vimeo.com/123456789",
    "https://player.vimeo.com/video/123456789",
    "https://soundcloud.com/artist",
    "https://soundcloud.com/artist/sets/album",
    "https://evil-youtube.com/watch?v=abc123",
    "https://youtube.com.attacker.example/watch?v=abc123",
    "https://nottiktok.com/@user/video/123",
  ]) assert.equal(page(href), null, href);
});

test("YouTube Mix and Radio remain single-video workflows", () => {
  for (const href of [
    "https://www.youtube.com/watch?v=abc123&list=RDabc123",
    "https://www.youtube.com/watch?v=abc123&list=RDabc123&start_radio=1",
    "https://www.youtube.com/watch?v=abc123&list=ULabc123",
  ]) assert.equal(page(href)?.workflow, "single", href);
});

test("2.1 universal sites: individual media pages only, routed to the universal tool", () => {
  const positives = [
    ["https://www.pinterest.com/pin/664281013778109217/", "pinterest", "mp4"],
    ["https://streamable.com/dnd1", "streamable", "mp4"],
    ["https://clips.twitch.tv/FaintLightGullWholeWheat", "twitch", "mp4"],
    ["https://www.twitch.tv/xqc/clip/CulturedAmazingKuduDatSheffy-TiZ_-ixAGYR3y2Uy", "twitch", "mp4"],
    ["https://www.twitch.tv/videos/2000000000", "twitch", "mp4"],
    ["https://bsky.app/profile/bsky.app/post/3l3vgf77uco2g", "bluesky", "mp4"],
    ["https://9gag.com/gag/ae5Ag7B", "9gag", "mp4"],
    ["https://imgur.com/A61SaA1", "imgur", "mp4"],
    ["https://odysee.com/@gardeningincanada:b/plants-i-will-never-grow-again.-the:e", "odysee", "mp4"],
    ["https://ok.ru/video/1484130554189", "okru", "mp4"],
    ["https://rutube.ru/video/3eac3b4561676c17df9132a9a1e62e3e/", "rutube", "mp4"],
    ["https://www.dailymotion.com/video/x5kesuj", "dailymotion", "mp4"],
    ["https://benprunty.bandcamp.com/track/lanius-battle", "bandcamp", "mp3"],
    ["https://www.mixcloud.com/dholbach/cryptkeeper/", "mixcloud", "mp3"],
    ["https://www.bilibili.com/video/BV13x41117TL", "bilibili", "mp4"],
    ["https://m.bilibili.com/video/BV1bK411W797", "bilibili", "mp4"],
    ["https://www.bilibili.com/video/av170001/", "bilibili", "mp4"],
  ];
  for (const [href, platform, first] of positives) {
    const matched = page(href);
    assert.equal(matched?.platform, platform, href);
    assert.equal(matched.outputs[0], first, href);
    const parsed = new URL(targetUrl(matched, href, first));
    assert.equal(parsed.pathname, "/universal-downloader", href);
    assert.equal(parsed.searchParams.get("prefer"), first, href);
    assert.equal(parsed.searchParams.get("url"), href, href);
  }
  assert.equal(page("https://benprunty.bandcamp.com/track/lanius-battle").outputs.includes("mp4"), false);
  for (const href of [
    "https://www.twitch.tv/xqc", "https://www.twitch.tv/directory", "https://www.pinterest.com/", "https://www.pinterest.com/user/boards/",
    "https://streamable.com/login", "https://imgur.com/upload", "https://imgur.com/search", "https://bsky.app/profile/bsky.app",
    "https://www.mixcloud.com/discover/jazz/", "https://www.mixcloud.com/dholbach/favorites/", "https://bandcamp.com/track/x",
    "https://adrianvonziegler.bandcamp.com/", "https://www.dailymotion.com/us", "https://ok.ru/", "https://rutube.ru/", "https://9gag.com/hot",
    "https://www.bilibili.com/", "https://space.bilibili.com/123456", "https://www.bilibili.com/bangumi/play/ep123", "https://search.bilibili.com/all?keyword=x",
  ]) assert.equal(page(href), null, href);
});

test("every @match domain has functionality (Greasy Fork rule)", () => {
  const source = readFileSync(SCRIPT, "utf8");
  const header = source.slice(0, source.indexOf("// ==/UserScript=="));
  const domains = [...header.matchAll(/^\/\/ @match\s+\*:\/\/(?:\*\.)?([^/]+)\/\*$/gm)].map((m) => m[1]);
  const sample = {
    "youtube.com": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtu.be": "https://youtu.be/dQw4w9WgXcQ",
    "youtube-nocookie.com": "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "tiktok.com": "https://www.tiktok.com/@u/video/1",
    "instagram.com": "https://www.instagram.com/reel/ABC_123/", "facebook.com": "https://www.facebook.com/reel/123456",
    "reddit.com": "https://www.reddit.com/r/v/comments/abc123/t/", "redd.it": "https://redd.it/abc123",
    "x.com": "https://x.com/u/status/1", "twitter.com": "https://twitter.com/u/status/1",
    "soundcloud.com": "https://soundcloud.com/artist/track", "twitch.tv": "https://clips.twitch.tv/FaintLightGullWholeWheat",
    "dailymotion.com": "https://www.dailymotion.com/video/x5kesuj", "pinterest.com": "https://www.pinterest.com/pin/664281013778109217/",
    "bsky.app": "https://bsky.app/profile/bsky.app/post/3l3vgf77uco2g", "streamable.com": "https://streamable.com/dnd1",
    "imgur.com": "https://imgur.com/A61SaA1", "9gag.com": "https://9gag.com/gag/ae5Ag7B", "odysee.com": "https://odysee.com/@a:b/c:e",
    "rutube.ru": "https://rutube.ru/video/3eac3b4561676c17df9132a9a1e62e3e/", "ok.ru": "https://ok.ru/video/1484130554189",
    "bandcamp.com": "https://benprunty.bandcamp.com/track/lanius-battle", "mixcloud.com": "https://www.mixcloud.com/dholbach/cryptkeeper/",
    "bilibili.com": "https://www.bilibili.com/video/BV13x41117TL",
  };
  assert.deepEqual([...domains].sort(), Object.keys(sample).sort());
  for (const domain of domains) assert.ok(page(sample[domain]), domain);
});

test("routes each output to the current NoBsDL destination contract", () => {
  const youtube = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  assert.equal(new URL(target(youtube, "mp4")).pathname, "/youtube-downloader");
  assert.equal(new URL(target(youtube, "mp3")).pathname, "/youtube-to-mp3");
  assert.equal(new URL(target(youtube, "mp4")).searchParams.get("prefer"), null);

  const shorts = "https://www.youtube.com/shorts/BDejsh5TVWM";
  assert.equal(new URL(target(shorts, "mp3")).pathname, "/youtube-shorts-downloader");
  assert.equal(new URL(target(shorts, "mp3")).searchParams.get("prefer"), "mp3");

  const tiktok = "https://www.tiktok.com/@user/video/123456789";
  assert.equal(new URL(target(tiktok, "mp4")).pathname, "/tiktok-downloader");
  assert.equal(new URL(target(tiktok, "mp4")).searchParams.get("prefer"), "mp4");
  assert.equal(new URL(target(tiktok, "mp3")).searchParams.get("prefer"), "mp3");

  const soundcloud = "https://soundcloud.com/artist/track";
  assert.equal(new URL(target(soundcloud, "mp3")).pathname, "/soundcloud-to-mp3");
  assert.equal(new URL(target(soundcloud, "mp3")).searchParams.get("prefer"), null);
  assert.equal(target(soundcloud, "mp4"), null);
});

test("playlist links use the playlist workflow and canonical playlist URL", () => {
  const source = "https://www.youtube.com/watch?v=abc123&list=PL1234567890AB";
  const parsed = new URL(target(source, "playlist"));
  assert.equal(parsed.pathname, "/youtube-playlist-downloader");
  assert.equal(parsed.searchParams.get("prefer"), null);
  assert.equal(parsed.searchParams.get("url"), "https://www.youtube.com/playlist?list=PL1234567890AB");
});

test("all outgoing actions carry the source URL without inventing claims or tracking markers", () => {
  const source = "https://www.instagram.com/reel/ABC_123/?igshid=test";
  const parsed = new URL(target(source, "mp4"));
  assert.equal(parsed.origin, "https://nobsdl.com");
  assert.equal(parsed.searchParams.get("url"), source);
  assert.equal(parsed.searchParams.has("ref"), false);
  assert.equal(parsed.searchParams.has("utm_source"), false);
});

test("metadata grants exactly the in-page transport and talks only to nobsdl.com", () => {
  const source = readFileSync(SCRIPT, "utf8");
  const header = source.slice(0, source.indexOf("// ==/UserScript=="));
  const grants = [...header.matchAll(/^\/\/ @grant\s+(\S+)$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(grants, ["GM.xmlHttpRequest", "GM_getValue", "GM_registerMenuCommand", "GM_setValue", "GM_xmlhttpRequest"]);
  assert.deepEqual([...header.matchAll(/^\/\/ @connect\s+(\S+)$/gm)].map((m) => m[1]), ["nobsdl.com"]);
  assert.match(header, /^\/\/ @noframes$/m);
  assert.match(header, /^\/\/ @version\s+2\.\d+\.\d+$/m);
  // Paid Supporter formats are disclosed as Greasy Fork requires.
  assert.match(header, /^\/\/ @antifeature\s+payment\s+\S/m);
  // Page-side network APIs are never used directly; only the GM transport.
  assert.doesNotMatch(source, /new XMLHttpRequest|\bfetch\s*\(|navigator\.sendBeacon/);
  assert.match(source, /url: NOBSDL_ORIGIN \+ path/);
  assert.match(source, /rel: "noopener noreferrer"/);
  assert.match(source, /referrerPolicy = "no-referrer"/);
  // DOM is built with textContent/attributes only (Trusted Types safe).
  assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
});

test("metadata fits Greasy Fork's field limits in every locale", () => {
  // Greasy Fork rejects a sync when @name > 100 or @description > 500 chars
  // (seen live on 2.0.0). It counts characters (Ruby String#length in
  // Script::MAX_LENGTHS), so code points are what matter, emoji included.
  const source = readFileSync(SCRIPT, "utf8");
  const header = source.slice(0, source.indexOf("// ==/UserScript=="));
  const fields = [...header.matchAll(/^\/\/ @(name|description)(:\S+)?\s+(.*)$/gm)];
  // Greasy Fork lists a script for a language when it has a name in it:
  // English plus every interface language except ug and ckb.
  assert.equal(fields.length, 80, "expected 40 names and 40 descriptions");
  for (const [, key, locale = "", value] of fields) {
    const limit = key === "name" ? 100 : 500;
    assert.ok([...value].length <= limit, `@${key}${locale} is ${[...value].length} chars`);
  }
});

test("listing copy makes no unverified or forbidden claims", () => {
  const source = readFileSync(SCRIPT, "utf8");
  assert.doesNotMatch(source, /\bno ads\b|ad-free|without ads/i);
  assert.doesNotMatch(source, /no watermark|watermark-free|without watermark/i);
  assert.doesNotMatch(source, /free 4K|4K free|unlimited/i);
  for (const locale of ["ro", "es", "pt-BR", "fr", "de", "ru", "tr", "id", "ja", "zh-CN", "zh-TW", "nl", "cs", "th", "he", "pt"]) {
    assert.match(source, new RegExp(`^// @name:${locale}\\s+\\S`, "m"), locale);
    assert.match(source, new RegExp(`^// @description:${locale}\\s+\\S`, "m"), locale);
  }
});

const {normalizeChoices, downloadParams, progressView, safeFileUrl, safeStatusPath} = require(SCRIPT.pathname);

test("YouTube choices keep product tier and unlock only for an active Supporter", () => {
  const data = {
    youtube_video_choices: {
      free: [{choice_id: "yt:135:140", height: 480, size_mb: 26.9, tier: "free"}, {choice_id: "yt:299:140", height: 1080, size_mb: 214.5, tier: "free", fps: 60}],
      supporter: [{choice_id: "yt:401:251", height: 2160, size_mb: 900, tier: "supporter"}],
    },
    youtube_mp3_choices: [{choice_id: "yt3:128", bitrate_kbps: 128, size_mb: 7, tier: "free"}, {choice_id: "yt3:320", bitrate_kbps: 320, size_mb: 120, tier: "supporter"}],
  };
  const free = normalizeChoices(Object.assign({is_supporter: false}, data));
  assert.deepEqual(free.map((c) => [c.title, c.family, c.locked]), [
    ["480p", "video", false], ["1080p", "video", false], ["2160p", "video", true],
    ["128 kbps", "audio", false], ["320 kbps", "audio", true],
  ]);
  assert.equal(free[1].fps, 60);
  const paid = normalizeChoices(Object.assign({is_supporter: true}, data));
  assert.equal(paid.some((c) => c.locked), false);
  assert.equal(downloadParams(free[1], "https://www.youtube.com/watch?v=x"),
    "/download?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dx&format=mp4&async=1&yt_choice=yt%3A299%3A140");
  assert.match(downloadParams(free[3], "u"), /format=mp3&async=1&yt_choice=yt3%3A128$/);
});

test("other platforms map free/Supporter dictionaries and real MP3 bitrates", () => {
  const choices = normalizeChoices({
    is_supporter: false,
    video_formats: {"720p MP4": {format_id: "hd", quality_edge: 720, size_mb: 30}},
    supporter_video_formats: {"1080p MP4": {format_id: "fhd", height: 1080, size_mb: 600}},
    audio_formats: {a: {bitrate: 128, size_mb: 3, tier: "free"}, b: {bitrate: 192, size_mb: 4}, c: {bitrate: 320, size_mb: 120, tier: "supporter"}},
  });
  assert.deepEqual(choices.map((c) => [c.key, c.locked]), [["v:hd", false], ["v:fhd", true], ["a:128", false], ["a:320", true]]);
  assert.match(downloadParams(choices[0], "u"), /format=mp4&async=1&format_id=hd$/);
  assert.match(downloadParams(choices[2], "u"), /format=mp3&async=1&audio_bitrate=128$/);
});

test("progress text shows measured numbers only", () => {
  const MB = 1024 * 1024;
  assert.deepEqual(progressView("downloading", {downloaded_bytes: 50 * MB, total_bytes: 200 * MB, fraction: 0.25, speed_bps: 5 * MB, eta_seconds: 30}, 9, "YouTube", "mp4"),
    {mode: "measured", fraction: 0.25, text: "25% · 50.0 MB of 200 MB · 5.0 MB/s · ~30s left", step: 1});
  assert.equal(progressView("connecting", null, 1, "YouTube", "mp4").text, "Connecting to YouTube…");
  assert.equal(progressView("connecting", null, 4, "TikTok", "mp4").text, "Connecting to TikTok… 4s");
  assert.equal(progressView("queued", null, 0, "X", "mp4").mode, "waiting");
  const conv = progressView("converting", {fraction: 1, encode_fraction: 0.64}, 3, "YouTube", "mp3");
  assert.deepEqual([conv.mode, conv.fraction, conv.text, conv.step], ["measured", 0.64, "Converting to MP3… 64%", 2]);
  assert.equal(progressView("merging", {fraction: 1}, 1, "YouTube", "mp4").mode, "working");
  assert.equal(progressView("ready", null, 0, "YouTube", "mp4").step, 3);
});

test("only same-service file and status paths are ever followed", () => {
  assert.equal(safeFileUrl("/api/free-download/file/abcdef123456"), "https://nobsdl.com/api/free-download/file/abcdef123456");
  for (const bad of ["https://evil.example/x", "//evil.example/api/free-download/file/abcdef123456", "/api/free-download/file/../admin", "/d/token", ""]) {
    assert.equal(safeFileUrl(bad), null, bad);
  }
  assert.equal(safeStatusPath("/api/free-download/status/abcdef123456"), "/api/free-download/status/abcdef123456");
  assert.equal(safeStatusPath("https://evil.example/api/free-download/status/abcdef123456"), null);
});

const {feedPageFor, readDock} = require(SCRIPT.pathname);

test("2.2 feeds: the button may appear only on feed pages of feed-style platforms", () => {
  const feeds = [
    ["https://www.tiktok.com/foryou", "tiktok"], ["https://www.tiktok.com/", "tiktok"], ["https://www.tiktok.com/following", "tiktok"],
    ["https://x.com/home", "twitter"], ["https://x.com/NASA", "twitter"], ["https://www.reddit.com/r/videos/", "reddit"],
    ["https://bsky.app/", "bluesky"], ["https://9gag.com/hot", "9gag"], ["https://www.instagram.com/", "instagram"],
    ["https://www.facebook.com/", "facebook"], ["https://soundcloud.com/discover", "soundcloud"],
  ];
  for (const [href, platform] of feeds) {
    const feed = feedPageFor(href);
    assert.equal(feed?.platform, platform, href);
    assert.equal(feed.workflow, "feed", href);
    assert.equal(feed.feed, true, href);
  }
  assert.deepEqual(feedPageFor("https://soundcloud.com/discover").outputs, ["mp3"]);
  // A single media page keeps the URL-based flow; YouTube and grid-style sites
  // (opening a video changes the URL there) never use feed detection.
  for (const href of [
    "https://www.tiktok.com/@user/video/123456789", "https://x.com/u/status/1", "https://www.youtube.com/", "https://www.youtube.com/feed/subscriptions",
    "https://www.dailymotion.com/us", "https://www.twitch.tv/directory", "https://imgur.com/", "https://odysee.com/", "https://rutube.ru/",
    "https://ok.ru/video", "https://www.pinterest.com/", "https://vimeo.com/", "https://nottiktok.com/foryou", "https://example.com/",
  ]) assert.equal(feedPageFor(href), null, href);
});

test("button position: defaults clear mobile bottom bars and bad stored values are ignored", () => {
  assert.deepEqual(readDock("compact"), {side: "right", bottom: 96});
  assert.deepEqual(readDock("wide"), {side: "right", bottom: 16});
  try {
    globalThis.GM_getValue = () => ({compact: {side: "left", bottom: 240.6}, wide: {side: "top", bottom: 5}});
    assert.deepEqual(readDock("compact"), {side: "left", bottom: 241});
    assert.deepEqual(readDock("wide"), {side: "right", bottom: 16});
  } finally {
    delete globalThis.GM_getValue;
  }
});

test("site counts in the name and the listing match the platforms the script really serves", () => {
  // Distinct platforms behind the @match domains (youtu.be is YouTube, redd.it is Reddit...).
  const source = readFileSync(SCRIPT, "utf8");
  const header = source.slice(0, source.indexOf("// ==/UserScript=="));
  const domains = [...header.matchAll(/^\/\/ @match\s+\*:\/\/(?:\*\.)?([^/]+)\/\*$/gm)].map((m) => m[1]);
  const sample = {
    "youtube.com": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtu.be": "https://youtu.be/dQw4w9WgXcQ",
    "youtube-nocookie.com": "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "tiktok.com": "https://www.tiktok.com/@u/video/1",
    "instagram.com": "https://www.instagram.com/reel/ABC_123/", "facebook.com": "https://www.facebook.com/reel/123456",
    "reddit.com": "https://www.reddit.com/r/v/comments/abc123/t/", "redd.it": "https://redd.it/abc123",
    "x.com": "https://x.com/u/status/1", "twitter.com": "https://twitter.com/u/status/1",
    "soundcloud.com": "https://soundcloud.com/artist/track", "twitch.tv": "https://clips.twitch.tv/FaintLightGullWholeWheat",
    "dailymotion.com": "https://www.dailymotion.com/video/x5kesuj", "pinterest.com": "https://www.pinterest.com/pin/664281013778109217/",
    "bsky.app": "https://bsky.app/profile/bsky.app/post/3l3vgf77uco2g", "streamable.com": "https://streamable.com/dnd1",
    "imgur.com": "https://imgur.com/A61SaA1", "9gag.com": "https://9gag.com/gag/ae5Ag7B", "odysee.com": "https://odysee.com/@a:b/c:e",
    "rutube.ru": "https://rutube.ru/video/3eac3b4561676c17df9132a9a1e62e3e/", "ok.ru": "https://ok.ru/video/1484130554189",
    "bandcamp.com": "https://benprunty.bandcamp.com/track/lanius-battle", "mixcloud.com": "https://www.mixcloud.com/dholbach/cryptkeeper/",
    "bilibili.com": "https://www.bilibili.com/video/BV13x41117TL",
  };
  const platforms = new Set(domains.map((d) => page(sample[d]).platform));
  const name = header.match(/^\/\/ @name\s+(.*)$/m)[1];
  const named = name.match(/– (.*) & (\d+) more/);
  assert.ok(named, name);
  assert.equal(named[1].split(", ").length + Number(named[2]), platforms.size, name);
  const listing = readFileSync(new URL("GREASYFORK_LISTING.md", SCRIPT), "utf8");
  assert.equal(Number(listing.match(/\*\*(\d+) sites:\*\*/)[1]), platforms.size);
});

test("asks for a rating after the 3rd saved file, once more after the 15th after \"Not now\", and only locally", () => {
  const source = readFileSync(SCRIPT, "utf8");
  assert.match(source, /const LISTING_URL = "https:\/\/greasyfork\.org\/scripts\/597631";/);
  assert.match(source, /writeValue\("savedCount", saved\)/);
  // Before 2.7 either answer was stored as rateDismissed = true: that counts as "Not now".
  assert.match(source, /const rateState = readValue\("rateState", readValue\("rateDismissed", false\) === true \? "later" : "new"\);/);
  assert.match(source, /\(rateState === "new" && saved >= 3\) \|\| \(rateState === "later" && saved >= 15\)/);
  assert.match(source, /externalLink\(LISTING_URL \+ "\/feedback", t\("Rate it ★"\)\)/);
  assert.match(source, /rate\.addEventListener\("click", \(\) => answer\("done"\)\)/);
  assert.match(source, /onclick: \(\) => answer\(rateState === "new" \? "later" : "done"\)/);
  // No reward is offered and nothing about it is sent anywhere.
  assert.doesNotMatch(source, /rate[^\n]{0,80}(?:unlock|reward|bonus|free download)/i);
});

test("buttons on videos open the bare video, never a playlist or tracking link", () => {
  const {singleVideoUrl} = require(SCRIPT.pathname);
  assert.equal(singleVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijkl&index=3&pp=ygU"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(singleVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(singleVideoUrl("https://www.youtube.com/shorts/abcdEFGH123"), "https://www.youtube.com/shorts/abcdEFGH123");
  assert.equal(singleVideoUrl("https://www.youtube.com/playlist?list=PLabcdefghijkl"), null);
  assert.equal(singleVideoUrl("https://www.tiktok.com/@someone/video/7300000000000000000"), "https://www.tiktok.com/@someone/video/7300000000000000000");
  assert.equal(singleVideoUrl("https://www.youtube.com/"), null);
  assert.equal(singleVideoUrl("https://www.bilibili.com/video/BV1ocaW6rETo?track_id=abc&spm_id_from=333"), "https://www.bilibili.com/video/BV1ocaW6rETo");
  assert.equal(singleVideoUrl("https://www.bilibili.com/video/BV1bK411W797?p=22&vd_source=x"), "https://www.bilibili.com/video/BV1bK411W797?p=22");
});

test("2.6 panel language: complete translations, same placeholders, English fallback", () => {
  const mod = require(SCRIPT.pathname);
  const {UI_KEYS, UI_TEXT, t, setLocale, pickLocale} = mod;
  const source = readFileSync(SCRIPT, "utf8");
  // Every literal passed to t() in the code has a translation slot.
  const used = new Set([...source.matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]));
  for (const key of ["Queue", "Download", "Process", "Ready"]) used.add(key);   // the step labels go through t(label)
  for (const key of used) assert.ok(UI_KEYS.includes(key), "missing key: " + key);
  assert.equal(new Set(UI_KEYS).size, UI_KEYS.length, "duplicate keys");
  const holes = (text) => [...text.matchAll(/\{\d\}/g)].map((m) => m[0]).sort().join();
  for (const [locale, list] of Object.entries(UI_TEXT)) {
    assert.equal(list.length, UI_KEYS.length, locale);
    list.forEach((text, i) => {
      assert.ok(typeof text === "string" && text.trim(), locale + " #" + i);
      assert.equal(holes(text), holes(UI_KEYS[i]), locale + ": " + UI_KEYS[i]);
      // A note that runs into a link keeps its trailing space (CJK needs none).
      if (UI_KEYS[i].endsWith(" ") && !/^(?:zh|ja)/.test(locale)) assert.ok(text.endsWith(" "), locale + ": " + UI_KEYS[i]);
    });
  }
  assert.deepEqual(Object.keys(UI_TEXT).sort(), ["de", "es", "fr", "id", "it", "ja", "ko", "pl", "pt", "ru", "tr", "uk", "vi", "zh-CN", "zh-TW"]);
  assert.equal(pickLocale(["zh-TW", "en"]), "zh-TW");
  assert.equal(pickLocale(["zh-Hant-HK"]), "zh-TW");
  assert.equal(pickLocale(["zh"]), "zh-CN");
  assert.equal(pickLocale(["pt-BR"]), "pt");
  assert.equal(pickLocale(["ro-RO", "de-DE"]), "de");
  assert.equal(pickLocale(["en-GB", "fr"]), "en");
  assert.equal(pickLocale(["ro"]), "en");
  setLocale("ru");
  assert.equal(t("Connecting to {0}", "YouTube"), "Подключение к YouTube");
  assert.equal(t("{0} of {1}", "50.0 MB", "200 MB"), "50.0 MB из 200 MB");
  assert.equal(t("not a key"), "not a key");
  setLocale("xx");
  assert.equal(t("Download"), "Download");
  setLocale("en");
});

test("2.8.0 panel footer: quiet /apps link translated in all locales and hidden on iPhone/iPad", () => {
  const {isIosDevice, UI_KEYS, UI_TEXT, t, setLocale} = require(SCRIPT.pathname);
  const source = readFileSync(SCRIPT, "utf8");
  const header = source.slice(0, source.indexOf("// ==/UserScript=="));
  assert.match(header, /^\/\/ @version\s+2\.(?:8|9|1\d)\.\d+$/m);
  assert.match(source, /externalLink\(NOBSDL_ORIGIN \+ "\/apps", t\("Android & Windows app"\)\)/);
  assert.match(source, /isIosDevice\(\) \? null : externalLink\(NOBSDL_ORIGIN \+ "\/apps"/);
  assert.ok(UI_KEYS.includes("Android & Windows app"));
  for (const locale of Object.keys(UI_TEXT)) {
    setLocale(locale);
    assert.ok(t("Android & Windows app").trim().length > 0, locale);
  }
  setLocale("en");
  // Hidden on iPhone, iPad, iPod, and iPadOS desktop-mode Safari.
  assert.equal(isIosDevice({userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)"}), true);
  assert.equal(isIosDevice({userAgent: "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X)"}), true);
  assert.equal(isIosDevice({userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5}), true);
  // Shown on Android, Windows, macOS desktop, and Linux.
  assert.equal(isIosDevice({userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile", platform: "Linux armv8l", maxTouchPoints: 5}), false);
  assert.equal(isIosDevice({userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", platform: "Win32", maxTouchPoints: 10}), false);
  assert.equal(isIosDevice({userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0}), false);
  assert.equal(isIosDevice({userAgent: "Mozilla/5.0 (X11; Linux x86_64)", platform: "Linux x86_64", maxTouchPoints: 0}), false);
});

test("2.9.0 listing: every title leads with the rocket, names the 4 big sites and says it has no redirects in English", () => {
  const source = readFileSync(SCRIPT, "utf8");
  const header = source.slice(0, source.indexOf("// ==/UserScript=="));
  assert.match(header, /^\/\/ @name\s+🚀 Free Video & Music Downloader – .* ⚡ MP4\/MP3, No Redirects$/m);
  assert.match(header, /^\/\/ @description\s+⚡ Download videos & MP3 right on the page/m);
  const names = [...header.matchAll(/^\/\/ @name(?::\S+)?\s+(.*)$/gm)].map((m) => m[1]);
  assert.equal(names.length, 40);
  for (const name of names) {
    assert.ok(name.startsWith("🚀 ") && name.includes("⚡"), name);
    for (const site of ["YouTube", "TikTok", "Instagram", "X"]) assert.ok(name.includes(site), `${site}: ${name}`);
    assert.ok(name.includes("16"), name);
  }
  const descs = [...header.matchAll(/^\/\/ @description(?::\S+)?\s+(.*)$/gm)].map((m) => m[1]);
  for (const d of descs) assert.ok(d.startsWith("⚡"), d);
});

test("2.9.1: a 2xx answer that is not a JSON object is a retryable \"unexpected answer\", never an empty success", async () => {
  const {apiGet} = require(SCRIPT.pathname);
  const raw = (status, text) => {
    globalThis.GM_xmlhttpRequest = (opts) => setImmediate(() => opts.onload({status, responseText: text}));
  };
  try {
    for (const text of ["<html>Captive portal</html>", "", "null", "[]", "42", "\"ok\""]) {
      raw(200, text);
      await assert.rejects(() => apiGet("/api/video-info?url=x", 1000), (e) => e.retryable === true && e.status === 0 && /unexpected answer\. Try again\./.test(e.message), JSON.stringify(text));
    }
    // A real object still resolves; a non-2xx HTML page is still the server error it was.
    raw(200, "{}");
    assert.deepEqual(await apiGet("/api/video-info?url=x", 1000), {});
    raw(502, "<html>Bad gateway</html>");
    await assert.rejects(() => apiGet("/api/video-info?url=x", 1000), (e) => e.retryable === true && e.status === 502);
  } finally {
    delete globalThis.GM_xmlhttpRequest;
  }
});

test("2.9.1 progress while a job runs: phases and the fraction never go back; no progress clears what is stale", () => {
  const {mergeProgress} = require(SCRIPT.pathname);
  let state = mergeProgress("requesting", null, "queued", null);
  assert.deepEqual(state, {phase: "queued", progress: null});
  state = mergeProgress("queued", {queue_position: 2}, "queued", null);
  assert.deepEqual(state, {phase: "queued", progress: null});
  state = mergeProgress("queued", {queue_position: 2}, "connecting", null);
  assert.deepEqual(state, {phase: "connecting", progress: null});
  state = mergeProgress("downloading", {fraction: 0.5}, "downloading", {fraction: 0.4});
  assert.equal(state.progress.fraction, 0.5);
  state = mergeProgress("downloading", {fraction: 0.5}, "downloading", null);
  assert.deepEqual(state, {phase: "downloading", progress: {fraction: 0.5}});
  state = mergeProgress("downloading", {fraction: 0.5}, "queued", null);
  assert.equal(state.phase, "downloading");
});

test("2.9.1 redd.it: only redd.it short links and v.redd.it videos; image hosts get no button", () => {
  assert.equal(page("https://redd.it/abc123")?.platform, "reddit");
  assert.equal(page("https://v.redd.it/abc123")?.platform, "reddit");
  assert.equal(page("https://i.redd.it/abc123.jpg"), null);
  assert.equal(page("https://preview.redd.it/abc123.jpg?width=640"), null);
  assert.equal(page("https://redd.it/"), null);
});
