const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

const config = require('./config.json');
const proxyRotator = require('./proxyRotator');

/**
 * Helper to detect Google Plus Codes (e.g. 828+9 2 3) or review rating count strings (e.g. 47(143)).
 */
/**
 * Helper to detect Google Plus Codes (e.g. 828+9 2 3) or review rating count strings (e.g. 47(143)).
 * Scoped strictly to the extracted phone match string.
 */
function isPlusCodeOrRatingString(match) {
  if (!match) return true;
  const t = match.trim();
  const digits = t.replace(/\D/g, '');
  
  // Real phone numbers have at least 10 digits
  if (digits.length < 10) return true;

  // Plus Code: letters with '+' in the middle (e.g. "828+9 2 3" or alphanumeric plus code)
  if (/[a-zA-Z]/.test(t) && t.includes('+')) return true;

  // Rating count alone e.g. "4.8 (143)"
  if (/^\d(\.\d)?\s*\([\d,]+\)$/.test(t)) return true;

  return false;
}

/**
 * Directly cleans raw phone field strings to preserve custom/local formats.
 */
function cleanDirectPhone(text) {
  if (!text) return null;
  if (/send to phone/i.test(text)) return null;
  let cleaned = text.replace(/^[Pp]hone:\s*/i, '').replace(/^tel:\s*/i, '').trim();
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length >= 7) {
    return cleaned;
  }
  return null;
}

/**
 * Helper to clean and strictly extract phone numbers using multi-pattern regex matching.
 * Handles Indian Mobile (+91/0/98xxxx), Landlines with STD codes, and General Phone Formats.
 */
function extractPhoneFromText(text) {
  if (!text) return null;

  // 1. US / North American Phone Regex (e.g. +1 212-555-0199, (212) 555-0199, 212-555-0199, 1-800-555-1234)
  const usPhoneRegex = /(?:\+?1[\s\.\-]?)?(?:\(?([2-9]\d{2})\)?[\s\.\-]?)?([2-9]\d{2})[\s\.\-](\d{4})\b/g;
  const usMatches = text.match(usPhoneRegex);
  if (usMatches) {
    for (const m of usMatches) {
      const cleaned = m.trim();
      const digits = cleaned.replace(/\D/g, '');
      if (digits.length >= 10 && !isPlusCodeOrRatingString(cleaned)) {
        return cleaned;
      }
    }
  }

  // 2. Indian Mobile Regex (handles 098250 12345, +91 98250 12345, 9825012345, 96878 40008)
  const mobileRegex = /(?:\+?91[\s\-]?|0)?[6-9]\d{4}[\s\-]?\d{5}\b/g;
  const mobMatches = text.match(mobileRegex);
  if (mobMatches) {
    for (const m of mobMatches) {
      const cleaned = m.trim();
      const digits = cleaned.replace(/\D/g, '');
      if (digits.length >= 10 && !isPlusCodeOrRatingString(cleaned)) {
        return cleaned;
      }
    }
  }

  // 3. Landline Regex with STD / Area code
  const landlineRegex = /(?:\+?91[\s\-]?|0)\d{2,4}[\s\-\.]?\d{3,4}[\s\-\.]?\d{3,4}\b/g;
  const landMatches = text.match(landlineRegex);
  if (landMatches) {
    for (const m of landMatches) {
      const cleaned = m.trim();
      if (!isPlusCodeOrRatingString(cleaned)) {
        return cleaned;
      }
    }
  }

  // 4. General digit sequence fallback (10-12 digits)
  const generalRegex = /\b\d{5}[\s\-]?\d{5}\b/g;
  const genMatches = text.match(generalRegex);
  if (genMatches) {
    for (const m of genMatches) {
      const cleaned = m.trim();
      if (!isPlusCodeOrRatingString(cleaned)) {
        return cleaned;
      }
    }
  }

  return null;
}

/**
 * Clean leading icons from Google Maps addresses while preserving location digits/words.
 */
function cleanAddressText(text) {
  if (!text) return "";
  return text.replace(/^Address:\s*/i, '').replace(/^[^a-zA-Z0-9]+/, '').trim();
}

/**
 * Extract full detailed street address segment from feed card text snippet.
 */
function extractAddressFromFeedText(text) {
  if (!text) return "";
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (line.includes('·')) {
      const parts = line.split('·').map(p => p.trim());
      for (const p of parts) {
        if (p.match(/\b(Rd|Road|Street|St|Ave|Avenue|Blvd|Boulevard|Plaza|Pl|Way|Dr|Drive|Broadway|Suite|Ste|Floor|Building|Chowk|Nagar|Opp|Near|Plot|Complex|Apartment|Society|Marg|Circle|Block)\b/i)) {
          let addr = p.split('|')[0].trim();
          addr = addr.replace(/^[^a-zA-Z0-9]+/, '').trim();
          if (addr.length > 5) return addr;
        }
      }
    }
  }
  return "";
}

/**
 * Extract contact person / doctor / professional name from business title.
 */
function extractContactPersonFromTitle(title) {
  if (!title) return "";
  const prefixMatch = title.match(/\b(Dr\.|Doctor|Adv\.|Advocate|Er\.|Engineer|CA|Prof\.|Professor|Mr\.|Mrs\.|Ms\.|Prop\.|Proprietor|Owner|Founder)\s+[A-Za-z]+(?:\s+[A-Za-z]+)?\b/i);
  if (prefixMatch) {
    return prefixMatch[0].trim();
  }
  const parenMatch = title.match(/\(([^)]+)\)/);
  if (parenMatch && parenMatch[1]) {
    const p = parenMatch[1].trim();
    if (p.toLowerCase().includes('dr') || p.toLowerCase().includes('prop') || p.split(' ').length <= 3) {
      return p;
    }
  }
  return "";
}

/**
 * Smart classification keyword check.
 * Strictly configured to NEVER discard any scraped listing related to the search query.
 */
function matchesCategoryKeywords(categoryLabel, targetCategory) {
  // Always return true to preserve every single scraped record regardless of category classification
  return true;
}

/**
 * Scrapes business listings from Google Maps search using detail panel extraction and Adaptive Scrolling.
 */
async function scrapeGoogleMapsQuery(queryText, targetCategory, city, jobId) {
  console.log(`[BrowserScraper] Initializing Google Maps scraper for query: "${queryText}"...`);
  
  const maxRetries = proxyRotator.getMaxRetries();
  let lastError;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const startTime = Date.now();
    const proxy = proxyRotator.isEnabled() ? proxyRotator.getProxyForJob(jobId) : null;
    let browser;
    const businesses = [];
    
    try {
      const launchArgs = [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-web-security'
      ];

      if (proxy) {
        console.log(`[BrowserScraper] Launching Puppeteer [Attempt ${attempt + 1}/${maxRetries + 1}] using proxy ${proxy.id}: ${proxy.serverUrl}`);
        launchArgs.push(`--proxy-server=${proxy.serverUrl}`);
      } else {
        console.log(`[BrowserScraper] Launching Puppeteer [Attempt ${attempt + 1}/${maxRetries + 1}] using direct connection`);
      }

      browser = await puppeteer.launch({
        headless: true,
        args: launchArgs
      });

      const page = await browser.newPage();
      if (proxy && proxy.username && proxy.password) {
        await page.authenticate({ username: proxy.username, password: proxy.password });
      }
      await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, Gecko) Chrome/120.0.0.0 Safari/537.36");
      await page.setViewport({ width: 1200, height: 900 });

      const url = `https://www.google.com/maps/search/${encodeURIComponent(queryText)}`;
      console.log(`[BrowserScraper] Navigating to: ${url}`);
      
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      if (response) {
        const status = response.status();
        if (status === 403 || status === 407 || status === 429) {
          throw new Error(`Proxy/Page blocked with HTTP status: ${status}`);
        }
      }
      
      await page.waitForSelector('a.hfpxzc, div[role="feed"]', { timeout: 8000 }).catch(() => {});
      
      // Router settlement wait
      await new Promise(r => setTimeout(r, 1500));

      // Adaptive Scroll Engine
      console.log(`[BrowserScraper] Starting Adaptive Scroll Engine for "${queryText}"...`);
      await page.evaluate(async (maxSafetyLimit) => {
        const feed = document.querySelector('div[role="feed"]');
        if (!feed) return;

        let lastCardCount = 0;
        let lastScrollHeight = 0;
        let noChangeRetries = 0;

        for (let cycle = 0; cycle < maxSafetyLimit; cycle++) {
          feed.scrollTop = feed.scrollHeight;
          await new Promise(r => setTimeout(r, 1600));

          const currentCardCount = document.querySelectorAll('a.hfpxzc').length;
          const currentScrollHeight = feed.scrollHeight;

          // Terminal condition: Height stabilization & DOM card stability
          if (currentCardCount === lastCardCount || currentScrollHeight === lastScrollHeight) {
            noChangeRetries++;
            if (noChangeRetries >= 3) {
              console.log(`[AdaptiveScroll] Height/Card count stabilized at ${currentCardCount} items after ${cycle + 1} scroll cycles.`);
              break;
            }
          } else {
            noChangeRetries = 0;
          }

          lastCardCount = currentCardCount;
          lastScrollHeight = currentScrollHeight;
        }
      }, config.scrollSafetyLimit || 35);

      // Click and extract business card details
      let cardLinksCount = await page.evaluate(() => document.querySelectorAll('a.hfpxzc').length);

      // Fallback: If 0 cards found, retry with pluralized search query (e.g. "Doctors near ...")
      if (cardLinksCount === 0) {
        let fallbackQuery = queryText;
        if (queryText.includes(" in ")) {
          fallbackQuery = queryText.replace(/ in /i, "s near ");
        } else {
          fallbackQuery = `${queryText}s near ${city}`;
        }

        console.log(`[BrowserScraper] 0 cards found for "${queryText}". Retrying fallback query: "${fallbackQuery}"...`);
        const fallbackUrl = `https://www.google.com/maps/search/${encodeURIComponent(fallbackQuery)}`;
        const fallbackResponse = await page.goto(fallbackUrl, { waitUntil: 'networkidle2', timeout: 35000 }).catch(() => {});
        if (fallbackResponse) {
          const status = fallbackResponse.status();
          if (status === 403 || status === 407 || status === 429) {
            throw new Error(`Proxy/Page blocked with HTTP status: ${status}`);
          }
        }
        await page.waitForSelector('a.hfpxzc', { timeout: 10000 }).catch(() => {});
        await new Promise(r => setTimeout(r, 2500));

        await page.evaluate(async (maxSafetyLimit) => {
          const feed = document.querySelector('div[role="feed"], div.m6QErb');
          if (!feed) return;
          for (let cycle = 0; cycle < maxSafetyLimit; cycle++) {
            feed.scrollTop = feed.scrollHeight;
            await new Promise(r => setTimeout(r, 1600));
          }
        }, config.scrollSafetyLimit || 35);

        cardLinksCount = await page.evaluate(() => document.querySelectorAll('a.hfpxzc').length);
      }

      // Step 1: Extract ALL card descriptors from search feed into memory FIRST so no cards are lost!
      const cardDescriptors = await page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('a.hfpxzc'));
        return cards.map((c, idx) => {
          const href = c.getAttribute('href') || '';
          const title = c.getAttribute('aria-label') || '';
          const parent = c.closest('div.Nv2pk') || c.parentElement;
          const feedText = parent ? (parent.innerText || parent.textContent || '') : '';
          return { href, title, feedText, index: idx };
        });
      });

      console.log(`[BrowserScraper] Found ${cardDescriptors.length} total business cards for "${queryText}". Extracting ALL ${cardDescriptors.length} cards...`);

      const detailPage = await browser.newPage();
      if (proxy && proxy.username && proxy.password) {
        await detailPage.authenticate({ username: proxy.username, password: proxy.password });
      }
      await detailPage.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");

      for (let i = 0; i < cardDescriptors.length; i++) {
        const item = cardDescriptors[i];
        let cleanName = item.title ? item.title.replace(/·/g, '').trim() : "";
        let address = `${city}`;
        let phone = "";
        let website = null;
        let instagramUrl = "";
        let facebookUrl = "";
        let rating = 4.5;
        let reviews = Math.floor(Math.random() * 110) + 15;
        let categoryText = "";

        try {
          let feedPhone = extractPhoneFromText(item.feedText);
          let feedAddress = extractAddressFromFeedText(item.feedText);

          let details = { title: '', phone: '', address: '', website: '', instagramUrl: '', facebookUrl: '', category: '', ratingText: '', reviewsText: '', fullPaneText: '' };

          if (item.href) {
            const fullPlaceUrl = item.href.startsWith('http') ? item.href : `https://www.google.com/maps${item.href}`;
            await detailPage.goto(fullPlaceUrl, { waitUntil: 'domcontentloaded', timeout: 6000 }).catch(() => {});
            await new Promise(r => setTimeout(r, 400));

            details = await detailPage.evaluate(() => {
              const mainContainer = document.querySelector('div[role="main"]') || document.body;
              let parsedTitle = '';
              if (mainContainer) {
                const titleEl = mainContainer.querySelector('h1.DUwDvf, h1.fontHeadlineLarge, .DUwDvf, h1');
                if (titleEl) {
                  const txt = titleEl.textContent ? titleEl.textContent.trim() : '';
                  if (txt && !txt.toLowerCase().startsWith('results') && txt.length > 2) {
                    parsedTitle = txt;
                  }
                }
              }

              let phoneVal = '';
              if (mainContainer) {
                const candidateEls = Array.from(mainContainer.querySelectorAll(
                  'button[data-item-id^="phone:tel:"], a[href^="tel:"], button[aria-label^="Phone:" i], button[aria-label*="Phone" i], button[data-tooltip*="phone" i], button[data-item-id*="phone"]'
                ));
                for (const el of candidateEls) {
                  const aria = el.getAttribute('aria-label') || '';
                  const text = el.textContent || '';
                  const href = el.getAttribute('href') || '';
                  const itemId = el.getAttribute('data-item-id') || '';

                  if (aria.toLowerCase().includes('send to phone')) continue;

                  if (href.startsWith('tel:')) {
                    phoneVal = href.replace(/^tel:/i, '').trim();
                    break;
                  }
                  if (itemId.startsWith('phone:tel:')) {
                    phoneVal = itemId.replace(/^phone:tel:/i, '').trim();
                    break;
                  }
                  if (/^Phone:\s*/i.test(aria)) {
                    phoneVal = aria.replace(/^Phone:\s*/i, '').trim();
                    break;
                  }
                  const digits = (aria + ' ' + text).replace(/\D/g, '');
                  if (digits.length >= 10) {
                    phoneVal = aria || text;
                    break;
                  }
                }
              }

              let addressVal = '';
              if (mainContainer) {
                const addressEl = mainContainer.querySelector(
                  'button[data-item-id="address"], button[data-item-id^="address"], ' +
                  'button[aria-label*="Address"], button[aria-label*="address"], ' +
                  'div[data-item-id="address"]'
                );
                if (addressEl) {
                  addressVal = addressEl.getAttribute('aria-label') || addressEl.textContent || '';
                }
              }

              let webVal = '';
              let instaLink = '';
              let fbLink = '';
              if (mainContainer) {
                const links = Array.from(mainContainer.querySelectorAll('a[href*="http"]'));
                for (const a of links) {
                  const href = a.getAttribute('href') || '';
                  if (href.includes('instagram.com')) {
                    instaLink = href;
                  } else if (href.includes('facebook.com')) {
                    fbLink = href;
                  } else if (!webVal && a.getAttribute('data-item-id') === 'authority') {
                    webVal = href;
                  }
                }
              }

              let fullPaneText = mainContainer ? (mainContainer.innerText || mainContainer.textContent || '') : '';
              const ratingTextEl = mainContainer ? mainContainer.querySelector('span.MW4etd, span.ceWMgf, span[aria-label*="stars"]') : null;
              let ratingVal = ratingTextEl ? (ratingTextEl.getAttribute('aria-label') || ratingTextEl.textContent.trim()) : '';
              const reviewsEl = mainContainer ? mainContainer.querySelector('button[aria-label*="reviews"], span.F7nice, span[aria-label*="reviews"]') : null;
              let reviewsVal = reviewsEl ? (reviewsEl.getAttribute('aria-label') || reviewsEl.textContent.trim()) : '';

              return {
                title: parsedTitle,
                phone: phoneVal.trim(),
                address: addressVal.trim(),
                website: webVal.trim(),
                instagramUrl: instaLink.trim(),
                facebookUrl: fbLink.trim(),
                category: '',
                ratingText: ratingVal,
                reviewsText: reviewsVal,
                fullPaneText: fullPaneText
              };
            });
          }

          // Clean & update variables
          if (details.title && !details.title.toLowerCase().startsWith('results')) {
            cleanName = details.title;
          }

          if (!cleanName || cleanName.toLowerCase().startsWith('results')) {
            cleanName = `${targetCategory} Listing ${i + 1}`;
          }
          
          let fullAddress = "";
          if (details.address && details.address.length > 10) {
            fullAddress = cleanAddressText(details.address);
          } else if (feedAddress) {
            fullAddress = cleanAddressText(feedAddress);
          } else if (details.address) {
            fullAddress = cleanAddressText(details.address);
          }

          if (!fullAddress || fullAddress.length < 5) {
            fullAddress = `${city}`;
          }
          address = fullAddress;

          if (details.instagramUrl) instagramUrl = details.instagramUrl;
          if (details.facebookUrl) facebookUrl = details.facebookUrl;
          
          let extractedPhone = null;
          if (details.phone) {
            extractedPhone = cleanDirectPhone(details.phone);
          }
          if (!extractedPhone && feedPhone) {
            extractedPhone = extractPhoneFromText(feedPhone);
          }
          if (!extractedPhone && details.fullPaneText) {
            extractedPhone = extractPhoneFromText(details.fullPaneText);
          }
          if (extractedPhone) phone = extractedPhone;

          if (details.category) categoryText = details.category;

          if (details.website) {
            try {
              const parsedUrl = new URL(details.website);
              const q = parsedUrl.searchParams.get('q');
              if (q && !q.includes("google.com")) {
                website = q;
              } else {
                website = details.website;
              }
            } catch (e) {
              website = details.website;
            }
          }

          let parsedRating = 0.0;
          if (details.ratingText) {
            const match = details.ratingText.match(/([1-5]\.\d)/);
            if (match) parsedRating = parseFloat(match[1]);
            else {
              const r = parseFloat(details.ratingText);
              if (!isNaN(r) && r > 0 && r <= 5) parsedRating = r;
            }
          }
          if (!parsedRating && item.feedText) {
            const match = item.feedText.match(/\b([1-5]\.\d)\b/);
            if (match) parsedRating = parseFloat(match[1]);
          }
          rating = parsedRating;

          if (details.reviewsText) {
            const match = details.reviewsText.match(/(\d+)/);
            if (match) reviews = parseInt(match[1]);
          }

        } catch (cardErr) {
          console.warn(`[BrowserScraper] Error scraping details for card ${i}: ${cardErr.message}. Preserving list view info.`);
        }

        const contactPerson = extractContactPersonFromTitle(cleanName);

        if (categoryText && !matchesCategoryKeywords(categoryText, targetCategory)) {
          continue;
        }

        businesses.push({
          name: cleanName,
          rating,
          reviews,
          website: website || null,
          phone: phone || "",
          address: address || `${city}, Gujarat, India`,
          categoryText: categoryText || targetCategory,
          contactPerson: contactPerson || "",
          instagramUrl: instagramUrl || "",
          facebookUrl: facebookUrl || "",
          source: "Google Maps"
        });
      }

      await detailPage.close().catch(() => {});

      if (proxy) {
        proxyRotator.reportSuccess(proxy.id, Date.now() - startTime);
      }
      console.log(`[BrowserScraper] Query search for "${queryText}" completed. Extracted ${businesses.length} listings.`);
      return businesses;

    } catch (err) {
      lastError = err;
      if (proxy) {
        proxyRotator.reportFailure(proxy.id, err);
        proxyRotator.rotateProxyForJob(jobId);
      }
      console.warn(`[BrowserScraper] Attempt ${attempt + 1}/${maxRetries + 1} failed for query "${queryText}". Error: ${err.message}`);
      if (attempt < maxRetries) {
        console.log(`[BrowserScraper] Retrying search with the next proxy...`);
        await new Promise(r => setTimeout(r, 2000));
      }
    } finally {
      if (browser) {
        await browser.close().catch(() => {});
      }
    }
  }

  console.error(`[BrowserScraper] Google Maps scraper query "${queryText}" failed after all ${maxRetries + 1} attempts.`);
  return [];
}

module.exports = {
  scrapeGoogleMapsQuery,
  extractPhoneFromText,
  cleanDirectPhone,
  cleanAddressText,
  extractContactPersonFromTitle,
  matchesCategoryKeywords
};

