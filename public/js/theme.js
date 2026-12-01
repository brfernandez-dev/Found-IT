// public/js/theme.js
// Any element with [data-theme-toggle] becomes a working toggle -
// this is what lets the nav button and the switch on the Settings
// page both control the same theme and stay in sync.
(function () {
  const STORAGE_KEY = 'reunite-theme';

  function applyStored() {
    let stored = null;
    try { stored = localStorage.getItem(STORAGE_KEY); } catch (e) {}
    if (stored === 'light' || stored === 'dark') {
      document.documentElement.setAttribute('data-theme', stored);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }

  function currentTheme() {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') return attr;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function setTheme(theme) {
    if (theme === 'dark' || theme === 'light') {
      document.documentElement.setAttribute('data-theme', theme);
      try { localStorage.setItem(STORAGE_KEY, theme); } catch (e) {}
    } else {
      document.documentElement.removeAttribute('data-theme');
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    }
    updateToggles();
  }

  function updateToggles() {
    const isDark = currentTheme() === 'dark';
    document.querySelectorAll('[data-theme-toggle]').forEach(function (el) {
      el.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      el.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      if (el.tagName === 'INPUT' && el.type === 'checkbox') {
        el.checked = isDark;
      }
      const label = el.querySelector && el.querySelector('[data-theme-toggle-label]');
      if (label) label.textContent = isDark ? 'Light mode' : 'Dark mode';
    });
  }

  // ---------- Animated switch ----------
  // Chrome/Edge/Safari: the new theme expands as a circle from the toggle
  // (View Transitions API). Other browsers: colours fade smoothly instead.
  // Nothing animates when the person prefers reduced motion.
  const DURATION = 600;

  function injectAnimationStyles() {
    if (document.getElementById('theme-animation-styles')) return;
    const style = document.createElement('style');
    style.id = 'theme-animation-styles';
    style.textContent =
      '::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal;}' +
      '::view-transition-old(root){z-index:1;}' +
      '::view-transition-new(root){z-index:2;}' +
      'html.theme-animating,html.theme-animating *,html.theme-animating *::before,html.theme-animating *::after{' +
      'transition:background-color .45s ease,color .45s ease,border-color .45s ease,' +
      'box-shadow .45s ease,fill .45s ease,stroke .45s ease !important;}' +
      '@media (prefers-reduced-motion: reduce){html.theme-animating,html.theme-animating *{transition:none !important;}}';
    document.head.appendChild(style);
  }

  function originOf(el, evt) {
    if (evt && (evt.clientX || evt.clientY)) {
      return { x: evt.clientX, y: evt.clientY };
    }
    if (el && el.getBoundingClientRect) {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  }

  function switchTheme(el, evt) {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduce) {
      setTheme(next);
      return;
    }

    injectAnimationStyles();
    const root = document.documentElement;

    if (typeof document.startViewTransition === 'function') {
      const o = originOf(el, evt);
      const radius = Math.hypot(
        Math.max(o.x, window.innerWidth - o.x),
        Math.max(o.y, window.innerHeight - o.y)
      );
      const transition = document.startViewTransition(function () {
        setTheme(next);
      });
      transition.ready
        .then(function () {
          root.animate(
            {
              clipPath: [
                'circle(0px at ' + o.x + 'px ' + o.y + 'px)',
                'circle(' + radius + 'px at ' + o.x + 'px ' + o.y + 'px)'
              ]
            },
            {
              duration: DURATION,
              easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
              pseudoElement: '::view-transition-new(root)'
            }
          );
        })
        .catch(function () {});
      return;
    }

    // Fallback: fade the colours.
    root.classList.add('theme-animating');
    setTheme(next);
    window.setTimeout(function () {
      root.classList.remove('theme-animating');
    }, 500);
  }

  applyStored();

  document.addEventListener('DOMContentLoaded', function () {
    updateToggles();
    document.querySelectorAll('[data-theme-toggle]').forEach(function (el) {
      el.addEventListener('click', function (evt) {
        switchTheme(el, evt);
      });
    });
  });
})();