/* Homepage-only behavior. Existing shared scripts own all shop/search/cart/wishlist logic. */
(function () {
  'use strict';
  const root = document.querySelector('.ash-home');
  if (!root) return;

  const hero = root.querySelector('[data-ash-hero]');
  if (hero) {
    const slides = Array.from(hero.querySelectorAll('[data-ash-hero-slide]'));
    const dots = Array.from(hero.querySelectorAll('[data-ash-hero-go]'));
    const counter = hero.querySelector('[data-ash-hero-count]');
    const progress = hero.querySelector('[data-ash-hero-progress]');
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let active = 0, timer = null, hovered = false, focused = false;

    function paintProgress() {
      if (!progress) return;
      progress.style.transition = 'none';
      progress.style.width = '0%';
      if (reducedMotion) return;
      window.requestAnimationFrame(function () {
        progress.style.transition = 'width 6200ms linear';
        progress.style.width = '100%';
      });
    }
    function stopTimer() {
      if (timer) window.clearInterval(timer);
      timer = null;
    }
    function startTimer() {
      stopTimer();
      if (slides.length < 2 || reducedMotion || hovered || focused || document.hidden) return;
      timer = window.setInterval(function () { showSlide(active + 1, false); }, 6200);
    }
    function showSlide(index, restart) {
      if (!slides.length) return;
      active = (index + slides.length) % slides.length;
      slides.forEach(function (slide, i) {
        const on = i === active;
        slide.classList.toggle('is-active', on);
        slide.setAttribute('aria-hidden', on ? 'false' : 'true');
      });
      dots.forEach(function (dot, i) {
        const on = i === active;
        dot.classList.toggle('is-active', on);
        dot.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (counter) counter.textContent =
        String(active + 1).padStart(2, '0') + ' / ' + String(slides.length).padStart(2, '0');
      paintProgress();
      if (restart !== false) startTimer();
    }
    dots.forEach(function (dot) {
      dot.addEventListener('click', function () {
        const index = Number(dot.getAttribute('data-ash-hero-go'));
        if (Number.isFinite(index)) showSlide(index);
      });
    });
    hero.addEventListener('mouseenter', function () { hovered = true; stopTimer(); });
    hero.addEventListener('mouseleave', function () { hovered = false; startTimer(); });
    hero.addEventListener('focusin', function () { focused = true; stopTimer(); });
    hero.addEventListener('focusout', function (event) {
      focused = Boolean(event.relatedTarget && hero.contains(event.relatedTarget));
      if (!focused) startTimer();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopTimer(); else startTimer();
    });
    showSlide(0, false);
    startTimer();
  }

  /* Use a real published product photo for a category only when that photo exists.
     Empty categories retain the neutral #F7F7F7 placeholder instead of fake assets. */
  function hydrateCategoryPhotos() {
    const ash = window.ASH;
    if (!ash || !Array.isArray(ash.products)) return false;
    root.querySelectorAll('[data-home-category]').forEach(function (card) {
      const category = card.getAttribute('data-home-category');
      const product = ash.products.find(function (item) {
        return item.category === category && item.colors && item.colors[0] &&
          Array.isArray(item.colors[0].images) && item.colors[0].images[0];
      });
      const media = card.querySelector('[data-home-category-media]');
      if (!product || !media) return;
      media.innerHTML = ash.picture(product.colors[0].images[0], {
        alt: product.name + ' category preview',
        eager: false
      });
      media.classList.add('has-product-image');
    });
    return true;
  }
  let attempts = 0;
  (function waitForCatalogue() {
    if (hydrateCategoryPhotos()) return;
    attempts += 1;
    if (attempts < 60) window.setTimeout(waitForCatalogue, 100);
  })();

  root.querySelectorAll('[data-home-coming-soon]').forEach(function (link) {
    link.addEventListener('click', function (event) { event.preventDefault(); });
  });
})();
