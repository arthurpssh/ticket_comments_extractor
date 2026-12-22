// Tema claro / escuro / sistema. Carregado no <head> para aplicar antes de desenhar a página.
(function () {
  const KEY = 'tema';
  const OPTIONS = [
    ['light', 'Tema claro', ['M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41', 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z']],
    ['dark', 'Tema escuro', ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z']],
    ['system', 'Tema do sistema', ['M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M8 21h8', 'M12 17v4']],
  ];
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;

  // localStorage pode estar bloqueado: nesse caso a escolha vale só enquanto a página está aberta
  let choice = 'system';
  try { choice = localStorage.getItem(KEY) || 'system'; } catch (e) { /* segue com o padrão */ }

  function apply() {
    const dark = choice === 'dark' || (choice === 'system' && media.matches);
    root.classList.toggle('cds-theme-dark', dark);
    document.querySelectorAll('[data-theme-option]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeOption === choice)));
    window.dispatchEvent(new CustomEvent('themechange'));
  }

  function icon(paths) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    const attrs = { viewBox: '0 0 24 24', width: '16', height: '16', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
    Object.entries(attrs).forEach(([k, v]) => svg.setAttribute(k, v));
    paths.forEach((d) => {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    });
    return svg;
  }

  apply();
  media.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-theme-switch]').forEach((box) => {
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', 'Tema');
      OPTIONS.forEach(([value, label, paths]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.themeOption = value;
        button.title = label;
        button.setAttribute('aria-label', label);
        button.append(icon(paths));
        button.addEventListener('click', () => {
          choice = value;
          try { localStorage.setItem(KEY, value); } catch (e) { /* segue sem salvar */ }
          apply();
        });
        box.append(button);
      });
    });
    apply();
  });
}());
