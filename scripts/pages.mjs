/* Static page shells for the ASH storefront.
   Every page is real static HTML with unique metadata; body content is rendered
   by its ES module from live (or mock, in tests) data. */

export const SITE_NAME = 'Ashcollection';
export const DEFAULT_TITLE = 'Ashcollection | Men\'s Fashion';
export const DEFAULT_DESCRIPTION = 'Ashcollection menswear — relaxed tees, easy shirts, denim and cargo. Browse the collection, check availability and order online.';

const shell = (body) => `<a class="skip-link" href="#main">Skip to content</a>
<div data-ash-header></div>
${body}
<div data-ash-footer></div>`;

const loadingMain = (label) => `<main id="main" tabindex="-1"><div class="container section">${''}</div></main>`;

/* Full page definitions. `main` is the pre-render HTML inside the page (also
   wrapped with header/footer placeholders by the generator). */
export const PAGES = [
  {
    file: 'index.html', page: 'home', module: 'home.js', css: ['home'],
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    main: `<main id="main" tabindex="-1"><section class="hero" aria-labelledby="heroTitle"><div class="hero__art"><picture><img src="/assets/home-hero.jpg" alt="Model wearing a black oversized T-shirt and light cargo trousers against a concrete wall" loading="eager" decoding="sync" fetchpriority="high"></picture></div><div class="hero__inner"><div class="hero__copy"><p class="hero__kicker">PREMIUM LOOK. AFFORDABLE PRICES.</p><h1 class="hero__title" id="heroTitle"><span class="hero__line">STYLE THAT</span><span class="hero__line">DEFINES YOU<span class="hero__dot">.</span></span></h1><span class="hero__rule" aria-hidden="true"></span><p class="hero__sub">Everyday essentials. Modern fits. Honest prices.</p><div class="hero__actions"><a class="btn btn--white btn--lg" href="shop.html">SHOP NOW <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12h16M14 6l6 6-6 6"></path></svg></a><a class="btn btn--ghost-light btn--lg" href="shop.html?sort=newest">NEW ARRIVALS</a></div></div></div></section></main>`
  },
  {
    file: 'shop.html', page: 'shop', module: 'shop.js', css: ['shop'],
    title: 'Shop All | Ashcollection',
    description: 'Shop the full Ashcollection menswear collection. Filter by category, size, colour and price, and check live availability.'
  },
  {
    file: 'product.html', page: 'product', module: 'product.js', css: ['shop'],
    title: 'Product | Ashcollection',
    description: 'View product details, sizes, colours and availability at Ashcollection.'
  },
  {
    file: 'cart.html', page: 'cart', module: 'cart.js', css: ['checkout'], noindex: true,
    title: 'Your Cart | Ashcollection',
    description: 'Review product images, quantities, prices and your order total before checkout.'
  },
  {
    file: 'checkout.html', page: 'checkout', module: 'checkout.js', css: ['checkout'], noindex: true,
    title: 'Checkout | Ashcollection',
    description: 'Guest checkout with secure delivery details and online payment.'
  },
  {
    file: 'wishlist.html', page: 'wishlist', module: 'wishlist.js', noindex: true,
    title: 'Your Wishlist | Ashcollection',
    description: 'Pieces you have saved at Ashcollection.'
  },
  {
    file: 'order-confirmation.html', page: 'order-confirmation', module: 'order-confirmation.js', css: ['checkout'], noindex: true,
    title: 'Order Confirmation | Ashcollection',
    description: 'Your Ashcollection order confirmation and payment status.'
  },
  {
    file: 'track.html', page: 'track', module: 'track.js', noindex: true,
    title: 'Track Your Order | Ashcollection',
    description: 'Track the status of an Ashcollection order using your order number and email or mobile.'
  },
  {
    file: 'login.html', page: 'login', module: 'auth.js', noindex: true,
    title: 'Sign In | Ashcollection',
    description: 'Sign in to your Ashcollection account to see orders, saved addresses and your wishlist.'
  },
  {
    file: 'register.html', page: 'register', module: 'auth.js', noindex: true,
    title: 'Create Account | Ashcollection',
    description: 'Create an Ashcollection account to save addresses, track orders and keep your wishlist across devices.'
  },
  {
    file: 'forgot-password.html', page: 'forgot-password', module: 'auth.js', noindex: true,
    title: 'Reset Password | Ashcollection',
    description: 'Request a password reset link for your Ashcollection account.'
  },
  {
    file: 'reset-password.html', page: 'reset-password', module: 'auth.js', noindex: true,
    title: 'Choose a New Password | Ashcollection',
    description: 'Set a new password for your Ashcollection account.'
  },
  {
    file: 'verify-email.html', page: 'verify-email', module: 'auth.js', noindex: true,
    title: 'Verify Your Email | Ashcollection',
    description: 'Verify your email address to finish setting up your Ashcollection account.'
  },
  {
    file: 'account.html', page: 'account', module: 'account.js', noindex: true,
    title: 'Your Account | Ashcollection',
    description: 'Manage your Ashcollection profile, orders, addresses and wishlist.'
  },
  {
    file: 'about.html', page: 'about', module: 'about.js',
    title: 'About | Ashcollection',
    description: 'Learn about Ashcollection and our approach to modern menswear essentials.'
  },
  {
    file: 'contact.html', page: 'contact', module: 'contact.js',
    title: 'Contact Us | Ashcollection',
    description: 'Get in touch with Ashcollection customer care for help with orders, sizing or returns.'
  },
  {
    file: 'faq.html', page: 'faq', module: 'faq.js',
    title: 'Frequently Asked Questions | Ashcollection',
    description: 'Answers to common questions about ordering, payments, shipping, returns and sizing at Ashcollection.'
  },
  {
    file: 'privacy.html', page: 'policy', policy: 'privacy', module: 'policy.js',
    title: 'Privacy Policy | Ashcollection',
    description: 'How Ashcollection collects, uses and protects your personal information.'
  },
  {
    file: 'terms.html', page: 'policy', policy: 'terms', module: 'policy.js',
    title: 'Terms & Conditions | Ashcollection',
    description: 'The terms and conditions that apply when you shop with Ashcollection.'
  },
  {
    file: 'shipping-policy.html', page: 'policy', policy: 'shipping', module: 'policy.js',
    title: 'Shipping Policy | Ashcollection',
    description: 'Shipping charges, dispatch and delivery information for Ashcollection orders.'
  },
  {
    file: 'returns-policy.html', page: 'policy', policy: 'returns', module: 'policy.js',
    title: 'Returns & Refunds | Ashcollection',
    description: 'How returns, exchanges and refunds work at Ashcollection.'
  },
  {
    file: 'cancellation-policy.html', page: 'policy', policy: 'cancellation', module: 'policy.js',
    title: 'Cancellation Policy | Ashcollection',
    description: 'How to cancel an Ashcollection order and how refunds are processed.'
  }
];

const CSS_ORDER = ['base', 'components', 'home', 'shop', 'checkout', 'prod'];

export function assetCss(page) {
  const needed = new Set(['base', 'components', 'prod']);
  (page.css || []).forEach((c) => needed.add(c));
  return CSS_ORDER.filter((c) => needed.has(c)).map((c) => `  <link rel="stylesheet" href="/css/${c}.css">`).join('\n');
}

export function layout({ title, description, canonical, noindex, ogImage, siteUrl, bodyAttrs, css, scripts, extraHead, body }) {
  const fullTitle = title || DEFAULT_TITLE;
  const desc = description || DEFAULT_DESCRIPTION;
  const og = ogImage || '/og-image.png';
  const absOg = siteUrl ? siteUrl + og : og;
  const canonicalTag = canonical ? `\n  <link rel="canonical" href="${canonical}">` : '';
  const ogUrl = canonical ? `\n  <meta property="og:url" content="${canonical}">` : '';
  const jsonLd = siteUrl ? `\n  <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: siteUrl + '/' })}</script>` : '';
  return `<!doctype html>
<html lang="en-IN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${fullTitle}</title>
  <meta name="description" content="${desc}">
  ${noindex ? '<meta name="robots" content="noindex, nofollow">' : '<meta name="robots" content="index, follow">'}
  <meta name="theme-color" content="#ffffff">
  <meta name="color-scheme" content="light">${canonicalTag}
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:title" content="${fullTitle}">
  <meta property="og:description" content="${desc}">
  <meta property="og:image" content="${absOg}">
  <meta property="og:image:alt" content="${SITE_NAME} — menswear essentials">${ogUrl}
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${fullTitle}">
  <meta name="twitter:description" content="${desc}">
  <meta name="twitter:image" content="${absOg}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preload" href="/fonts/archivo-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/manrope-latin.woff2" as="font" type="font/woff2" crossorigin>
  ${css}${extraHead || ''}${jsonLd}
  <script src="/vendor/supabase.js" defer></script>
  <script src="/js/config.js"></script>
  <script type="module" src="/js/prod/pages/${scripts}" defer></script>
  <noscript><style>body[data-home-hero-pending] .hero__copy { visibility: visible !important; }</style></noscript>
</head>
<body ${bodyAttrs || ''}>
${body}
</body>
</html>
`;
}

export function pageToHtml(page, { siteUrl = '' } = {}) {
  const canonical = siteUrl ? (page.file === 'index.html' ? siteUrl + '/' : siteUrl + '/' + page.file) : '';
  const bodyAttrs = (page.page === 'home' ? 'class="ash-home" ' : '') + `data-page="${page.page}"` +
    (page.policy ? ` data-policy="${page.policy}"` : '') +
    (page.page === 'home' ? ' data-home-hero-pending' : '');
  return layout({
    title: page.title, description: page.description, canonical, noindex: Boolean(page.noindex),
    siteUrl, css: assetCss(page), scripts: page.module, bodyAttrs,
    body: shell(page.main || loadingMain())
  });
}

export function notFoundPage({ siteUrl = '' } = {}) {
  return layout({
    title: 'Page Not Found | Ashcollection', description: 'The page you were looking for could not be found.',
    canonical: '', noindex: true, siteUrl, css: assetCss({}),
    scripts: 'not-found.js', bodyAttrs: 'data-page="not-found"',
    body: shell(`<main id="main" tabindex="-1"><div class="container section"><div class="empty-state"><div class="empty-state__icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 13H6L5 8z"></path><path d="M9 8V6a3 3 0 0 1 6 0v2"></path></svg></div><h1>Page not found.</h1><p>The page you were looking for has moved or never existed.</p><a class="btn btn--dark" href="/shop.html">Shop the collection</a></div><p style="text-align:center;margin-top:16px"><a class="text-link" href="/index.html">Back to home</a></p></div></main>`)
  });
}
