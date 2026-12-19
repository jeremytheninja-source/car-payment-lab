/*
 * NomadikImport — read a dealer listing (link or pasted page text) and pull out
 * whatever price details it can find. Pure parsing lives in extractListing();
 * the network helpers only use fetch + AbortController.
 * Works in the browser (window.NomadikImport) and in Node (require("./import.js")).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.NomadikImport = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* ───────────────────────── text helpers ───────────────────────── */

  function decodeEntities(s) {
    return String(s)
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#0?39;|&#x27;|&apos;/gi, "'")
      .replace(/&#36;|&dollar;/gi, "$")
      .replace(/&#(\d+);/g, function (_, n) {
        const code = parseInt(n, 10);
        return code > 31 && code < 65536 ? String.fromCharCode(code) : " ";
      })
      .replace(/&#x([0-9a-f]+);/gi, function (_, n) {
        const code = parseInt(n, 16);
        return code > 31 && code < 65536 ? String.fromCharCode(code) : " ";
      });
  }

  function htmlToText(html) {
    let s = String(html || "");
    s = s.replace(/<script[\s\S]*?<\/script>/gi, " ");
    s = s.replace(/<style[\s\S]*?<\/style>/gi, " ");
    s = s.replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");
    s = s.replace(/<svg[\s\S]*?<\/svg>/gi, " ");
    s = s.replace(/<!--[\s\S]*?-->/g, " ");
    s = s.replace(/<(br|hr)\b[^>]*>/gi, "\n");
    s = s.replace(/<\/(p|div|li|tr|td|th|h[1-6]|section|article|span|option|label|dd|dt)>/gi, "\n");
    s = s.replace(/<[^>]+>/g, " ");
    s = decodeEntities(s);
    return tidyWhitespace(s);
  }

  /** Turn pasted page text (or markdown from a reader service) into plain lines. */
  function plainToText(raw) {
    let s = String(raw || "");
    s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, " "); // markdown images
    s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"); // markdown links -> label
    s = s.replace(/^#{1,6}\s*/gm, ""); // markdown headings
    s = s.replace(/[*_`>]+/g, " ");
    s = decodeEntities(s);
    return tidyWhitespace(s);
  }

  function tidyWhitespace(s) {
    return String(s)
      .replace(/\r/g, "")
      .replace(/[ \t\f\v\u00a0]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  /* ───────────────────────── name cleanup ───────────────────────── */

  function cleanName(s) {
    let t = String(s || "")
      .replace(/\s+/g, " ")
      .replace(/^[\s|•·\-–—]+|[\s|•·\-–—]+$/g, "")
      .trim();
    if (!t) return null;
    // "Certified Pre-Owned 2026 Kia Sorento … | Ancira Auto Group" -> left of the separator
    const parts = t.split(/\s+[|\-–—·]\s+/);
    if (parts.length > 1 && parts[0].length >= 12) t = parts[0];
    t = t.replace(/^(certified\s+)?(pre-?owned|used|new)\s+(?=(19|20)\d{2}\b)/i, "");
    t = t.replace(/\s+in\s+[A-Z][A-Za-z.'-]+(?:\s*,?\s*[A-Z]{2})?.*$/, ""); // drop "in San Antonio …"
    t = t.replace(/\s*(?:#|stock\s*#?|vin\b)\s*[A-Z0-9]{4,}\s*$/i, "");
    t = t.replace(/\s{2,}/g, " ").replace(/^[\s\-–—|·:]+|[\s\-–—|·:]+$/g, "");
    if (t.length > 60) t = t.slice(0, 60).replace(/\s+\S*$/, "");
    return t || null;
  }

  /* ───────────────────────── JSON-LD / meta ───────────────────────── */

  function toNum(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v !== "string") return null;
    const cleaned = v.replace(/[^0-9.]/g, "");
    if (!cleaned) return null;
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function walkLd(node, facts, depth) {
    if (!node || depth > 8) return;
    if (Array.isArray(node)) {
      node.forEach(function (n) { walkLd(n, facts, depth + 1); });
      return;
    }
    if (typeof node !== "object") return;

    const type = String(node["@type"] || "");
    if (/vehicle|car|product/i.test(type) && !facts.name && typeof node.name === "string") {
      facts.name = cleanName(node.name);
    }
    ["offers", "priceSpecification", "itemOffered", "mainEntity"].forEach(function (k) {
      if (node[k]) walkLd(node[k], facts, depth + 1);
    });

    Object.keys(node).forEach(function (k) {
      const v = node[k];
      if (v && typeof v === "object") {
        walkLd(v, facts, depth + 1);
        return;
      }
      if (typeof v !== "string" && typeof v !== "number") return;
      const num = toNum(v);
      if (num == null) return;
      if (/^(msrp|listprice|stickerprice|manufacturersuggestedretailprice)$/i.test(k)) {
        if (facts.msrp == null && num >= 500 && num <= 500000) facts.msrp = num;
      } else if (/^(price|saleprice|sellingprice|internetprice|offerprice|lowprice|priceafterdiscount)$/i.test(k)) {
        if (facts.selling == null && num >= 500 && num <= 500000) facts.selling = num;
      } else if (/^(rebate|rebates|manufacturerrebate|incentive|incentives)$/i.test(k)) {
        if (facts.rebate == null && num > 0 && num <= 30000) facts.rebate = num;
      } else if (/^(docfee|documentationfee)$/i.test(k)) {
        if (facts.docFee == null && num >= 0 && num <= 5000) facts.docFee = num;
      }
    });
  }

  function jsonLdFacts(html) {
    const facts = { name: null, msrp: null, selling: null, rebate: null, docFee: null };
    const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(html))) {
      const raw = m[1].trim().replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "");
      try {
        walkLd(JSON.parse(raw), facts, 0);
      } catch (e) {
        /* malformed JSON-LD block — ignore */
      }
    }
    // A few common meta tags that carry the price
    const priceMeta =
      /<meta[^>]+(?:itemprop|property)=["'](?:price|product:price:amount|og:price:amount)["'][^>]+content=["']([^"']+)["']/i.exec(html) ||
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:itemprop|property)=["'](?:price|product:price:amount|og:price:amount)["']/i.exec(html);
    if (priceMeta && facts.selling == null) {
      const n = toNum(priceMeta[1]);
      if (n != null && n >= 500 && n <= 500000) facts.selling = n;
    }
    return facts;
  }

  function metaTextOf(html) {
    const out = [];
    const re = /<meta\b[^>]*>/gi;
    let m;
    while ((m = re.exec(html))) {
      const tag = m[0];
      if (!/(?:property|name|itemprop)=["'](?:og:title|og:description|twitter:title|twitter:description|description|title)["']/i.test(tag)) continue;
      const c = /content=["']([^"']*)["']/i.exec(tag);
      if (c && c[1]) out.push(decodeEntities(c[1]));
    }
    return out.join("\n");
  }

  function nameFromHtml(html) {
    const cands = [];
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
    if (h1) cands.push(htmlToText(h1[1]));
    const og =
      /<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html) ||
      /<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:title["']/i.exec(html);
    if (og) cands.push(decodeEntities(og[1]));
    const tt = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    if (tt) cands.push(decodeEntities(tt[1]).replace(/\s+/g, " "));
    for (let i = 0; i < cands.length; i++) {
      const c = cleanName(cands[i]);
      if (c && c.length >= 3) return c;
    }
    return null;
  }

  function nameFromText(text) {
    const lines = text.split("\n");
    for (let i = 0; i < Math.min(lines.length, 6); i++) {
      const line = lines[i].trim();
      if (line.length < 8 || line.length > 140) continue;
      if (/\b(19|20)\d{2}\b/.test(line) && /[a-z]{3,}/i.test(line)) {
        const c = cleanName(line);
        if (c) return c;
      }
    }
    return null;
  }

  /* ───────────────────────── price scanning ───────────────────────── */

  // Order here only breaks ties; the nearest keyword before the dollar amount wins.
  const CATS = [
    ["ignore", /(?:monthly|per\s+month|\/\s*mo\b|a\s+month|weekly|lease|down\s+payment|due\s+at\s+signing|out[- ]the[- ]door|\botd\b|total\s+price|final\s+price|as\s+low\s+as|starting\s+at|total\s+of\s+payments|taxes\s+(?:and|&)\s+fees\s+included|estimated\s+payment|calc(?:ulated)?\s+payment)/gi],
    ["msrp", /(?:\bmsrp\b|sticker(?:\s+price)?|manufacturer'?s?\s+suggested\s+retail(?:\s+price)?|retail\s+price|list\s+price|base\s+price)/gi],
    ["docFee", /(?:doc(?:umentation)?\s*fee|dealer\s+fee|processing\s+fee|admin(?:istrative)?\s+fee|conveyance\s+fee|closing\s+fee)/gi],
    ["regFee", /(?:deputy\s+fee|title(?:\s*[,&+\/-]\s*|\s+and\s+|\s+)(?:license|registration|tag|fees?)\b|registration(?:\s+fee)?|license\s+fee|government(?:\s+\w+)?\s+fees?|state\s+fees?|temp(?:orary)?\s+(?:tag|plate)|inventory\s+tax)/gi],
    ["rebate", /(?:manufacturer'?s?\s+rebates?|customer\s+cash|bonus\s+cash|cash\s+back|cash\s+incentives?|incentives?|rebates?)/gi],
    ["discount", /(?:dealer\s+discount|discount|savings|you\s+save|price\s+reduction|markdown)/gi],
    ["addOns", /(?:dealer\s+add-?ons?|add-?ons?|accessories|installed\s+equipment|protection\s+package|appearance\s+package)/gi],
    ["tradeValue", /(?:trade[-\s]?in\s+(?:value|allowance|credit|offer|estimate)|trade\s+allowance)/gi],
    ["selling", /(?:selling\s+price|sale\s+price|internet\s+price|dealer'?s?\s+price|our\s+price|your\s+price|e-?price|asking\s+price|vehicle\s+price|cash\s+price|web\s+price|online\s+price)/gi],
    ["selling", /(?:\bprice\b|\bpriced\b)/gi]
  ];

  const RANGES = {
    msrp: [500, 500000],
    selling: [500, 500000],
    discount: [1, 100000],
    rebate: [1, 30000],
    docFee: [0, 5000],
    regFee: [0, 3000],
    addOns: [1, 50000],
    tradeValue: [1, 200000]
  };

  function classifyWindow(win) {
    let best = null;
    let bestEnd = -1;
    let bestLen = 0;
    for (let i = 0; i < CATS.length; i++) {
      const key = CATS[i][0];
      const re = CATS[i][1];
      re.lastIndex = 0;
      let m;
      let end = -1;
      let len = 0;
      while ((m = re.exec(win))) {
        end = m.index + m[0].length;
        len = m[0].length;
        if (m.index === re.lastIndex) re.lastIndex++;
      }
      if (end < 0) continue;
      if (end > bestEnd || (end === bestEnd && len > bestLen)) {
        best = key;
        bestEnd = end;
        bestLen = len;
      }
    }
    return best;
  }

  function scanPrices(text, out) {
    // Sales tax rate, if the page mentions one ("sales tax 8.25%" or "8.25% sales tax")
    const mTax =
      /(?:sales\s+)?tax(?:\s+rate)?[^%\n]{0,22}?(\d{1,2}(?:\.\d{1,3})?)\s*%/i.exec(text) ||
      /(\d{1,2}(?:\.\d{1,3})?)\s*%[^%\n]{0,14}?(?:sales\s+)?tax/i.exec(text);
    if (mTax) {
      const tr = parseFloat(mTax[1]);
      if (tr >= 0 && tr <= 15) out.taxRate = tr;
    }

    const re = /\$\s?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)/g;
    let m;
    while ((m = re.exec(text))) {
      const val = parseFloat(m[1].replace(/,/g, ""));
      if (!Number.isFinite(val) || val < 0) continue;
      const start = Math.max(0, m.index - 60);
      let win = text.slice(start, m.index);
      const nl = win.lastIndexOf("\n");
      if (nl > win.length - 40) win = win.slice(nl + 1); // stay on this line when possible
      const cat = classifyWindow(win);
      if (!cat || cat === "ignore") continue;
      const range = RANGES[cat];
      if (!range || val < range[0] || val > range[1]) continue;
      if (out[cat] == null) out[cat] = val;
    }

    // Fallback for pages that don't print dollar signs: "Price 27491"
    if (out.selling == null && out.msrp == null) {
      const plain = [
        ["msrp", /(?:msrp|sticker\s+price)[^0-9\n]{0,16}(\d{1,3}(?:,\d{3})+|\d{4,6})/i],
        ["selling", /(?:selling\s+price|sale\s+price|internet\s+price|asking\s+price|our\s+price|your\s+price|vehicle\s+price|\bprice\b)[^0-9\n:]{0,16}:?\s*(\d{1,3}(?:,\d{3})+|\d{4,6})/i],
        ["docFee", /(?:doc(?:umentation)?\s*fee|dealer\s+fee|processing\s+fee)[^0-9\n]{0,16}(\d{1,4})/i],
        ["rebate", /(?:rebate|incentive|customer\s+cash)[^0-9\n]{0,16}(\d{1,3}(?:,\d{3})+|\d{3,5})/i]
      ];
      plain.forEach(function (pair) {
        if (out[pair[0]] != null) return;
        const mm = pair[1].exec(text);
        if (!mm) return;
        const v = parseFloat(mm[1].replace(/,/g, ""));
        const range = RANGES[pair[0]];
        if (Number.isFinite(v) && range && v >= range[0] && v <= range[1]) out[pair[0]] = v;
      });
    }
  }

  function priceIncludesRebate(text) {
    return (
      /(?:price|pricing|selling\s+price|sale\s+price|internet\s+price)[^.\n]{0,30}?\b(?:includes?|including|after|reflects?|less)\b[^.\n]{0,30}?\b(?:rebates?|incentives?|customer\s+cash|bonus\s+cash)\b/i.test(text) ||
      /\b(?:includes?|after|less)\s+(?:a\s+|an\s+)?\$\s?[\d,]+\s+(?:in\s+)?(?:manufacturer'?s?\s+)?(?:rebates?|incentives?|customer\s+cash)\b/i.test(text)
    );
  }

  /* ───────────────────────── main parser ───────────────────────── */

  function extractListing(input) {
    const raw = String(input == null ? "" : input);
    const isHtml = /<[a-z!][\s\S]*>/i.test(raw);

    const result = {
      name: null,
      msrp: null,
      selling: null,
      rebate: null,
      addOns: null,
      docFee: null,
      regFee: null,
      tradeValue: null,
      taxRate: null,
      discount: null,
      found: [],
      notes: [],
    };

    const text = isHtml ? htmlToText(raw) : plainToText(raw);
    const facts = isHtml ? jsonLdFacts(raw) : null;

    // 1) structured data first (authoritative when present)
    if (facts) {
      ["name", "msrp", "selling", "rebate", "docFee"].forEach(function (k) {
        if (facts[k] != null) result[k] = facts[k];
      });
    }

    // 2) visible text fills whatever structured data didn't provide
    const meta = isHtml ? metaTextOf(raw) : "";
    const scanText = (meta ? meta + "\n" : "") + text;
    const fromText = {
      name: null,
      msrp: null,
      selling: null,
      rebate: null,
      addOns: null,
      docFee: null,
      regFee: null,
      tradeValue: null,
      taxRate: null,
      discount: null,
    };
    scanPrices(scanText, fromText);
    Object.keys(fromText).forEach(function (k) {
      if (result[k] == null && fromText[k] != null) result[k] = fromText[k];
    });

    if (!result.name) {
      const n = isHtml ? nameFromHtml(raw) : nameFromText(text);
      if (n) result.name = n;
    }

    // 3) fill in the gaps between related numbers
    if (result.selling == null && result.msrp != null && result.discount != null && result.msrp > result.discount) {
      result.selling = result.msrp - result.discount;
      result.notes.push("Selling price worked out from MSRP minus the " + result.discount + " discount.");
    }
    if (result.selling == null && result.msrp != null) {
      result.selling = result.msrp;
      result.notes.push("No selling price on the page — used the MSRP as the selling price.");
    }
    if (result.msrp == null && result.selling != null) {
      result.msrp = result.selling;
      result.notes.push("MSRP isn’t on the page — the selling price was copied into the sticker field.");
    }
    // Advertised price that already has the rebate baked in: add the rebate back so the
    // app's "price minus rebate" math lands on the advertised number (and tax stays right).
    if (result.selling != null && result.rebate != null && result.rebate > 0 && priceIncludesRebate(scanText)) {
      result.selling = result.selling + result.rebate;
      result.notes.push("The listing says its price includes rebates, so the rebate was added back into the selling price.");
    }

    result.found = ["name", "msrp", "selling", "rebate", "addOns", "docFee", "regFee", "tradeValue", "taxRate"].filter(function (k) {
      return result[k] != null;
    });
    if (result.msrp === result.selling && result.msrp != null && fromText.msrp == null && (facts == null || facts.msrp == null)) {
      // msrp == selling only because one was derived from the other — don't claim MSRP was found
      result.found = result.found.filter(function (k) { return k !== "msrp"; });
    }
    return result;
  }

  function scoreOf(data) {
    const priceKeys = ["msrp", "selling", "rebate", "addOns", "docFee", "regFee", "tradeValue"];
    let price = 0;
    priceKeys.forEach(function (k) { if (data[k] != null) price++; });
    let total = price + (data.name ? 1 : 0) + (data.taxRate != null ? 1 : 0);
    return { price: price, total: total };
  }

  /* ───────────────────────── URL helpers ───────────────────────── */

  function findUrl(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    const m = /https?:\/\/[^\s<>"']+/i.exec(s);
    if (m) return m[0].replace(/[),.;]+$/, "");
    if (s.indexOf("$") >= 0) return null; // looks like pasted page text, not a link
    const m2 = /(?:^|\s)((?:[a-z0-9-]+\.)+[a-z]{2,10}(?::\d+)?(?:\/[^\s]*)?)/i.exec(s);
    if (m2) {
      const cand = m2[1].replace(/[),.;]+$/, "");
      if (/\.[a-z]{2,10}(?:[/?#:]|$)/i.test(cand)) return "https://" + cand;
    }
    return null;
  }

  /* ───────────────────────── network fetch chain ───────────────────────── */

  // Plain-text digest of microlink's metadata JSON (title + description…). Sites that
  // block bots come back as a polite refusal, which becomes an empty string.
  function parseMicrolink(text) {
    try {
      const j = JSON.parse(text);
      if (!j || j.status !== "success" || !j.data) return "";
      const d = j.data;
      return [d.title, d.description, d.subtitle, d.publisher].filter(function (x) {
        return typeof x === "string" && x;
      }).join("\n");
    } catch (e) {
      return "";
    }
  }

  function parseAllOriginsGet(text) {
    try {
      const j = JSON.parse(text);
      return j && typeof j.contents === "string" ? j.contents : "";
    } catch (e) {
      return "";
    }
  }

  // Every route here sends `Access-Control-Allow-Origin: *` (or is same-origin), so a
  // static page can actually read the response. Ordered into two waves by importFromUrl().
  function routeList() {
    return [
      { name: "direct", make: function (u) { return u; } },
      { name: "microlink", make: function (u) { return "https://api.microlink.io/?url=" + encodeURIComponent(u); }, parse: parseMicrolink },
      { name: "allorigins", make: function (u) { return "https://api.allorigins.win/raw?url=" + encodeURIComponent(u); } },
      { name: "allorigins-get", make: function (u) { return "https://api.allorigins.win/get?url=" + encodeURIComponent(u); }, parse: parseAllOriginsGet },
      { name: "codetabs", make: function (u) { return "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u); } },
      { name: "corsproxy", make: function (u) { return "https://corsproxy.io/?url=" + encodeURIComponent(u); } },
    ];
  }

  function fetchText(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (typeof fetch !== "function") {
        reject(new Error("fetch unavailable"));
        return;
      }
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
        reject(new Error("timeout"));
      }, timeoutMs);
      fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.text();
        })
        .then(function (text) {
          clearTimeout(timer);
          resolve(text);
        })
        .catch(function (e) {
          clearTimeout(timer);
          reject(e);
        });
    });
  }

  /**
   * Try several fetch routes (in two parallel waves) and return the best extraction.
   * Resolves { data, via, score } or rejects with err.code = "no-data" when every route
   * was blocked or carried no usable prices.
   */
  function importFromUrl(url, opts) {
    opts = opts || {};
    const timeoutMs = opts.timeoutMs || 9000;
    const routes = routeList();
    const waveOne = routes.slice(0, 3);
    const waveTwo = routes.slice(3);

    function wave(list) {
      if (!list.length) return Promise.resolve(null);
      return new Promise(function (resolve) {
        let pending = list.length;
        let best = null;
        let settled = false;
        function finish(res) {
          if (!settled) {
            settled = true;
            resolve(res);
          }
        }
        list.forEach(function (route) {
          fetchText(route.make(url), timeoutMs)
            .then(function (text) {
              if (route.parse) text = route.parse(text);
              const data = extractListing(text);
              const score = scoreOf(data);
              if (!best || score.total > best.score.total) best = { data: data, via: route.name, score: score };
              pending--;
              if (score.price >= 2) finish(best);
              else if (pending === 0) finish(best);
            })
            .catch(function () {
              pending--;
              if (pending === 0) finish(best);
            });
        });
      });
    }

    return wave(waveOne)
      .then(function (first) {
        if (first && first.score.price >= 2) return first;
        return wave(waveTwo).then(function (second) {
          if (second && (!first || second.score.total > first.score.total)) return second;
          return first;
        });
      })
      .then(function (res) {
        // A title alone isn't useful — require at least one actual price figure.
        if (!res || !res.score || res.score.price === 0) {
          const err = new Error("no-data");
          err.code = "no-data";
          throw err;
        }
        return res;
      });
  }

  return {
    extractListing: extractListing,
    scoreOf: scoreOf,
    findUrl: findUrl,
    cleanName: cleanName,
    htmlToText: htmlToText,
    plainToText: plainToText,
    importFromUrl: importFromUrl,
  };
});
