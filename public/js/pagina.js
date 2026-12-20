'use strict';
document.querySelectorAll('.versao').forEach((v) => (v.textContent = window.APP_VERSAO || ''));
document.querySelector('[data-recarregar]')?.addEventListener('click', () => location.reload());
