/* ============================================================
   Capaxero Cloud — Aparência (claro / escuro / automático)
   Carregado de forma síncrona no <head> para evitar flash de tema.
   ============================================================ */
(function () {
  const STORAGE_KEY = 'cpx_theme';
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const BAR_COLORS = { light: '#f5f5f7', dark: '#000000' };

  function readPref() {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      return v === 'light' || v === 'dark' ? v : 'auto';
    } catch (_) {
      return 'auto';
    }
  }

  function writePref(pref) {
    try {
      if (pref === 'auto') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, pref);
    } catch (_) { /* armazenamento indisponível: vale só para esta sessão */ }
  }

  function resolve(pref) {
    return pref === 'auto' ? (media.matches ? 'dark' : 'light') : pref;
  }

  function apply(pref) {
    const theme = resolve(pref);
    root.dataset.theme = theme;
    root.dataset.themePref = pref;
    root.style.colorScheme = theme;

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', BAR_COLORS[theme]);

    document.querySelectorAll('[data-theme-toggle]').forEach(btn => {
      const next = theme === 'dark' ? 'claro' : 'escuro';
      btn.setAttribute('aria-label', `Usar tema ${next}`);
      btn.setAttribute('title', `Usar tema ${next}`);
    });
    document.querySelectorAll('[data-theme-set]').forEach(btn => {
      const on = btn.dataset.themeSet === pref;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });

    window.dispatchEvent(new CustomEvent('cpx:themechange', { detail: { theme, pref } }));
  }

  function set(pref) {
    writePref(pref);
    // Troca sem animar cada transição de cor da página inteira
    root.classList.add('theme-switching');
    apply(pref);
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  }

  apply(readPref());

  media.addEventListener('change', () => {
    if (readPref() === 'auto') apply('auto');
  });

  document.addEventListener('DOMContentLoaded', () => {
    apply(readPref());

    document.querySelectorAll('[data-theme-toggle]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        set(root.dataset.theme === 'dark' ? 'light' : 'dark');
      });
    });

    document.querySelectorAll('[data-theme-set]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        set(btn.dataset.themeSet);
      });
    });
  });

  window.cpxTheme = { set, get: () => ({ theme: root.dataset.theme, pref: root.dataset.themePref }) };
})();
