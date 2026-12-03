(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // hero parallax fade
  var hero = document.querySelector('.hero');
  if (hero && !reduce) {
    window.addEventListener('scroll', function () {
      var y = window.scrollY, vh = window.innerHeight;
      if (y > vh * 1.2) return;
      var t = Math.min(1, y / vh);
      Array.prototype.forEach.call(hero.children, function (el) {
        el.style.translate = '0 ' + (y * 0.18) + 'px';
        el.style.filter = 'opacity(' + (1 - t * 0.9) + ')';
      });
    }, { passive: true });
  }

  // reveal on scroll
  var groups = [
    '.sec-header', '.features-grid .feat-card', '.manager-feature-text > *',
    '.feature-bullets .bullet-item', '.manager-feature-visual-grid > *',
    '.plan-card', '.story-sec .container > *'
  ];
  var targets = [];
  groups.forEach(function (sel) {
    document.querySelectorAll(sel).forEach(function (el, i) {
      if (el.classList.contains('fx-reveal')) return;
      el.classList.add('fx-reveal');
      el.style.setProperty('--fx-delay', (Math.min(i, 5) * 0.08) + 's');
      targets.push(el);
    });
  });
  if ('IntersectionObserver' in window && !reduce) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('fx-in'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    targets.forEach(function (el) { io.observe(el); });
  } else {
    targets.forEach(function (el) { el.classList.add('fx-in'); });
  }

  // iOS Safari autoplay / inline playback fallback
  var videos = document.querySelectorAll('video[autoplay]');
  if (videos.length) {
    var tryPlay = function (v) {
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', '');
      if (v.paused) {
        var p = v.play();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      }
    };
    videos.forEach(tryPlay);

    if ('IntersectionObserver' in window) {
      var vio = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) tryPlay(e.target);
        });
      }, { threshold: 0.05 });
      videos.forEach(function (v) { vio.observe(v); });
    }

    var unlock = function () {
      videos.forEach(tryPlay);
      window.removeEventListener('touchstart', unlock, true);
      window.removeEventListener('pointerdown', unlock, true);
    };
    window.addEventListener('touchstart', unlock, { passive: true, capture: true });
    window.addEventListener('pointerdown', unlock, { passive: true, capture: true });
  }
})();
