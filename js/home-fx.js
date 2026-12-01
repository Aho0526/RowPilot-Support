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
})();
