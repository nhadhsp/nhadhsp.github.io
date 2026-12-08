/* Photo slideshow for the homepage header.
   Every element with data-carousel becomes a slideshow: arrows, dots, autoplay,
   keyboard arrows and swipe on phones. Without JavaScript the first photo still shows. */
(function () {
  document.querySelectorAll('[data-carousel]').forEach(function (root) {
    var slides = Array.prototype.slice.call(root.querySelectorAll('.slide'));

    // Show every photo whole: behind it, a blurred copy of the same photo fills the frame,
    // so portrait and landscape photos both fit without being cropped
    slides.forEach(function (slide) {
      var img = slide.querySelector('img');
      if (!img || slide.querySelector('.backdrop')) return;
      var backdrop = document.createElement('span');
      backdrop.className = 'backdrop';
      backdrop.setAttribute('aria-hidden', 'true');
      backdrop.style.backgroundImage = 'url("' + img.src + '")';
      slide.insertBefore(backdrop, img);
    });

    if (slides.length < 2) return;

    var caption = root.querySelector('.carousel-caption');
    var dotsBox = root.querySelector('.dots');
    var delay = parseInt(root.getAttribute('data-interval'), 10) || 5000;
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var index = 0;
    var timer = null;

    var dots = slides.map(function (slide, i) {
      var dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'dot';
      dot.setAttribute('aria-label', 'Show photo ' + (i + 1));
      dot.addEventListener('click', function () { show(i); restart(); });
      dotsBox.appendChild(dot);
      return dot;
    });

    function show(i) {
      index = (i + slides.length) % slides.length;
      slides.forEach(function (slide, k) {
        var active = k === index;
        slide.classList.toggle('is-active', active);
        slide.setAttribute('aria-hidden', active ? 'false' : 'true');
      });
      dots.forEach(function (dot, k) {
        dot.setAttribute('aria-current', k === index ? 'true' : 'false');
      });
      if (caption) caption.textContent = slides[index].getAttribute('data-caption') || '';
    }

    function next() { show(index + 1); }
    function prev() { show(index - 1); }
    function start() { if (!reduceMotion && !timer) timer = setInterval(next, delay); }
    function stop() { clearInterval(timer); timer = null; }
    function restart() { stop(); start(); }

    root.querySelector('.prev').addEventListener('click', function () { prev(); restart(); });
    root.querySelector('.next').addEventListener('click', function () { next(); restart(); });

    // Pause while the visitor is looking at or using the slideshow
    root.addEventListener('mouseenter', stop);
    root.addEventListener('mouseleave', start);
    root.addEventListener('focusin', stop);
    root.addEventListener('focusout', start);
    document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else start(); });

    root.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
    });

    // Swipe on touch screens
    var startX = null;
    root.addEventListener('touchstart', function (e) { startX = e.touches[0].clientX; stop(); }, { passive: true });
    root.addEventListener('touchend', function (e) {
      if (startX === null) return;
      var dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) > 40) { if (dx < 0) next(); else prev(); }
      startX = null;
      start();
    });

    root.classList.add('ready');
    show(0);
    start();
  });
})();