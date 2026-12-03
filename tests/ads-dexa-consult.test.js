// /ads/dexa-consult/: the Facebook/Instagram landing page (Tom 2026-11-30).
// Reads the page the way a visitor and Meta's reviewer do (visible copy, the
// one offer, every booking link) and runs the real shared/ads-click-forward.js
// in a VM over the page's own booking links to prove a Facebook click's utm_*
// and fbclid reach the clinic booker.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const PAGE = readFileSync(new URL('../ads/dexa-consult/index.html', import.meta.url), 'utf8');
const FORWARD = readFileSync(new URL('../shared/ads-click-forward.js', import.meta.url), 'utf8');
const BOOKER = 'https://moonshot.moonshotehr.com/book/dexa-consult';
const FB_QUERY = '?utm_source=facebook&utm_medium=paid_social&utm_campaign=fb-dexa-consult-test&utm_content=v1&fbclid=TESTCLICK123';

const OFFER_PRICE = PAGE.match(/OFFER_PRICE\s*=\s*(\$\d+)/)[1];
const REGULAR_PRICE = PAGE.match(/REGULAR_PRICE\s*=\s*(\$\d+)/)[1];

const decode = (s) => s
    .replace(/&middot;/g, '·').replace(/&rsquo;/g, '’').replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&#8226;/g, '•').replace(/&#9733;/g, '★').replace(/&amp;/g, '&');
// What a visitor reads: body text with comments, scripts, styles and tags gone.
const body = PAGE.slice(PAGE.indexOf('<body'));
const visibleText = decode(body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,?])/g, '$1'));
const head = PAGE.slice(0, PAGE.indexOf('<body'));
const metaDescription = head.match(/<meta name="description" content="([^"]+)"/)[1];
const title = head.match(/<title>([^<]+)<\/title>/)[1];

// Every anchor on the page, as { id, href, text }.
const anchors = [...body.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    id: (m[1].match(/\bid="([^"]+)"/) || [])[1] || null,
    href: (m[1].match(/\bhref="([^"]+)"/) || [])[1],
    text: decode(m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()),
}));
const bookingLinks = anchors.filter((a) => /moonshotehr\.com\/book|moonshotclinic\.com\/book/.test(a.href));

function el(attrs) {
    const a = { ...attrs };
    return { getAttribute: (k) => (k in a ? a[k] : null), setAttribute: (k, v) => { a[k] = String(v); } };
}

function fakeStorage(seed = {}) {
    const m = new Map(Object.entries(seed));
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}

// Runs ads-click-forward.js against this page's booking links.
function landOnPage(search, storage = fakeStorage()) {
    const links = bookingLinks.map((l) => ({ id: l.id, node: el({ href: l.href }) }));
    const document = {
        readyState: 'complete',
        addEventListener: () => {},
        querySelectorAll: (sel) => {
            expect(sel).toBe('a[href*="moonshotehr.com/book"], a[href*="moonshotclinic.com/book"]');
            return links.map((l) => l.node);
        },
    };
    const window = { location: { search, pathname: '/ads/dexa-consult/' } };
    vm.runInContext(FORWARD, vm.createContext({ window, document, localStorage: storage, URL, URLSearchParams, Date, JSON }));
    return { hrefs: Object.fromEntries(links.map((l) => [l.id, l.node.getAttribute('href')])), storage };
}

describe('/ads/dexa-consult/ offer and copy', () => {
    it('declares one offer at the top of the file: $99, regularly $150, one booker', () => {
        expect(OFFER_PRICE).toBe('$99');
        expect(REGULAR_PRICE).toBe('$150');
        expect(PAGE).toContain(`BOOKER        = ${BOOKER}`);
    });

    it('every marked price and every button matches the declared offer price', () => {
        const offer = [...PAGE.matchAll(/data-offer-price>([^<]+)</g)].map((m) => m[1]);
        expect(offer.length).toBeGreaterThanOrEqual(6);
        expect(new Set(offer)).toEqual(new Set([OFFER_PRICE]));
        const regular = [...PAGE.matchAll(/data-regular-price>([^<]+)</g)].map((m) => m[1]);
        expect(regular.length).toBeGreaterThanOrEqual(1);
        expect(new Set(regular)).toEqual(new Set([REGULAR_PRICE]));
        expect(metaDescription).toContain(OFFER_PRICE);
        expect(title).toContain(OFFER_PRICE);
        // No stray dollar amount in the copy besides the offer, the regular
        // price and the membership floor stated in the FAQ.
        const amounts = new Set(visibleText.match(/\$\d[\d,]*/g));
        expect([...amounts].sort()).toEqual([REGULAR_PRICE, '$235', OFFER_PRICE].sort());
    });

    it('says the offer price is for new patients only, at the hero, in the FAQ and at the final CTA (Tom 2026-11-30)', () => {
        expect(PAGE).toMatch(/OFFER_PRICE[^\n]*\n[^\n]*NEW PATIENTS ONLY/);
        expect(visibleText).toContain(`${OFFER_PRICE} ${REGULAR_PRICE} scan + consult New patients, through December 31. Paid when you book. No membership.`);
        expect(visibleText).toContain(`regularly ${REGULAR_PRICE}`);
        expect(visibleText).toContain(`Who gets the ${OFFER_PRICE} price? People new to Moonshot Medical, through December 31. Existing patients book scans at the regular price.`);
        expect(visibleText).toContain(`one visit, ${OFFER_PRICE} for new patients.`);
    });

    it('has one offer and one button: every booking link goes to the dexa-consult booker', () => {
        expect(bookingLinks.map((l) => l.id)).toEqual(['bookCtaTop', 'bookCtaTimes', 'bookCtaMid', 'bookCtaBottom', 'bookCtaSticky']);
        for (const l of bookingLinks) {
            expect(l.href).toBe(BOOKER);
            // The open-times block's own link reads "See all times"; every button names the price.
            expect(l.text).toBe(l.id === 'bookCtaTimes' ? 'See all times' : `Book Now, ${OFFER_PRICE}`);
        }
        // No other destinations except the clinic phone number.
        const others = anchors.filter((a) => !bookingLinks.includes(a));
        expect(others.every((a) => a.href === 'tel:+12244354280')).toBe(true);
        expect(visibleText).not.toMatch(/free consult/i);
    });

    it('reads clean to Meta review: no drug names, no doctor claims, no em dashes, no diagnosis', () => {
        const text = `${title} ${metaDescription} ${visibleText} ${[...PAGE.matchAll(/alt="([^"]+)"/g)].map((m) => m[1]).join(' ')}`;
        expect(text).not.toMatch(/testosterone|\bTRT\b|semaglutide|tirzepatide|ozempic|wegovy|mounjaro|zepbound|peptide|estrogen|progesterone/i);
        expect(text).not.toMatch(/\bdoctor|physician|\bMD\b|\bM\.D\./i);
        expect(text).not.toMatch(/low T\b|you have low|guarantee|before and after|before\/after/i);
        expect(PAGE).not.toMatch(/—|&mdash;|&#8212;/);
        // The clinician is named exactly as the rest of the site publishes her.
        expect(visibleText).toContain('Nichole Jakupovic, MSN, APRN-FPA, FNP-BC');
        expect(visibleText).toContain('Nurse practitioner with over 16 years');
        expect(visibleText).toContain('542 Busse Hwy, Park Ridge, IL 60068');
        expect(visibleText).toContain('Same building as Moonshot CrossFit');
    });

    it('loads no third-party script or tag and stays out of search like the other /ads pages', () => {
        const srcs = [...PAGE.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
        expect(srcs).toEqual(['/shared/attribution-capture.js', '/shared/ads-click-forward.js', '/shared/ads-sticky-cta.js', '/shared/ads-open-times.js']);
        expect(PAGE).not.toMatch(/fbq\(|connect\.facebook\.net|googletagmanager|gtag\(|<iframe/i);
        expect(head).toContain('<meta name="robots" content="noindex, follow">');
        expect(readFileSync(new URL('../sitemap.xml', import.meta.url), 'utf8')).not.toContain('/ads/');
    });

    it('uses only images the live /ads/dexa/ page already serves', () => {
        const dexaPage = readFileSync(new URL('../ads/dexa/index.html', import.meta.url), 'utf8');
        const imgs = [...PAGE.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
        expect(imgs.length).toBeGreaterThan(0);
        for (const src of imgs) expect(dexaPage).toContain(`src="${src}"`);
    });
});

describe('/ads/dexa-consult/ rebuild 2026-12-03: ad-matched headline and open times', () => {
    // Runs the page's own inline headline script the way the browser does.
    const inline = body.match(/<script>([\s\S]*?)<\/script>/)[1];
    const DEFAULT = PAGE.match(/<h1 id="heroHeadline"[^>]*>([^<]+)</)[1];
    function headlineFor(search) {
        const h1 = { textContent: DEFAULT };
        const document = { getElementById: (id) => (id === 'heroHeadline' ? h1 : null) };
        vm.runInContext(inline, vm.createContext({ window: { location: { search } }, document, URLSearchParams, Object }));
        return h1.textContent;
    }

    it('repeats the ad the visitor tapped in the headline, one line per live ad', () => {
        const ad = (c) => headlineFor(`?utm_source=facebook&utm_medium=paid_social&utm_campaign=fb-dexa-consult-test&utm_content=${c}&fbclid=X`);
        expect(ad('scale-lies')).toBe('Your scale can’t tell fat from muscle. This scan can.');
        expect(ad('tired-35-plus')).toBe('Same workouts. Less energy. Get real numbers.');
        expect(ad('local-proof')).toBe('A real clinic in Park Ridge, not an app');
    });

    it('keeps the default headline for no ad, an unknown ad or a hostile value', () => {
        expect(DEFAULT).toBe('Find out what your body is actually made of');
        for (const q of ['', '?utm_content=v1', '?utm_content=__proto__', '?utm_content=%3Cscript%3E', '?utm_content=constructor']) {
            expect(headlineFor(q)).toBe(DEFAULT);
        }
    });

    it('ad headlines pass the same Meta-review copy rules as the page', () => {
        expect(inline).not.toMatch(/testosterone|\bTRT\b|peptide|doctor|physician|guarantee|low T\b|\$\d/i);
    });

    it('open times read this offer\'s own booking link and appointment type, and point at its button', () => {
        const box = body.match(/<div id="adsOpenTimes"([^>]*)>/)[1];
        expect(box).toContain('data-link="dexa-consult"');
        expect(box).toContain('data-type-id="b8f1e94d-a055-478b-ab65-0c7b586404c0"');
        expect(box).toContain('data-cta="bookCtaTop"');
        expect(box).toContain('data-api="https://api.moonshotehr.com"');
        expect(box).toContain('data-tenant="moonshot"');
        // Six skeletons, then the all-times link as the list's last child (the script's contract).
        const list = body.match(/<div data-open-times-list>([\s\S]*?)<\/div>/)[1];
        expect(list.match(/ads-time-chip-skel/g)).toHaveLength(6);
        expect(list.trim().endsWith('See all times</a>')).toBe(true);
    });

    it('a failed or empty read hides the block without moving the hero, and no-JS drops it', () => {
        expect(head).toContain('#adsOpenTimes[data-state=failed]{visibility:hidden}');
        expect(head).toMatch(/#adsOpenTimes\{min-height:188px/);
        expect(head).toContain('<noscript><style>#adsOpenTimes{display:none}</style></noscript>');
    });

    it('does not list clinic hours: this visit is only offered at the times the chips show', () => {
        expect(visibleText).not.toMatch(/Monday|Saturday|Closed Sunday/);
    });
});

describe('/ads/dexa-consult/ attribution: a Facebook click reaches the booker', () => {
    it('stamps utm_source, utm_medium, utm_campaign, utm_content and fbclid on every CTA', () => {
        const { hrefs } = landOnPage(FB_QUERY);
        // The proof, as the visitor's browser ends up with it.
        console.log('Final CTA hrefs for', FB_QUERY, '\n' + Object.entries(hrefs).map(([id, h]) => `  ${id}: ${h}`).join('\n'));
        const expected = `${BOOKER}?fbclid=TESTCLICK123&utm_source=facebook&utm_medium=paid_social&utm_campaign=fb-dexa-consult-test&utm_content=v1`;
        expect(Object.keys(hrefs)).toEqual(['bookCtaTop', 'bookCtaTimes', 'bookCtaMid', 'bookCtaBottom', 'bookCtaSticky']);
        for (const href of Object.values(hrefs)) {
            const u = new URL(href);
            expect(`${u.origin}${u.pathname}`).toBe(BOOKER);
            expect(Object.fromEntries(u.searchParams)).toEqual({
                utm_source: 'facebook',
                utm_medium: 'paid_social',
                utm_campaign: 'fb-dexa-consult-test',
                utm_content: 'v1',
                fbclid: 'TESTCLICK123',
            });
            expect(href).toBe(expected);
        }
    });

    it('keeps the Facebook click when the visitor comes back without the params (90-day store)', () => {
        const first = landOnPage(FB_QUERY);
        const { hrefs } = landOnPage('', first.storage);
        const u = new URL(hrefs.bookCtaTop);
        expect(u.searchParams.get('fbclid')).toBe('TESTCLICK123');
        expect(u.searchParams.get('utm_source')).toBe('facebook');
    });

    it('a Facebook click is not booked as a Google click, and the stored Google id survives for later', () => {
        const google = JSON.stringify({ gclid: 'Cj0KCQiA_google123', gbraid: null, wbraid: null, ts: Date.now() });
        const storage = fakeStorage({ mmp_google_click_id: google });
        const fb = new URL(landOnPage(FB_QUERY, storage).hrefs.bookCtaSticky);
        // The clinic uploads any booking carrying a gclid to Google Ads; a
        // Facebook visit must not carry one.
        expect(fb.searchParams.has('gclid')).toBe(false);
        expect(fb.searchParams.get('fbclid')).toBe('TESTCLICK123');
        expect(storage.map.get('mmp_google_click_id')).toBe(google);
        // A later visit from a Google ad page without fbclid in the URL still
        // forwards the stored Google id, as before this change.
        const fresh = fakeStorage({ mmp_google_click_id: google });
        const later = new URL(landOnPage('', fresh).hrefs.bookCtaTop);
        expect(later.searchParams.get('gclid')).toBe('Cj0KCQiA_google123');
    });

    it("lets Meta's crawler read this page while /ads/ stays closed to everyone else", () => {
        const robots = readFileSync(new URL('../robots.txt', import.meta.url), 'utf8');
        const group = robots.split(/\n(?=User-agent:)/).find((g) => g.startsWith('User-agent: facebookexternalhit'));
        expect(group).toContain('Allow: /ads/dexa-consult/');
        expect(group).toContain('Disallow: /ads/');
        expect(robots.split(/\n(?=User-agent:)/)[0]).toContain('Disallow: /ads/');
    });

    it('drops a malformed fbclid and an expired stored one instead of forwarding junk', () => {
        const bad = landOnPage('?utm_source=facebook&fbclid=%3Cscript%3E');
        expect(new URL(bad.hrefs.bookCtaTop).searchParams.has('fbclid')).toBe(false);
        const old = fakeStorage({ mmp_fb_click_id: JSON.stringify({ fbclid: 'OLDCLICK', ts: Date.now() - 91 * 24 * 60 * 60 * 1000 }) });
        const { hrefs } = landOnPage('', old);
        expect(hrefs.bookCtaTop).toBe(BOOKER);
    });
});
