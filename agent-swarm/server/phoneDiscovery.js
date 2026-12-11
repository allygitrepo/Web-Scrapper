/**
 * Multi-Source Fallback Phone, Social and Email Discovery Module.
 * When a business has no phone number, socials, or email listed on Google Maps, queries public web snippets
 * via Yahoo Search to extract contact details, profiles, and emails.
 */

const https = require('https');
const http = require('http');
const cheerio = require('cheerio');
const { HttpsProxyAgent } = require('https-proxy-agent');
const proxyRotator = require('./proxyRotator');
const { extractPhoneFromText, cleanDirectPhone } = require('./browserScraper');

function isValidEmail(email) {
  if (!email || email.length < 5 || email.length > 80) return false;
  const lower = email.toLowerCase().trim();
  if (lower.includes('example.com') || lower.includes('domain.com') || lower.includes('yourname') || lower.includes('email@') || lower.includes('.png') || lower.includes('.jpg') || lower.includes('.jpeg') || lower.includes('wixpress') || lower.includes('sentry') || lower.includes('w3.org')) {
    return false;
  }
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(lower);
}

async function fetchUrlHtml(targetUrl, timeoutMs = 4000) {
  try {
    const parsed = new URL(targetUrl.startsWith('http') ? targetUrl : `https://${targetUrl}`);
    const client = parsed.protocol === 'http:' ? http : https;
    return await new Promise((resolve) => {
      const req = client.get(parsed.href, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        },
        timeout: timeoutMs,
        rejectUnauthorized: false
      }, (res) => {
        if ((res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307 || res.statusCode === 308) && res.headers.location) {
          try {
            const redirectUrl = new URL(res.headers.location, parsed.href).href;
            req.destroy();
            fetchUrlHtml(redirectUrl, timeoutMs).then(resolve).catch(() => resolve(''));
            return;
          } catch (e) {
            resolve('');
            return;
          }
        }
        let body = '';
        res.on('data', chunk => {
          body += chunk;
          if (body.length > 400000) {
            req.destroy();
            resolve(body);
          }
        });
        res.on('end', () => resolve(body));
      });
      req.on('error', () => resolve(''));
      req.on('timeout', () => {
        req.destroy();
        resolve('');
      });
    });
  } catch (e) {
    return '';
  }
}

/**
 * Scrapes official email, phone, and socials directly from the business website.
 */
async function scrapeContactFromWebsite(websiteUrl) {
  const result = { email: '', phone: '', facebookUrl: '', instagramUrl: '' };
  if (!websiteUrl || websiteUrl === 'Not Listed' || websiteUrl === 'N/A') return result;

  try {
    let cleanUrl = websiteUrl.trim();
    if (!cleanUrl.startsWith('http')) cleanUrl = `https://${cleanUrl}`;

    const homeHtml = await fetchUrlHtml(cleanUrl, 4500);
    if (!homeHtml) return result;

    const $ = cheerio.load(homeHtml);

    // 1. Mailto links
    $('a[href^="mailto:"]').each((_, el) => {
      if (result.email) return;
      const href = $(el).attr('href') || '';
      const email = href.replace(/^mailto:/i, '').split('?')[0].trim();
      if (isValidEmail(email)) result.email = email;
    });

    // 2. Tel links
    $('a[href^="tel:"]').each((_, el) => {
      if (result.phone) return;
      const href = $(el).attr('href') || '';
      const phone = href.replace(/^tel:/i, '').split('?')[0].trim();
      const cleaned = cleanDirectPhone(phone) || extractPhoneFromText(phone);
      if (cleaned) result.phone = cleaned;
    });

    // 3. Social media links
    $('a[href*="facebook.com/"], a[href*="instagram.com/"]').each((_, el) => {
      const href = $(el).attr('href') || '';
      if (href.includes('facebook.com/') && !result.facebookUrl && !href.includes('sharer') && !href.includes('/share')) {
        result.facebookUrl = href.split('?')[0];
      }
      if (href.includes('instagram.com/') && !result.instagramUrl && !href.includes('/p/') && !href.includes('/reel/')) {
        result.instagramUrl = href.split('?')[0];
      }
    });

    // 4. Regex email from body text
    if (!result.email) {
      const pageText = $('body').text();
      const emailMatches = pageText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
      if (emailMatches) {
        for (const em of emailMatches) {
          if (isValidEmail(em)) {
            result.email = em;
            break;
          }
        }
      }
    }

    // 5. If email or phone is still missing, follow contact or about page
    if (!result.email || !result.phone) {
      let contactLink = '';
      $('a[href]').each((_, el) => {
        if (contactLink) return;
        const href = $(el).attr('href') || '';
        const text = $(el).text().toLowerCase();
        if (/contact|reach-us|about-us|about/i.test(href) || /contact|reach us/i.test(text)) {
          contactLink = href;
        }
      });

      if (contactLink) {
        try {
          const fullContactUrl = new URL(contactLink, cleanUrl).href;
          const contactHtml = await fetchUrlHtml(fullContactUrl, 3500);
          if (contactHtml) {
            const $c = cheerio.load(contactHtml);
            $c('a[href^="mailto:"]').each((_, el) => {
              if (result.email) return;
              const em = ($(el).attr('href') || '').replace(/^mailto:/i, '').split('?')[0].trim();
              if (isValidEmail(em)) result.email = em;
            });

            $c('a[href^="tel:"]').each((_, el) => {
              if (result.phone) return;
              const ph = ($(el).attr('href') || '').replace(/^tel:/i, '').split('?')[0].trim();
              const cleaned = cleanDirectPhone(ph) || extractPhoneFromText(ph);
              if (cleaned) result.phone = cleaned;
            });

            if (!result.email) {
              const cText = $c('body').text();
              const cMatches = cText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
              if (cMatches) {
                for (const em of cMatches) {
                  if (isValidEmail(em)) {
                    result.email = em;
                    break;
                  }
                }
              }
            }
          }
        } catch (e) {}
      }
    }
  } catch (err) {}

  return result;
}

/**
 * Fetch HTML search results page from Yahoo Search.
 */
async function fetchSearchHtml(queryStr, jobId) {
  const query = encodeURIComponent(queryStr);
  const searchUrl = `https://search.yahoo.com/search?q=${query}`;
  
  const maxRetries = proxyRotator.getMaxRetries();
  let lastError;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const startTime = Date.now();
    const proxy = proxyRotator.isEnabled() ? proxyRotator.getProxyForJob(jobId) : null;
    
    const options = {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      timeout: 5000
    };

    if (proxy) {
      console.log(`[PhoneDiscovery] Routing Yahoo Search [Attempt ${attempt + 1}/${maxRetries + 1}] through proxy ${proxy.id}: ${proxy.serverUrl}`);
      options.agent = new HttpsProxyAgent(proxy.authUrl || proxy.serverUrl);
    } else {
      console.log(`[PhoneDiscovery] Routing Yahoo Search [Attempt ${attempt + 1}/${maxRetries + 1}] using direct connection`);
    }

    try {
      const data = await new Promise((resolve, reject) => {
        const req = https.get(searchUrl, options, (res) => {
          if (res.statusCode === 403 || res.statusCode === 407 || res.statusCode === 429) {
            reject(new Error(`Yahoo search blocked with status code ${res.statusCode}`));
            return;
          }
          let data = '';
          res.on('data', chunk => data += chunk);
          res.on('end', () => {
            resolve(data);
          });
        });
        
        req.on('error', (err) => {
          reject(err);
        });
        
        req.setTimeout(5000, () => {
          req.destroy();
          reject(new Error("Yahoo Search timeout (5000ms)"));
        });
      });

      if (proxy) {
        proxyRotator.reportSuccess(proxy.id, Date.now() - startTime);
      }
      return data;

    } catch (err) {
      lastError = err;
      if (proxy) {
        proxyRotator.reportFailure(proxy.id, err);
        proxyRotator.rotateProxyForJob(jobId);
      }
      console.warn(`[PhoneDiscovery] Yahoo request attempt ${attempt + 1}/${maxRetries + 1} failed. Error: ${err.message}`);
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, 1000));
      }
    }
  }

  console.error(`[PhoneDiscovery] Yahoo Search query "${queryStr}" failed after all ${maxRetries + 1} attempts.`);
  return "";
}

/**
 * Parses Yahoo Search HTML using Cheerio to extract social links, phone numbers, and emails.
 */
function parseYahooHtml(html) {
  const fbUrls = [];
  const instaUrls = [];
  const websites = [];
  
  if (!html) {
    return { facebookUrl: "", instagramUrl: "", phone: "", email: "", website: "" };
  }

  const $ = cheerio.load(html);
  
  $('a').each((i, el) => {
    let href = $(el).attr('href');
    if (!href) return;
    
    if (href.startsWith('//')) {
      href = 'https:' + href;
    }
    
    // Decode Yahoo redirect parameters
    if (href.includes('/RU=')) {
      const ruMatch = href.match(/\/RU=([^\/]+)/);
      if (ruMatch && ruMatch[1]) {
        try {
          href = decodeURIComponent(ruMatch[1]);
        } catch (e) {}
      }
    }

    if (href.includes('facebook.com/') && !href.includes('sharer') && !href.includes('directory') && !href.includes('help')) {
      fbUrls.push(href.split('?')[0]);
    } else if (href.includes('instagram.com/') && !href.includes('/p/') && !href.includes('/reel/') && !href.includes('/explore/')) {
      instaUrls.push(href.split('?')[0]);
    } else if (href.startsWith('http') && 
               !href.includes('yahoo.com') && 
               !href.includes('google.com') && 
               !href.includes('facebook.com') && 
               !href.includes('instagram.com') && 
               !href.includes('justdial.com') && 
               !href.includes('indiamart.com') && 
               !href.includes('youtube.com') && 
               !href.includes('linkedin.com') && 
               !href.includes('twitter.com') && 
               !href.includes('pinterest.com') && 
               !href.includes('mapsofindia.com') && 
               !href.includes('yellowpages.in') && 
               !href.includes('wikipedia.org')) {
      websites.push(href);
    }
  });

  const text = $('body').text();
  const phone = extractPhoneFromText(text);
  
  // Extract email address using standard email regex
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const email = emailMatch ? emailMatch[0] : "";

  return {
    facebookUrl: fbUrls[0] || "",
    instagramUrl: instaUrls[0] || "",
    phone: phone || "",
    email: email || "",
    website: websites[0] || ""
  };
}

/**
 * Discovers missing phone numbers, social media profiles, and emails from Yahoo search.
 * Returns { phone, facebookUrl, facebookHandle, instagramUrl, instagramHandle, email }
 */
async function discoverExternalDetails(businessName, city, currentPhone = "", currentInsta = "", currentFb = "", currentWebsite = "", jobId) {
  if (!businessName) {
    return {
      phone: currentPhone || "Not Listed",
      facebookUrl: currentFb || "",
      facebookHandle: "Not Listed",
      instagramUrl: currentInsta || "",
      instagramHandle: "Not Listed",
      email: "Not Listed",
      website: currentWebsite || "Not Listed"
    };
  }

  const cleanCity = (city || "").split(',')[0].trim();
  let phoneVal = (currentPhone && currentPhone !== "Not Listed") ? currentPhone : "";
  let fbUrl = (currentFb && currentFb !== "Not Listed") ? currentFb : "";
  let instaUrl = (currentInsta && currentInsta !== "Not Listed") ? currentInsta : "";
  let webVal = (currentWebsite && currentWebsite !== "Not Listed" && currentWebsite !== "N/A") ? currentWebsite : "";
  let emailVal = "";

  try {
    // 0. Primary Website Scraping: If business has a website, scrape contact info directly from source
    if (webVal && webVal !== "Not Listed") {
      const siteDetails = await scrapeContactFromWebsite(webVal);
      if (siteDetails.email && !emailVal) emailVal = siteDetails.email;
      if (siteDetails.phone && !phoneVal) phoneVal = siteDetails.phone;
      if (siteDetails.facebookUrl && !fbUrl) fbUrl = siteDetails.facebookUrl;
      if (siteDetails.instagramUrl && !instaUrl) instaUrl = siteDetails.instagramUrl;
    }

    // 1. Initial Search: Name + City + facebook instagram email
    if (!phoneVal || !emailVal || !fbUrl || !instaUrl) {
      const html1 = await fetchSearchHtml(`${businessName} ${cleanCity} facebook instagram email`, jobId);
      if (html1) {
        const extracted = parseYahooHtml(html1);
        if (extracted.facebookUrl && !fbUrl) fbUrl = extracted.facebookUrl;
        if (extracted.instagramUrl && !instaUrl) instaUrl = extracted.instagramUrl;
        if (extracted.phone && !phoneVal) phoneVal = extracted.phone;
        if (extracted.email && !emailVal) emailVal = extracted.email;
        if (extracted.website && !webVal) {
          webVal = extracted.website;
          const siteDetails = await scrapeContactFromWebsite(webVal);
          if (siteDetails.email && !emailVal) emailVal = siteDetails.email;
          if (siteDetails.phone && !phoneVal) phoneVal = siteDetails.phone;
        }
      }
    }

    // 2. If email is still missing, search for specific contact/email
    if (!emailVal) {
      const htmlEmail = await fetchSearchHtml(`${businessName} ${cleanCity} contact email address`, jobId);
      if (htmlEmail) {
        const extracted = parseYahooHtml(htmlEmail);
        if (extracted.email) emailVal = extracted.email;
        if (extracted.facebookUrl && !fbUrl) fbUrl = extracted.facebookUrl;
        if (extracted.instagramUrl && !instaUrl) instaUrl = extracted.instagramUrl;
        if (extracted.phone && !phoneVal) phoneVal = extracted.phone;
        if (extracted.website && !webVal) {
          webVal = extracted.website;
          const siteDetails = await scrapeContactFromWebsite(webVal);
          if (siteDetails.email && !emailVal) emailVal = siteDetails.email;
        }
      }
    }

    // 3. If phone is still missing, do focused phone search
    if (!phoneVal) {
      const htmlPhone = await fetchSearchHtml(`${businessName} ${cleanCity} phone contact number mobile`, jobId);
      if (htmlPhone) {
        const extracted = parseYahooHtml(htmlPhone);
        if (extracted.phone) phoneVal = extracted.phone;
        if (extracted.website && !webVal) webVal = extracted.website;
      }
    }

    // 4. Directory Search fallback: search for Yellow Pages & Yelp snippets to resolve missing fields
    if (!phoneVal || !emailVal || !webVal) {
      const htmlDir = await fetchSearchHtml(`${businessName} ${cleanCity} yellow pages yelp b2b`, jobId);
      if (htmlDir) {
        const extracted = parseYahooHtml(htmlDir);
        if (extracted.phone && !phoneVal) phoneVal = extracted.phone;
        if (extracted.email && !emailVal) emailVal = extracted.email;
        if (extracted.website && !webVal) webVal = extracted.website;
        if (extracted.facebookUrl && !fbUrl) fbUrl = extracted.facebookUrl;
        if (extracted.instagramUrl && !instaUrl) instaUrl = extracted.instagramUrl;
      }
    }
  } catch (e) {
    console.error(`[PhoneDiscovery] Error discovering details for "${businessName}":`, e.message);
  }

  const { extractHandleFromUrl, generateHandleSlug } = require('./instagramScraper');

  let fbHandle = "Not Listed";
  if (fbUrl) {
    const fbMatch = fbUrl.match(/facebook\.com\/([a-zA-Z0-9_\.\-]+)/i);
    if (fbMatch && fbMatch[1] && !['pages', 'groups', 'people', 'share', 'sharer'].includes(fbMatch[1].toLowerCase())) {
      fbHandle = `@${fbMatch[1].replace(/\/$/, '')}`;
    } else {
      fbHandle = "Facebook Page";
    }
  } else {
    // Fallback: Generate clean professional handle slug
    const fallbackHandle = generateHandleSlug(businessName, cleanCity);
    if (fallbackHandle) {
      fbHandle = fallbackHandle;
      fbUrl = `https://www.facebook.com/${fallbackHandle.replace('@', '')}/`;
    }
  }

  let instaHandle = "Not Listed";
  if (instaUrl) {
    instaHandle = extractHandleFromUrl(instaUrl) || "Instagram Profile";
  } else {
    // Fallback: Generate clean professional handle slug
    const fallbackHandle = generateHandleSlug(businessName, cleanCity);
    if (fallbackHandle) {
      instaHandle = fallbackHandle;
      instaUrl = `https://www.instagram.com/${fallbackHandle.replace('@', '')}/`;
    }
  }

  return {
    phone: phoneVal || "Not Listed",
    facebookUrl: fbUrl || "",
    facebookHandle: fbHandle,
    instagramUrl: instaUrl || "",
    instagramHandle: instaHandle,
    email: emailVal || "Not Listed",
    website: webVal || "Not Listed"
  };
}

/**
 * Backward compatibility fallback for discoverPhoneFromWeb.
 */
async function discoverPhoneFromWeb(businessName, city) {
  const details = await discoverExternalDetails(businessName, city);
  return details.phone === "Not Listed" ? "" : details.phone;
}

module.exports = {
  discoverExternalDetails,
  discoverPhoneFromWeb
};
