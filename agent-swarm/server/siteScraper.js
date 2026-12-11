const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const cheerio = require('cheerio');
const { generateSiteExcelFile } = require('./excelGenerator');

puppeteer.use(StealthPlugin());

const SITE_SCRAPER_STATE = {
  status: 'idle', // idle | running | completed | error | stopped
  progress: 0,
  targetUrl: '',
  keyword: '',
  logs: [],
  results: [],
  startTime: null,
  elapsedTime: 0,
  outputFile: null,
  error: null,
  shouldStop: false
};

function addLog(message, type = 'info') {
  const entry = {
    timestamp: new Date().toLocaleTimeString(),
    agentName: 'SiteScraper',
    message,
    type
  };
  SITE_SCRAPER_STATE.logs.push(entry);
  if (SITE_SCRAPER_STATE.logs.length > 500) {
    SITE_SCRAPER_STATE.logs.shift();
  }
  console.log(`[SiteScraper][${type.toUpperCase()}] ${message}`);
}

function normalizeUrl(rawUrl) {
  let trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = 'https://' + trimmed;
  }
  return new URL(trimmed).href;
}

function cleanProductUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    ['ov_redirect', 'ppt', 'ppn', 'ssid', 'iid', 'fm', 'otracker', 'otracker1', 'srno'].forEach(p => {
      u.searchParams.delete(p);
    });
    return u.href;
  } catch (_) {
    return rawUrl;
  }
}

function cleanSellerName(raw) {
  if (!raw) return '';
  return raw
    .replace(/\s+\d\.\d\s*★?.*$/i, '')
    .replace(/\d+(?:\.\d)?\s*★.*$/i, '')
    .replace(/\d+\s*(?:months?|years?)\s*with\s*flipkart.*$/i, '')
    .replace(/\|\s*Show all sellers.*$/i, '')
    .trim();
}

function splitRatingAndTenure(raw) {
  if (!raw) return { sellerRating: '', sellerTenure: '' };
  const cleaned = raw.replace(/\|\s*Show all sellers.*$/i, '').replace(/\s+/g, ' ').trim();
  const ratingMatch = cleaned.match(/\b(\d\.\d)\b/);
  const tenureMatch = cleaned.match(/(\d+\s*(?:months?|years?)\s*with\s*flipkart)/i);
  return {
    sellerRating: ratingMatch ? ratingMatch[1] : '',
    sellerTenure: tenureMatch ? tenureMatch[1].trim() : ''
  };
}

function parseJsonLdItems($, baseUrl, hostname) {
  const items = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const stack = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (stack.length > 0) {
        const node = stack.shift();
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node['@graph'])) {
          stack.push(...node['@graph']);
        }
        if (node['@type'] === 'ItemList' && Array.isArray(node.itemListElement)) {
          for (const elem of node.itemListElement) {
            if (elem && elem.item) stack.push(elem.item);
            else if (elem) stack.push(elem);
          }
          continue;
        }
        const t = Array.isArray(node['@type']) ? node['@type'].join(',') : (node['@type'] || '');
        if (/(Product|Offer)/i.test(t) && node.name) {
          const itemUrl = node.url ? new URL(node.url, baseUrl).href : baseUrl;
          const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const priceVal = offers && (offers.price || (offers.priceSpecification && offers.priceSpecification.price));
          const currency = (offers && offers.priceCurrency) || '';
          const price = priceVal ? `${currency ? currency + ' ' : ''}${priceVal}` : 'Not Listed';
          const sellerName = (offers && offers.seller && offers.seller.name) || (node.brand && (node.brand.name || node.brand)) || '';

          items.push({
            name: String(node.name).trim().substring(0, 160),
            price,
            sellerName: sellerName ? cleanSellerName(String(sellerName)) : '',
            website: itemUrl,
            source: hostname
          });
        }
      }
    } catch (_) {}
  });
  return items;
}

/**
 * Structural DOM extraction executed inside the live search results page.
 */
async function extractCardsFromLiveDom(page, hostname) {
  return await page.evaluate((host) => {
    const ignoreHrefRegex = /\/(login|signin|signup|register|cart|checkout|wishlist|account|help|support|privacy|terms|contact|about|faq|careers|seller)\b|^mailto:|^tel:|^javascript:|#/i;
    const priceRegex = /(?:₹|Rs\.?|\$|€|£)\s*[\d,]+(?:\.\d{1,2})?/i;

    const results = [];
    const seenUrls = new Set();
    const anchors = Array.from(document.querySelectorAll('a[href]'));

    for (const a of anchors) {
      const href = a.href || '';
      if (!href || !href.startsWith('http') || ignoreHrefRegex.test(href)) continue;

      const rect = a.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      let card = a;
      for (let depth = 0; depth < 3; depth++) {
        const parent = card.parentElement;
        if (!parent || parent === document.body) break;
        const pRect = parent.getBoundingClientRect();
        if (pRect.height > 750 || pRect.width > 1250) break;
        const imgsInParent = parent.querySelectorAll('img').length;
        if (imgsInParent > 3) break;
        card = parent;
        if (imgsInParent >= 1 && priceRegex.test(card.innerText || '')) break;
      }

      const cardText = (card.innerText || '').replace(/\s+/g, ' ').trim();
      if (!cardText || cardText.length < 8) continue;

      const hasImg = card.querySelectorAll('img').length >= 1;
      const priceMatch = cardText.match(priceRegex);
      if (!hasImg && !priceMatch) continue;
      if (!priceMatch && !/(\/p\/|\/dp\/|\/product|\/item|\/pd\/)/i.test(href)) continue;

      let dedupKey = href;
      try {
        const u = new URL(href);
        dedupKey = u.origin + u.pathname;
      } catch (_) {}
      if (seenUrls.has(dedupKey)) continue;

      let name = '';
      const titleEl = card.querySelector('a[title], [title]');
      if (titleEl && titleEl.getAttribute('title') && titleEl.getAttribute('title').trim().length >= 5) {
        name = titleEl.getAttribute('title').trim();
      }
      if (!name) {
        const heading = card.querySelector('h1, h2, h3, h4');
        if (heading && heading.innerText.trim().length >= 5) {
          name = heading.innerText.trim();
        }
      }
      if (!name) {
        const linkText = (a.innerText || '').replace(/\s+/g, ' ').trim();
        if (linkText.length >= 6 && !priceRegex.test(linkText)) {
          name = linkText;
        }
      }
      if (!name) {
        const img = card.querySelector('img[alt]');
        if (img && img.alt && img.alt.trim().length >= 6) {
          name = img.alt.trim();
        }
      }

      name = name.replace(/\s+/g, ' ').trim();
      if (!name || name.length < 4 || name.length > 180) continue;
      if (/^(view all|shop now|buy now|add to cart|see more|load more|next|previous|sponsored)$/i.test(name)) continue;

      seenUrls.add(dedupKey);
      const price = priceMatch ? priceMatch[0].replace(/\s+/g, '') : 'Not Listed';

      results.push({
        name,
        price,
        website: href,
        source: host
      });
    }

    return results;
  }, hostname);
}

/**
 * Opens an individual product detail page, extracts Seller Name + Rating/Tenure,
 * clicks the Seller block to open the Seller Modal, and extracts structured Seller fields:
 * productsSold, qualityScore, speedScore, productQuality, serviceQuality, aboutSeller.
 * Uses sellerModalCache so repeated sellers reuse already-fetched modal stats.
 */
async function extractSellerDetailsFromProductPage(detailPage, rawProductUrl, sellerModalCache) {
  const targetUrl = cleanProductUrl(rawProductUrl);

  try {
    const resp = await detailPage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => null);
    await detailPage.evaluate(() => window.scrollBy(0, 500)).catch(() => {});
    await detailPage.waitForFunction(
      () => document.body && /sold\s*by/i.test(document.body.innerText || ''),
      { timeout: 5500 }
    ).catch(() => {});
    await detailPage.evaluate(() => window.scrollBy(0, 400)).catch(() => {});
    await new Promise(r => setTimeout(r, 1200));

    const currentUrl = detailPage.url();
    const statusCode = resp ? resp.status() : 0;
    const title = await detailPage.title().catch(() => '');

    if (/\/login|\/signin|\/account\/login/i.test(currentUrl) || statusCode === 403 || statusCode === 429 || /just a moment|captcha|access denied/i.test(title)) {
      return { blocked: true, reason: `HTTP ${statusCode || 'redirect'} (${title || currentUrl})` };
    }

    const baseExtract = await detailPage.evaluate(() => {
      let sellerName = '';
      let sellerRatingTenure = '';

      try {
        const initState = window.__INITIAL_STATE__;
        if (initState) {
          const jsonStr = JSON.stringify(initState);
          const sellerMatch = jsonStr.match(/"sellerName"\s*:\s*"([^"]{2,80})"/);
          if (sellerMatch && sellerMatch[1]) sellerName = sellerMatch[1];
          const ratingMatch = jsonStr.match(/"sellerRating"\s*:\s*(\d(?:\.\d)?)/);
          if (ratingMatch && ratingMatch[1]) sellerRatingTenure = `${ratingMatch[1]}★`;
        }
      } catch (_) {}

      // Use live document.body (never a detached cloneNode, which loses CSS layout/newlines in innerText)
      const rawTextLen = document.body ? (document.body.innerText || '').trim().length : 0;

      if (!sellerName) {
        const sellerEl = document.querySelector('#sellerName, [id*="sellerName" i], [data-testid*="seller" i]');
        if (sellerEl && !sellerEl.closest('footer, [role="contentinfo"]')) {
          const rawSeller = (sellerEl.innerText || '').split('\n')[0].trim();
          if (rawSeller && rawSeller.length >= 2 && rawSeller.length <= 80) {
            sellerName = rawSeller;
          }
        }
      }

      if (!sellerName && document.body) {
        const allNodes = Array.from(document.body.querySelectorAll('span, div, p, a'));
        const soldNode = allNodes.find(el => {
          if (el.closest('footer, [role="contentinfo"]')) return false;
          if (el.children.length > 3) return false;
          const t = (el.innerText || '').trim();
          return /^Sold\s*by\b/i.test(t) && t.length < 120;
        });
        if (soldNode) {
          // Walk up up to 3 levels until container has text beyond just "Sold by"
          let container = soldNode;
          for (let up = 0; up < 3; up++) {
            const txt = (container.innerText || '').replace(/\s+/g, ' ').trim();
            if (txt.length > 12 && !/^Sold\s*by\s*:?$/i.test(txt)) break;
            if (!container.parentElement || container.parentElement === document.body) break;
            container = container.parentElement;
          }
          const blockText = (container.innerText || '').replace(/\s+/g, ' ').trim();
          const m = blockText.match(/Sold\s*by\s*:?\s*(.+?)(?=\s*\b\d\.\d\b|\s*\b\d+\s*(?:months?|years?)\s*with\s*flipkart|Show all sellers|and Fulfilled|$)/i);
          if (m && m[1]) {
            sellerName = m[1].trim();
          }
          const ratingLine = blockText.match(/((?:\d\.\d\s*★?\s*(?:•|\|)?\s*)?\d+\s*(?:years?|months?)\s*with\s*flipkart)/i);
          if (ratingLine && ratingLine[1]) {
            sellerRatingTenure = ratingLine[1].trim();
          }
        }
      }

      const cleanText = document.body ? (document.body.innerText || '') : '';
      const lines = cleanText.split('\n').map(l => l.trim()).filter(Boolean);

      if (!sellerName || !sellerRatingTenure) {
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const soldByInline = line.match(/^Sold\s*by\s*:?\s*(.+)$/i);
          if (soldByInline && soldByInline[1] && !/^sold\s*by$/i.test(soldByInline[1])) {
            const candidate = soldByInline[1].split(/\s+and\s+Fulfilled/i)[0].trim();
            if (!sellerName && candidate.length >= 2 && candidate.length <= 80 && !/^(select|view|show)/i.test(candidate)) {
              sellerName = candidate;
            }
            const next1 = lines[i + 1] || '';
            if (!sellerRatingTenure && /(\d\.\d|years?\s+with|months?\s+with|positive|ratings?)/i.test(next1)) {
              sellerRatingTenure = next1.replace(/\|\s*Show all sellers/i, '').trim();
            }
            break;
          }
          if (/^Sold\s*by\s*:?$/i.test(line) && lines[i + 1]) {
            if (!sellerName) sellerName = lines[i + 1].trim();
            if (!sellerRatingTenure && lines[i + 2] && /(\d\.\d|years?\s+with|months?\s+with|positive|ratings?)/i.test(lines[i + 2])) {
              sellerRatingTenure = lines[i + 2].replace(/\|\s*Show all sellers/i, '').trim();
            }
            break;
          }
        }
      }

      return { sellerName, sellerRatingTenure, rawTextLen };
    });

    const finalSellerName = cleanSellerName(baseExtract.sellerName);
    let modalStats = {
      sellerRatingTenure: baseExtract.sellerRatingTenure || '',
      productsSold: '',
      qualityScore: '',
      speedScore: '',
      productQuality: '',
      serviceQuality: '',
      aboutSeller: ''
    };

    // Check cache first before clicking Seller Modal
    const cacheKey = finalSellerName.toLowerCase();
    if (finalSellerName && sellerModalCache.has(cacheKey)) {
      const cached = sellerModalCache.get(cacheKey);
      modalStats = {
        ...cached,
        sellerRatingTenure: modalStats.sellerRatingTenure || cached.sellerRatingTenure
      };
    } else if (finalSellerName) {
      // Click the Seller block to open Seller Modal (reliable across both old and new Flipkart UIs)
      const clicked = await detailPage.evaluate((sName) => {
        const directEl = document.querySelector('#sellerName');
        if (directEl) {
          directEl.scrollIntoView({ behavior: 'instant', block: 'center' });
          directEl.click();
          return true;
        }
        const nodes = Array.from(document.querySelectorAll('span, a, div, button, p'));
        // Prefer the smallest leaf node containing sellerName or "Sold By <sellerName>"
        const target = nodes.find(el => {
          if (el.children.length > 4) return false;
          const t = (el.innerText || '').trim();
          return t === sName || t.startsWith(`Sold By ${sName}`) || t.startsWith(`Sold by ${sName}`);
        }) || nodes.find(el => {
          if (el.children.length > 6) return false;
          const t = (el.innerText || '').trim();
          return t.includes(sName) && /sold\s*by|years?\s*with|months?\s*with/i.test(t);
        });

        if (target) {
          target.scrollIntoView({ behavior: 'instant', block: 'center' });
          target.click();
          if (target.parentElement) target.parentElement.click();
          return true;
        }
        return false;
      }, finalSellerName).catch(() => false);

      if (clicked) {
        await detailPage.waitForFunction(
          () => document.body && /Product\s*Sold|Quality\s*Score|Speed\s*Score|About\s*Seller/i.test(document.body.innerText || ''),
          { timeout: 4500 }
        ).catch(() => {});
        await new Promise(r => setTimeout(r, 500));

        const extractedModal = await detailPage.evaluate(() => {
          const text = document.body ? document.body.innerText : '';
          const soldMatch = text.match(/([\d.]+[KMB]?\+?)\s*\n?\s*Product\s*Sold/i);
          const qualMatch = text.match(/(\d+%)\s*\n?\s*Quality\s*Score/i);
          const speedMatch = text.match(/(\d+%)\s*\n?\s*Speed\s*Score/i);
          const aboutMatch = text.match(/About\s*Seller\s*\n+([^\n]{2,140})/i);
          const prodQualMatch = text.match(/Product\s*Quality\s*\n?\s*(\d(?:\.\d)?\s*★?)/i);
          const servQualMatch = text.match(/Service\s*Quality\s*\n?\s*(\d(?:\.\d)?\s*★?)/i);
          const tenureMatch = text.match(/(\d(?:\.\d)?\s*★\s*•\s*\d+\s*(?:months?|years?)\s*with\s*flipkart)/i);

          return {
            sellerRatingTenure: tenureMatch ? tenureMatch[1].trim() : '',
            productsSold: soldMatch ? soldMatch[1].trim() : '',
            qualityScore: qualMatch ? qualMatch[1].trim() : '',
            speedScore: speedMatch ? speedMatch[1].trim() : '',
            productQuality: prodQualMatch ? prodQualMatch[1].trim() : '',
            serviceQuality: servQualMatch ? servQualMatch[1].trim() : '',
            aboutSeller: aboutMatch && !/^Overall\s*Ratings$/i.test(aboutMatch[1].trim()) ? aboutMatch[1].trim() : ''
          };
        }).catch(() => null);

        if (extractedModal) {
          modalStats = {
            sellerRatingTenure: extractedModal.sellerRatingTenure || modalStats.sellerRatingTenure,
            productsSold: extractedModal.productsSold,
            qualityScore: extractedModal.qualityScore,
            speedScore: extractedModal.speedScore,
            productQuality: extractedModal.productQuality,
            serviceQuality: extractedModal.serviceQuality,
            aboutSeller: extractedModal.aboutSeller
          };
          if (modalStats.productsSold || modalStats.qualityScore || modalStats.speedScore) {
            sellerModalCache.set(cacheKey, modalStats);
          }
        }
      }
    }

    const { sellerRating, sellerTenure } = splitRatingAndTenure(modalStats.sellerRatingTenure);

    return {
      blocked: false,
      diag: !finalSellerName ? `${title.slice(0, 40)} | len=${baseExtract.rawTextLen}` : '',
      sellerName: finalSellerName,
      sellerRating,
      sellerTenure,
      productsSold: modalStats.productsSold,
      qualityScore: modalStats.qualityScore,
      speedScore: modalStats.speedScore,
      productQuality: modalStats.productQuality,
      serviceQuality: modalStats.serviceQuality,
      aboutSeller: modalStats.aboutSeller
    };
  } catch (err) {
    return {
      blocked: false,
      diag: err.message,
      sellerName: '',
      sellerRating: '',
      sellerTenure: '',
      productsSold: '',
      qualityScore: '',
      speedScore: '',
      productQuality: '',
      serviceQuality: '',
      aboutSeller: ''
    };
  }
}

async function autoScrollPage(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      let totalHeight = 0;
      const distance = 500;
      const maxScroll = 3500;
      const timer = setInterval(() => {
        window.scrollBy(0, distance);
        totalHeight += distance;
        if (totalHeight >= document.body.scrollHeight || totalHeight >= maxScroll) {
          clearInterval(timer);
          window.scrollTo(0, 0);
          resolve();
        }
      }, 120);
    });
  }).catch(() => {});
}

async function tryKeywordSearch(page, baseUrl, keyword) {
  if (!keyword || !keyword.trim()) return;
  const kw = keyword.trim();

  try {
    const u = new URL(baseUrl);
    if (u.search.toLowerCase().includes(kw.toLowerCase())) {
      addLog(`URL already contains keyword "${kw}". Proceeding directly.`, 'info');
      return;
    }
  } catch (_) {}

  addLog(`Searching site for keyword: "${kw}"...`, 'info');

  const searchSelectors = [
    'input[type="search"]',
    'input[name="q"]',
    'input[name="s"]',
    'input[name="search"]',
    'input[name*="search" i]',
    'input[placeholder*="Search" i]',
    'input[aria-label*="Search" i]',
    'input[id*="search" i]'
  ];

  for (const sel of searchSelectors) {
    try {
      const input = await page.$(sel);
      if (!input) continue;
      const isVisible = await page.evaluate(el => {
        const style = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      }, input);
      if (!isVisible) continue;

      await input.click({ clickCount: 3 });
      await input.type(kw, { delay: 35 });
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {}),
        page.keyboard.press('Enter')
      ]);
      await new Promise(r => setTimeout(r, 3000));
      addLog(`Submitted search via "${sel}" -> ${page.url()}`, 'success');
      return;
    } catch (_) {}
  }

  try {
    const origin = new URL(baseUrl).origin;
    const candidateUrl = `${origin}/search?q=${encodeURIComponent(kw)}`;
    addLog(`No visible search box found. Trying ${candidateUrl}`, 'info');
    const resp = await page.goto(candidateUrl, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => null);
    if (resp && resp.status() < 400) {
      await new Promise(r => setTimeout(r, 2500));
      return;
    }
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
  } catch (_) {}
}

async function runSiteScrape({ url, keyword, maxPages = 1 }) {
  let browser = null;
  SITE_SCRAPER_STATE.status = 'running';
  SITE_SCRAPER_STATE.progress = 5;
  SITE_SCRAPER_STATE.targetUrl = url;
  SITE_SCRAPER_STATE.keyword = keyword;
  SITE_SCRAPER_STATE.logs = [];
  SITE_SCRAPER_STATE.results = [];
  SITE_SCRAPER_STATE.startTime = Date.now();
  SITE_SCRAPER_STATE.elapsedTime = 0;
  SITE_SCRAPER_STATE.outputFile = null;
  SITE_SCRAPER_STATE.error = null;
  SITE_SCRAPER_STATE.shouldStop = false;

  try {
    const normalizedUrl = normalizeUrl(url);
    const parsedTarget = new URL(normalizedUrl);
    const hostname = parsedTarget.hostname.replace(/^www\./, '');

    addLog(`Launching headless browser for ${normalizedUrl} (keyword: "${keyword || 'None'}")...`, 'info');

    browser = await puppeteer.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-blink-features=AutomationControlled'
      ]
    });

    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');
    await page.setViewport({ width: 1366, height: 850 });

    await page.goto(normalizedUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await new Promise(r => setTimeout(r, 2500));

    const pageTitle = await page.title().catch(() => '');
    if (/just a moment|attention required|verify you are human|captcha/i.test(pageTitle)) {
      throw new Error(`Target site (${hostname}) presented a CAPTCHA or anti-bot challenge ("${pageTitle}"). Stopping.`);
    }

    SITE_SCRAPER_STATE.progress = 12;

    if (keyword && keyword.trim()) {
      await tryKeywordSearch(page, normalizedUrl, keyword);
    }

    const collected = [];
    const seenKeys = new Set();
    const isAllPages = String(maxPages).toLowerCase() === 'all';
    const pagesLimit = isAllPages ? 25 : Math.max(1, Math.min(Number(maxPages) || 1, 25));

    for (let pageNum = 1; pageNum <= pagesLimit; pageNum++) {
      if (SITE_SCRAPER_STATE.shouldStop) {
        addLog('Stop requested by user. Finalizing collected results...', 'warning');
        break;
      }

      addLog(`Scraping search page ${pageNum}${isAllPages ? '' : ` of ${pagesLimit}`}: ${page.url()}`, 'info');
      await autoScrollPage(page);
      await new Promise(r => setTimeout(r, 1200));

      const html = await page.content();
      const $ = cheerio.load(html);
      const jsonLdItems = parseJsonLdItems($, page.url(), hostname);
      const domItems = await extractCardsFromLiveDom(page, hostname);

      const pageItems = [...jsonLdItems, ...domItems];
      let addedOnPage = 0;

      for (const item of pageItems) {
        let urlPathKey = item.website;
        try {
          const u = new URL(item.website);
          urlPathKey = u.origin + u.pathname;
        } catch (_) {}
        const key = `${item.name.toLowerCase().replace(/[^a-z0-9]/g, '')}|${urlPathKey}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        collected.push({
          ...item,
          sellerName: item.sellerName || '',
          sellerRating: '',
          sellerTenure: '',
          productsSold: '',
          qualityScore: '',
          speedScore: '',
          productQuality: '',
          serviceQuality: '',
          aboutSeller: ''
        });
        addedOnPage++;
      }

      addLog(`Page ${pageNum}: extracted ${addedOnPage} unique products.`, addedOnPage > 0 ? 'success' : 'warning');

      SITE_SCRAPER_STATE.results = collected.map((item, idx) => ({
        id: `site-${idx}`,
        ...item
      }));
      SITE_SCRAPER_STATE.progress = Math.min(40, 15 + Math.floor((pageNum / pagesLimit) * 25));

      if (addedOnPage === 0 && pageNum > 1) {
        addLog(`No new products found on page ${pageNum}; stopping pagination.`, 'info');
        break;
      }

      if (pageNum < pagesLimit) {
        const nextUrl = await page.evaluate(() => {
          const nextEl =
            document.querySelector('a[rel="next"]') ||
            document.querySelector('a[aria-label*="Next" i]') ||
            Array.from(document.querySelectorAll('a')).find(a => /^(next|›|»)$/i.test(a.textContent.trim()));
          return nextEl && nextEl.href ? nextEl.href : null;
        });

        if (nextUrl && nextUrl !== page.url()) {
          await page.goto(nextUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
          await new Promise(r => setTimeout(r, 2200));
        } else {
          addLog(`No further pagination link found after page ${pageNum}.`, 'info');
          break;
        }
      }
    }

    // Step 2: Deep scan product pages for Seller Name & Seller Modal stats
    if (collected.length > 0 && !SITE_SCRAPER_STATE.shouldStop) {
      addLog(`Deep-scanning ${collected.length} product pages for Retailer & Seller Modal details...`, 'info');
      const detailPage = await browser.newPage();
      await detailPage.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36');
      await detailPage.setExtraHTTPHeaders({ 'Referer': page.url() || normalizedUrl });
      await detailPage.setViewport({ width: 1366, height: 850 });

      const sellerModalCache = new Map();

      for (let i = 0; i < collected.length; i++) {
        if (SITE_SCRAPER_STATE.shouldStop) break;
        const item = collected[i];

        if (i > 0) {
          await new Promise(r => setTimeout(r, 1000 + Math.floor(Math.random() * 600)));
        }

        const info = await extractSellerDetailsFromProductPage(detailPage, item.website, sellerModalCache);
        if (info.blocked) {
          item.sellerName = `Blocked (${info.reason})`;
          addLog(`[${i + 1}/${collected.length}] Detail page blocked on ${hostname}: ${info.reason}`, 'warning');
          await new Promise(r => setTimeout(r, 2500));
          continue;
        }

        if (info.sellerName) item.sellerName = info.sellerName;
        if (info.sellerRating) item.sellerRating = info.sellerRating;
        if (info.sellerTenure) item.sellerTenure = info.sellerTenure;
        if (info.productsSold) item.productsSold = info.productsSold;
        if (info.qualityScore) item.qualityScore = info.qualityScore;
        if (info.speedScore) item.speedScore = info.speedScore;
        if (info.productQuality) item.productQuality = info.productQuality;
        if (info.serviceQuality) item.serviceQuality = info.serviceQuality;
        if (info.aboutSeller) item.aboutSeller = info.aboutSeller;

        addLog(
          `[${i + 1}/${collected.length}] ${item.name.slice(0, 30)}... -> Seller: ${item.sellerName || 'N/A'} | Sold: ${item.productsSold || '-'}${info.diag ? ` (${info.diag})` : ''}`,
          'info'
        );

        SITE_SCRAPER_STATE.results = collected.map((p, idx) => ({
          id: `site-${Date.now()}-${idx}`,
          ...p
        }));
        SITE_SCRAPER_STATE.progress = 40 + Math.floor(((i + 1) / collected.length) * 53);
      }

      await detailPage.close().catch(() => {});
    }

    const finalResults = collected.map((item, idx) => ({
      id: `site-${Date.now()}-${idx}`,
      name: item.name,
      price: item.price || 'Not Listed',
      sellerName: item.sellerName || '',
      sellerRating: item.sellerRating || '',
      sellerTenure: item.sellerTenure || '',
      productsSold: item.productsSold || '',
      qualityScore: item.qualityScore || '',
      speedScore: item.speedScore || '',
      productQuality: item.productQuality || '',
      serviceQuality: item.serviceQuality || '',
      aboutSeller: item.aboutSeller || '',
      website: cleanProductUrl(item.website) || normalizedUrl,
      source: item.source || hostname
    }));

    SITE_SCRAPER_STATE.results = finalResults;
    SITE_SCRAPER_STATE.progress = 95;

    if (finalResults.length === 0) {
      addLog(`No product/item cards could be extracted from ${hostname}.`, 'warning');
    } else {
      addLog(`Generating Excel report for ${finalResults.length} items...`, 'info');
      const excelPath = await generateSiteExcelFile(finalResults, normalizedUrl, keyword || 'all');
      SITE_SCRAPER_STATE.outputFile = excelPath;
      addLog(`Completed! ${finalResults.length} items saved to ${excelPath}`, 'success');
    }

    SITE_SCRAPER_STATE.progress = 100;
    SITE_SCRAPER_STATE.status = SITE_SCRAPER_STATE.shouldStop ? 'stopped' : 'completed';

  } catch (err) {
    SITE_SCRAPER_STATE.status = 'error';
    SITE_SCRAPER_STATE.error = err.message;
    addLog(`Scrape failed: ${err.message}`, 'error');
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

module.exports = {
  SITE_SCRAPER_STATE,
  runSiteScrape
};
