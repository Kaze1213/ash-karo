/* Ashcollection — demo catalogue. Frontend only. */
(function () {
  'use strict';

  const categories = {
    tshirts: { label: 'T-Shirts' },
    shirts: { label: 'Shirts' },
    bottomwear: { label: 'Bottomwear' }
  };

  const products = [
    {
      id: 'oversized-graphic-tee',
      name: 'Oversized Graphic Tee',
      category: 'tshirts',
      price: 499,
      mrp: 899,
      badge: 'NEW',
      rating: 4.8,
      reviews: 214,
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      colors: [
        {
          name: 'Forest Green',
          hex: '#31402f',
          images: [
            'assets/images/product-oversized-graphic-tee.jpg',
            'assets/images/detail-graphic-tee.jpg'
          ]
        }
      ],
      short: 'A heavyweight graphic tee with a boxy, drop-shoulder cut.',
      description:
        'Big attitude, zero effort. Cut from heavyweight combed cotton with a dropped shoulder and a clean ribbed neck, this tee is designed to sit oversized without losing its shape. The chest graphic keeps things loud; everything else stays quiet.',
      fabric: '100% combed cotton · 220 GSM · Pre-shrunk',
      fit: 'Oversized fit. Model is 6\'1" and wears size L.',
      care: 'Machine wash cold, inside out. Do not iron directly on the print.',
      keywords: ['oversized', 'graphic', 'tee', 't-shirt', 'green', 'streetwear'],
      newRank: 1,
      bestRank: 5,
      featuredRank: 1
    },
    {
      id: 'essential-black-tee',
      name: 'Essential Black T-Shirt',
      category: 'tshirts',
      price: 399,
      mrp: 699,
      badge: 'BESTSELLER',
      rating: 4.9,
      reviews: 382,
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      colors: [
        {
          name: 'Jet Black',
          hex: '#151515',
          images: [
            'assets/images/product-essential-black-tee.jpg',
            'assets/images/product-black-tee-flat.jpg'
          ]
        }
      ],
      short: 'The clean black tee you will wear on repeat.',
      description:
        'The one you reach for without thinking. A clean crew neck, a comfortable regular fit and a soft hand-feel that only gets better with every wash. Wear it alone or layer it under everything.',
      fabric: '95% cotton, 5% elastane · 180 GSM',
      fit: 'Regular fit. Model is 6\'0" and wears size M.',
      care: 'Machine wash cold with similar colours. Tumble dry low.',
      keywords: ['black', 'essential', 'plain', 'tee', 't-shirt', 'basic'],
      newRank: 9,
      bestRank: 4,
      featuredRank: 4
    },
    {
      id: 'minimal-white-tee',
      name: 'Minimal White Tee',
      category: 'tshirts',
      price: 449,
      mrp: 799,
      badge: 'NEW',
      rating: 4.7,
      reviews: 168,
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      colors: [
        {
          name: 'Optical White',
          hex: '#f4f1ea',
          images: [
            'assets/images/product-minimal-white-tee.jpg',
            'assets/images/product-white-tee-flat.jpg'
          ]
        }
      ],
      short: 'A structured white tee with a relaxed drape.',
      description:
        'A white tee that actually holds its shape. Cut with a little extra room through the body and finished with a clean neckline, it works alone, under a shirt or with your widest trousers. Made to stay white.',
      fabric: '100% cotton · 190 GSM · Bio-washed',
      fit: 'Relaxed fit. Model is 6\'2" and wears size L.',
      care: 'Machine wash cold. Wash white with white. Do not bleach.',
      keywords: ['white', 'minimal', 'plain', 'tee', 't-shirt', 'basic'],
      newRank: 2,
      bestRank: 6,
      featuredRank: 6
    },
    {
      id: 'relaxed-fit-casual-shirt',
      name: 'Relaxed Fit Casual Shirt',
      category: 'shirts',
      price: 699,
      mrp: 1199,
      badge: 'BESTSELLER',
      rating: 4.8,
      reviews: 276,
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      colors: [
        {
          name: 'Charcoal Navy',
          hex: '#2a323c',
          images: [
            'assets/images/product-casual-shirt-navy.jpg',
            'assets/images/detail-casual-shirt.jpg'
          ]
        }
      ],
      short: 'An easy short-sleeve shirt made for warm days and late plans.',
      description:
        'The shirt you keep by the door. Cut with a relaxed body, a camp-style collar and a straight hem, it layers easily over a tee or buttons up on its own. Light enough for summer, sharp enough for everything else.',
      fabric: '100% viscose · Breathable weave',
      fit: 'Relaxed fit. Model is 6\'0" and wears size L.',
      care: 'Machine wash cold on a gentle cycle. Cool iron if needed.',
      keywords: ['shirt', 'casual', 'relaxed', 'navy', 'summer', 'short sleeve'],
      newRank: 5,
      bestRank: 1,
      featuredRank: 2
    },
    {
      id: 'urban-printed-shirt',
      name: 'Urban Printed Shirt',
      category: 'shirts',
      price: 649,
      mrp: 1099,
      badge: 'NEW',
      rating: 4.7,
      reviews: 142,
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      colors: [
        {
          name: 'Chalk White',
          hex: '#f4f0e7',
          images: [
            'assets/images/product-printed-shirt.jpg',
            'assets/images/detail-printed-shirt.jpg'
          ]
        }
      ],
      short: 'A statement shirt with a hand-drawn chest print.',
      description:
        'Quiet from a distance, loud up close. A lightweight short-sleeve shirt with a small hand-drawn print at the chest, a relaxed shape and a straight hem. Style it over a vest with cargos, or button it up and keep it simple.',
      fabric: '100% cotton · Lightweight poplin',
      fit: 'Relaxed fit. Model is 6\'1" and wears size L.',
      care: 'Machine wash cold, inside out. Do not iron directly on the print.',
      keywords: ['shirt', 'printed', 'print', 'white', 'short sleeve', 'street'],
      newRank: 3,
      bestRank: 7,
      featuredRank: 7
    },
    {
      id: 'utility-overshirt',
      name: 'Utility Overshirt',
      category: 'shirts',
      price: 799,
      mrp: 1399,
      badge: 'LIMITED',
      rating: 4.9,
      reviews: 198,
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      colors: [
        {
          name: 'Washed Olive',
          hex: '#777a63',
          images: [
            'assets/images/product-utility-overshirt.jpg',
            'assets/images/detail-overshirt.jpg'
          ]
        }
      ],
      short: 'A hard-working layering piece, garment-washed for a lived-in feel.',
      description:
        'Built like workwear, worn like streetwear. Double chest pockets, a spread collar and a washed olive finish. Cut with room to layer, it works open over a tee or buttoned up when the day turns.',
      fabric: '100% cotton twill · Garment washed',
      fit: 'Oversized fit. Model is 6\'0" and wears size L.',
      care: 'Machine wash cold. Wash separately for the first few washes.',
      keywords: ['overshirt', 'utility', 'jacket', 'olive', 'shirt', 'layer'],
      newRank: 6,
      bestRank: 3,
      featuredRank: 3
    },
    {
      id: 'premium-cargo-pants',
      name: 'Premium Cargo Pants',
      category: 'bottomwear',
      price: 799,
      mrp: 1399,
      badge: 'BESTSELLER',
      rating: 4.8,
      reviews: 321,
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      colors: [
        {
          name: 'Olive',
          hex: '#59614a',
          images: [
            'assets/images/product-cargo-pants.jpg',
            'assets/images/detail-cargo.jpg'
          ]
        },
        {
          name: 'Black',
          hex: '#171717',
          images: [
            'assets/images/product-cargo-pants-black.jpg'
          ]
        }
      ],
      short: 'Relaxed cargos with room where it matters.',
      description:
        'The cargo, refined. Heavyweight cotton ripstop, six pockets and a clean straight leg that sits right over sneakers. Roomy without being baggy, structured without being stiff. They only get better with wear.',
      fabric: '100% cotton ripstop · 280 GSM',
      fit: 'Relaxed straight fit. Model is 6\'1" and wears size M (32).',
      care: 'Machine wash cold. Do not bleach. Line dry in shade.',
      keywords: ['cargo', 'pants', 'trousers', 'bottomwear', 'olive', 'utility'],
      newRank: 4,
      bestRank: 2,
      featuredRank: 5
    },
    {
      id: 'relaxed-utility-jeans',
      name: 'Relaxed Utility Jeans',
      category: 'bottomwear',
      price: 749,
      mrp: 1299,
      badge: 'NEW',
      rating: 4.6,
      reviews: 96,
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      colors: [
        {
          name: 'Washed Grey',
          hex: '#828287',
          images: [
            'assets/images/detail-jeans.jpg',
            'assets/images/product-utility-jeans-detail.jpg'
          ]
        }
      ],
      short: 'Washed grey utility jeans with a relaxed leg.',
      description:
        'Utility jeans without the fuss. A relaxed leg, oversized patch pockets and a comfortable mid-rise, washed to a soft grey that goes with everything in your rotation. Wear them low-key or make them the whole fit.',
      fabric: '100% cotton denim · 12 oz',
      fit: 'Relaxed fit. Model is 6\'2" and wears size M (32).',
      care: 'Machine wash cold, inside out. Wash with similar colours.',
      keywords: ['jeans', 'denim', 'utility', 'grey', 'relaxed', 'bottomwear'],
      newRank: 7,
      bestRank: 8,
      featuredRank: 8
    },
    {
      id: 'pleated-wide-leg-trousers',
      name: 'Pleated Wide-Leg Trousers',
      category: 'bottomwear',
      price: 749,
      mrp: 1299,
      badge: 'NEW',
      rating: 4.8,
      reviews: 121,
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      colors: [
        {
          name: 'Graphite',
          hex: '#46494e',
          images: [
            'assets/images/product-wide-leg-trousers.jpg',
            'assets/images/detail-wide-leg-trousers.jpg'
          ]
        }
      ],
      short: 'Pleated, wide and easy. The trouser that lifts the whole fit.',
      description:
        'A clean, pleated trouser with a wide leg and an easy drape. Cut from a soft, structured fabric that holds its line, with a mid-rise waist and a full length that works with sneakers or boots. Dress it up, dress it down.',
      fabric: 'Poly-viscose blend · Wrinkle-resistant finish',
      fit: 'Wide-leg fit. Model is 6\'2" and wears size M (32).',
      care: 'Dry clean recommended. Cool iron on reverse.',
      keywords: ['trousers', 'pleated', 'wide leg', 'bottomwear', 'graphite', 'formal'],
      newRank: 8,
      bestRank: 9,
      featuredRank: 9
    }
  ];

  const homeNewArrivals = [
    'oversized-graphic-tee',
    'minimal-white-tee',
    'urban-printed-shirt',
    'pleated-wide-leg-trousers'
  ];

  window.ASH_DATA = {
    categories: categories,
    products: products,
    homeNewArrivals: homeNewArrivals
  };
})();
