/// <reference path="./kino.d.ts" />
/**
 * DuJAV — Kino plugin v1.0.2
 * Author: Hotaru Yume / hotaruyume
 * Fuente: https://d.dujav.com
 * - Listados: data-video-id + /{section}/{slug}
 * - categories: adult (solo con control parental off)
 * - Resolve: GET /api/player/{slug} → /watch/t/{token} → embed
 *   · Uncen Leak → ibucket.org playlistUrl → uncenxcdn HLS
 *   · Otras → upload18 PLAYER_CONFIG.m3u8 → helvid.com HLS
 * - Cabeceras tipo iframe al pedir el embed (evita 403 en upload18)
 * - Filtra anuncios / previews
 * - Miniaturas 16:9
 */

const BASE = "https://d.dujav.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const HOME_ROW = 12;
const MAX_PAGE = 48;

const AD_HOST_RE =
  /\b(magsrv|pemsrv|exoclick|trafficjunky|juicyads|outbrain|taboola|statcounter|googlesyndication|doubleclick|popunder|clickunder|excavatenearbywand|ad[-_]?serve)\b/i;

const AD_TITLE_RE =
  /\b(sponsored|sponsor|advert|promo code|click here|buy now|discount|affiliate)\b/i;

const SECTIONS = [
  { id: "uncen-leak", title: "Uncen Leak", path: "/uncen-leak" },
  { id: "trending", title: "Trending", path: "/trending" },
  { id: "popular", title: "Popular", path: "/popular" },
  { id: "uncensored", title: "Uncensored", path: "/uncensored" },
  { id: "censored", title: "Censored / JAV", path: "/censored" },
  { id: "amateur", title: "Amateur", path: "/amateur" },
  { id: "chinese-av", title: "Chinese AV", path: "/chinese-av" },
  { id: "hd", title: "HD", path: "/topics/hd" },
  { id: "cosplay", title: "Cosplay", path: "/topics/cosplay" },
];

function log() {
  try {
    if (typeof kino !== "undefined" && kino.log) {
      kino.log.apply(kino, arguments);
    }
  } catch (e) {}
}

function hdr(extra) {
  var h = {
    "User-Agent": UA,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9,es;q=0.8",
    Referer: BASE + "/",
  };
  if (extra) {
    for (var k in extra) h[k] = extra[k];
  }
  return h;
}

/** Headers that make upload18 serve the player instead of 403 */
function embedHdr(ref) {
  return {
    "User-Agent": UA,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    Referer: ref || BASE + "/",
    "Sec-Fetch-Dest": "iframe",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "cross-site",
    "Upgrade-Insecure-Requests": "1",
  };
}

function strip(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x2F;/gi, "/")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function absUrl(u) {
  if (!u) return "";
  u = String(u).replace(/&amp;/g, "&").replace(/\\\//g, "/").trim();
  if (!u || u.indexOf("data:") === 0) return "";
  if (u.indexOf("//") === 0) return "https:" + u;
  if (u.indexOf("http") === 0) return u;
  if (u.charAt(0) === "/") return BASE + u;
  return BASE + "/" + u;
}

function isAdTitle(title) {
  return AD_TITLE_RE.test(title || "");
}

function isAllowedStreamUrl(url) {
  if (!url) return false;
  var u = String(url);
  if (AD_HOST_RE.test(u)) return false;
  if (/preview\.mp4|_preview|\/ads?\/|popunder|trailer/i.test(u)) return false;
  if (/\.m3u8(\?|$)/i.test(u) || /\/m\/[A-Za-z0-9+/=_-]+/i.test(u) || /\.mp4(\?|$)/i.test(u)) {
    if (
      /uncenxcdn|ibucket|upload18|helvid|dujav|cloudfront|akamaized|mushroomtrack/i.test(u)
    ) {
      return true;
    }
    if (!AD_HOST_RE.test(u)) return true;
  }
  return false;
}

function parseListing(html) {
  var items = [];
  var seen = {};
  if (!html) return items;

  var re =
    /<a[^>]*data-video-id=["'](\d+)["'][^>]*href=["'](\/([a-z0-9\-]+)\/([a-z0-9\-]+))["'][^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var id = m[1];
    var path = m[2];
    var section = m[3];
    var slug = m[4];
    var block = m[5] || "";
    if (/account|sort\//i.test(path)) continue;
    if (seen[id]) continue;
    seen[id] = true;

    var titleM =
      block.match(/dj-video-card-title[^>]*>([^<]+)/i) ||
      block.match(/alt=["']([^"']+)["']/i);
    var title = strip(titleM ? titleM[1] : slug.replace(/-/g, " "));
    if (!title || isAdTitle(title)) continue;

    var poster = "";
    var imgM = block.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (imgM) poster = absUrl(imgM[1]);
    if (poster && /placeholder|svg|data:image|1x1|pixel/i.test(poster)) poster = "";

    var dur = "";
    var durM =
      block.match(/bottom-2 right-2[^>]*>([0-9:]+)</i) ||
      block.match(/>(\d{1,2}:\d{2}(?::\d{2})?)<\/span>/);
    if (durM) dur = durM[1].trim();

    var item = {
      id: id,
      ref: section + "|" + slug + "|" + id,
      title: title.slice(0, 200),
      kind: "movie",
      poster: poster || undefined,
      adult: true,
      posterAspect: "16:9",
    };
    if (dur) item.duration = dur;
    items.push(item);
    if (items.length >= MAX_PAGE) break;
  }

  if (!items.length) {
    var re2 =
      /href=["'](\/([a-z0-9\-]+)\/([a-z0-9\-]+))["'][^>]*>[\s\S]{0,1500}?dj-video-card-title[^>]*>([^<]+)/gi;
    var m2;
    while ((m2 = re2.exec(html)) !== null) {
      var path2 = m2[1];
      var section2 = m2[2];
      var slug2 = m2[3];
      if (/account|sort\//i.test(path2)) continue;
      var key = section2 + "/" + slug2;
      if (seen[key]) continue;
      seen[key] = true;
      var title2 = strip(m2[4]);
      if (!title2 || isAdTitle(title2)) continue;
      items.push({
        id: slug2,
        ref: section2 + "|" + slug2,
        title: title2.slice(0, 200),
        kind: "movie",
        adult: true,
        posterAspect: "16:9",
      });
      if (items.length >= MAX_PAGE) break;
    }
  }

  return items;
}

function nextPageFromHtml(html, currentPath) {
  if (!html) return null;
  var path = String(currentPath || "");
  var curPage = 1;
  var pm = path.match(/[?&]page=(\d+)/i);
  if (pm) curPage = parseInt(pm[1], 10) || 1;

  var re = /href=["']([^"']*[?&]page=(\d+)[^"']*)["']/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var p = parseInt(m[2], 10);
    if (p === curPage + 1) {
      return absUrl(m[1].replace(/&amp;/g, "&"));
    }
  }

  if (curPage >= 1 && curPage < 500) {
    var base = path.split("?")[0] || "/uncen-leak";
    return absUrl(base + "?page=" + (curPage + 1));
  }
  return null;
}

async function fetchHtml(pathOrUrl) {
  var url = pathOrUrl.indexOf("http") === 0 ? pathOrUrl : BASE + pathOrUrl;
  var r = await kino.fetch(url, {
    headers: hdr(),
    cookies: true,
    timeoutMs: 18000,
  });
  if (!r.ok) throw new Error("dujav HTTP " + r.status);
  return await r.text();
}

async function fetchJson(pathOrUrl, ref) {
  var url = pathOrUrl.indexOf("http") === 0 ? pathOrUrl : BASE + pathOrUrl;
  var r = await kino.fetch(url, {
    headers: hdr({
      Accept: "application/json, text/plain, */*",
      Referer: ref || BASE + "/",
    }),
    cookies: true,
    timeoutMs: 15000,
  });
  if (!r.ok) throw new Error("dujav API HTTP " + r.status);
  return await r.json();
}

async function listPage(path) {
  var html = await fetchHtml(path);
  var items = parseListing(html);
  var next = nextPageFromHtml(html, path);
  return { items: items, next: next || undefined };
}

export async function search(query) {
  var q = strip((query && query.q) || "");
  if (!q) return [];
  var page = 1;
  if (query && query.cursor) {
    var n = parseInt(String(query.cursor), 10);
    if (n > 0) page = n;
  }
  var path = "/search?q=" + encodeURIComponent(q);
  if (page > 1) path += "&page=" + page;
  try {
    var result = await listPage(path);
    var nextPage = null;
    if (result.items && result.items.length >= 12 && page < 100) {
      nextPage = String(page + 1);
    }
    if (nextPage) return { items: result.items, next: nextPage };
    return result.items;
  } catch (e) {
    log("search failed", e && e.message);
    return [];
  }
}

export async function home() {
  var rows = [];
  for (var i = 0; i < SECTIONS.length; i++) {
    var sec = SECTIONS[i];
    try {
      var result = await listPage(sec.path);
      if (result.items && result.items.length) {
        rows.push({
          id: sec.id,
          title: sec.title,
          items: result.items.slice(0, HOME_ROW),
          ref: "list:" + sec.path,
        });
      }
    } catch (e) {
      log("home section", sec.id, e && e.message);
    }
  }
  return rows;
}

export async function browse(ref, cursor) {
  var path = "";
  var r = String(ref || "");
  if (r.indexOf("list:") === 0) {
    path = r.slice(5);
  } else if (r.charAt(0) === "/") {
    path = r;
  } else {
    path = "/uncen-leak";
  }

  if (cursor) {
    var c = String(cursor);
    if (c.indexOf("http") === 0) {
      path = c;
    } else if (c.charAt(0) === "/") {
      path = c;
    } else {
      var pageNum = parseInt(c, 10);
      if (pageNum > 1) {
        if (/[?&]page=\d+/i.test(path)) {
          path = path.replace(/([?&]page=)\d+/i, "$1" + pageNum);
        } else {
          path += (path.indexOf("?") >= 0 ? "&" : "?") + "page=" + pageNum;
        }
      }
    }
  }

  try {
    var result = await listPage(path);
    return {
      items: result.items || [],
      next: result.next || undefined,
    };
  } catch (e) {
    log("browse failed", e && e.message);
    return { items: [] };
  }
}

/**
 * Extract stream from embed HTML:
 * - ibucket: playlistUrl
 * - upload18: window.PLAYER_CONFIG.m3u8 (helvid)
 */
function extractStreamFromEmbed(html) {
  if (!html) return null;
  var sources = [];

  // upload18 PLAYER_CONFIG
  var cfgM =
    html.match(/window\.PLAYER_CONFIG\s*=\s*(\{[\s\S]*?\})\s*;/i) ||
    html.match(/PLAYER_CONFIG\s*=\s*(\{[\s\S]*?\})\s*;/i);
  if (cfgM) {
    try {
      var cfg = JSON.parse(cfgM[1]);
      if (cfg.m3u8) {
        var u = absUrl(cfg.m3u8);
        if (isAllowedStreamUrl(u)) {
          sources.push({ url: u, label: "HLS", score: 900, referer: "https://upload18.to/" });
        }
      }
      if (cfg.alternate720) {
        var u720 = absUrl(cfg.alternate720);
        if (isAllowedStreamUrl(u720)) {
          sources.push({ url: u720, label: "720p", score: 720, referer: "https://upload18.to/" });
        }
      }
    } catch (e) {
      log("PLAYER_CONFIG parse", e && e.message);
    }
  }

  // ibucket / JW playlistUrl
  var pl = html.match(/playlistUrl"\s*:\s*"([^"]+)"/i);
  if (pl) {
    var up = absUrl(pl[1]);
    if (isAllowedStreamUrl(up)) {
      sources.push({ url: up, label: "HLS", score: 850, referer: "https://ibucket.org/" });
    }
  }

  // loose m3u8 / mp4
  var m3 = html.match(/https?:\\?\/\\?\/[^"'\\\s]+(?:\.m3u8|helvid\.com\/m\/)[^"'\\\s]*/gi) || [];
  for (var i = 0; i < m3.length; i++) {
    var u2 = absUrl(m3[i]);
    if (!isAllowedStreamUrl(u2)) continue;
    sources.push({
      url: u2,
      label: "HLS",
      score: 700,
      referer: /helvid|upload18/i.test(u2) ? "https://upload18.to/" : "https://ibucket.org/",
    });
  }

  if (!sources.length) return null;
  sources.sort(function (a, b) {
    return b.score - a.score;
  });
  return sources[0];
}

async function tryBrowserCapture(embedUrl) {
  try {
    if (!kino.browser || typeof kino.browser.capture !== "function") return null;
    log("browser.capture", embedUrl.slice(0, 100));
    var page = await kino.browser.capture(embedUrl, {
      timeoutMs: 35000,
      waitMs: 6000,
      headers: embedHdr(BASE + "/"),
    });
    var html = (page && (page.html || page.body || page.text)) || "";
    var fromHtml = extractStreamFromEmbed(html);
    if (fromHtml) return fromHtml;

    var nets = (page && (page.urls || page.network || page.requests)) || [];
    for (var i = 0; i < nets.length; i++) {
      var nu = typeof nets[i] === "string" ? nets[i] : nets[i] && nets[i].url;
      if (nu && isAllowedStreamUrl(nu) && /(\.m3u8|helvid\.com\/m\/)/i.test(nu)) {
        return {
          url: absUrl(nu),
          label: "HLS",
          score: 850,
          referer: /helvid|upload18/i.test(nu) ? "https://upload18.to/" : BASE + "/",
        };
      }
    }
  } catch (e) {
    log("browser.capture fail", e && e.message);
  }
  return null;
}

/**
 * Resolve playable HLS.
 */
export async function resolve(ref) {
  var parts = String(ref || "").split("|");
  var section = (parts[0] || "").trim();
  var slug = (parts[1] || parts[0] || "").trim();
  var id = (parts[2] || "").trim();

  if (!slug) throw new Error("ref inválido");

  var watchSlug = slug;
  if (section && section !== slug && !/^\d+$/.test(section)) {
    try {
      var detailPath = "/" + section + "/" + slug;
      var detailHtml = await fetchHtml(detailPath);
      var ws = detailHtml.match(/\/watch\/([a-z0-9\-]+)/i);
      if (ws && ws[1]) watchSlug = ws[1];
      var slugRsc = detailHtml.match(/"slug":"([a-z0-9\-]+)"/);
      if (slugRsc && slugRsc[1]) watchSlug = slugRsc[1];
    } catch (e) {
      log("detail page", e && e.message);
    }
  }

  var tokenPath = null;
  try {
    var api = await fetchJson(
      "/api/player/" + encodeURIComponent(watchSlug),
      BASE + "/watch/" + watchSlug
    );
    if (api && api.url) tokenPath = String(api.url);
  } catch (e1) {
    if (watchSlug !== slug) {
      try {
        var api2 = await fetchJson("/api/player/" + encodeURIComponent(slug), BASE + "/");
        if (api2 && api2.url) tokenPath = String(api2.url);
      } catch (e2) {
        log("api player fail", e2 && e2.message);
      }
    } else {
      log("api player fail", e1 && e1.message);
    }
  }

  if (!tokenPath) throw new Error("Sin token de player");

  var tokenUrl = absUrl(tokenPath);
  var embedHtml = "";
  var embedFinal = tokenUrl;

  // Importante: cabeceras iframe — sin ellas upload18 responde 403
  try {
    var r = await kino.fetch(tokenUrl, {
      headers: embedHdr(BASE + "/watch/" + watchSlug),
      cookies: true,
      timeoutMs: 22000,
      redirect: "follow",
    });
    embedFinal = r.url || tokenUrl;
    if (r.ok) {
      embedHtml = await r.text();
      log("embed ok", embedFinal.slice(0, 80), "len", embedHtml.length);
    } else {
      log("token HTTP", r.status, embedFinal.slice(0, 100));
      // reintento con Accept más laxo
      var r2 = await kino.fetch(tokenUrl, {
        headers: hdr({
          Accept: "*/*",
          Referer: BASE + "/watch/" + watchSlug,
          "Sec-Fetch-Dest": "iframe",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Fetch-Site": "cross-site",
        }),
        cookies: true,
        timeoutMs: 20000,
        redirect: "follow",
      });
      embedFinal = r2.url || embedFinal;
      if (r2.ok) {
        embedHtml = await r2.text();
        log("embed retry ok", embedFinal.slice(0, 80));
      } else {
        log("token retry HTTP", r2.status);
      }
    }
  } catch (e) {
    log("token fetch", e && e.message);
  }

  var best = extractStreamFromEmbed(embedHtml);

  if (!best && embedFinal && /upload18|ibucket|helvid/i.test(embedFinal)) {
    best = await tryBrowserCapture(embedFinal);
  }
  if (!best) {
    best = await tryBrowserCapture(BASE + "/watch/" + watchSlug);
  }

  if (!best || !best.url) {
    throw new Error(
      "Sin stream reproducible. Si es Censored/Amateur y falla, prueba Uncen Leak."
    );
  }

  if (!isAllowedStreamUrl(best.url)) {
    throw new Error("Stream descartado (anuncio o host no permitido)");
  }

  var streamUrl = best.url;
  if (streamUrl.indexOf("//") === 0) streamUrl = "https:" + streamUrl;

  var isHelvid = /helvid\.com/i.test(streamUrl);
  var isHls = /\.m3u8/i.test(streamUrl) || /helvid\.com\/m\//i.test(streamUrl) || isHelvid;

  // helvid: sin Sec-Fetch-Mode:cors el playlist y los segmentos responden 403
  var referer = best.referer || "";
  if (isHelvid) {
    if (embedFinal && /upload18\.(to|org)\/play\//i.test(String(embedFinal))) {
      referer = embedFinal;
    } else if (embedFinal && /upload18/i.test(String(embedFinal))) {
      referer = embedFinal;
    } else {
      referer = "https://upload18.to/";
    }
  } else if (!referer) {
    referer = /uncenxcdn|ibucket/i.test(streamUrl)
      ? "https://ibucket.org/"
      : BASE + "/";
  }

  log(
    "resolve",
    watchSlug,
    isHls ? "HLS" : "MP4",
    streamUrl.slice(0, 100),
    "ref",
    String(referer).slice(0, 70)
  );

  var headers = {
    "User-Agent": UA,
    Accept: isHls
      ? "application/vnd.apple.mpegurl,application/x-mpegURL,*/*"
      : "*/*",
    Referer: referer,
  };

  if (isHelvid) {
    headers["Origin"] = "https://upload18.to";
    headers["Sec-Fetch-Dest"] = "empty";
    headers["Sec-Fetch-Mode"] = "cors";
    headers["Sec-Fetch-Site"] = "cross-site";
  } else if (/uncenxcdn|ibucket/i.test(streamUrl)) {
    headers["Origin"] = "https://ibucket.org";
  }

  var out = {
    url: streamUrl,
    type: isHls ? "hls" : "mp4",
    headers: headers,
  };
  if (isHls) {
    out.mimeType = "application/vnd.apple.mpegurl";
  }
  return out;
}
