import './metrika.css';

// Analytics is opt-in and is never loaded in the editor or on preview hosts.
const counter = 114995848;
const origin = 'https://epilmaster.ru';
const storageKey = 'epil-master-analytics-v1';
const disableKey = 'disableYaCounter' + counter;
const goals = new Set(['booking_click', 'phone_click', 'telegram_click', 'max_click', 'quiz_start', 'quiz_success', 'price_view']);
let active = false;
let initialized = false;
let priceSeen = false;

function readChoice() {
  for (const kind of ['sessionStorage', 'localStorage']) {
    try {
      const value = window[kind].getItem(storageKey);
      if (value === 'accept' || value === 'reject') return value;
    } catch { /* Storage may be disabled in the browser. */ }
  }
  return null;
}

function saveChoice(value) {
  let saved = false;
  try { localStorage.setItem(storageKey, value); saved = true; } catch { /* optional */ }
  try { sessionStorage.setItem(storageKey, value); saved = true; } catch { /* optional */ }
  return saved;
}

export function reachGoal(name) {
  if (!active || !goals.has(name)) return;
  // Only a constant event identifier, never any form or quiz data.
  try { window.ym?.(counter, 'reachGoal', name); } catch { /* Analytics must not interrupt the site. */ }
}

function safeReferrer() {
  try {
    const ref = new URL(document.referrer);
    return /^https?:$/.test(ref.protocol) ? ref.origin + '/' : '';
  } catch { return ''; }
}

function loadCounter() {
  if (initialized) return;
  initialized = true;
  active = true;
  window[disableKey] = false;
  window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
  window.ym.l = Date.now();
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://mc.yandex.ru/metrika/tag.js?id=' + counter;
  script.referrerPolicy = 'strict-origin';
  document.head.append(script);
  window.ym(counter, 'init', {
    ssr: true, defer: true, webvisor: false, clickmap: false, trackLinks: false,
    ecommerce: false, accurateTrackBounce: true,
  });
  // Do not explicitly transmit arbitrary query strings, hashes or full referrer URLs.
  window.ym(counter, 'hit', origin + '/', { title: document.title, referer: safeReferrer() });
  const price = document.querySelector('#prices h2');
  if (price && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      if (active && !priceSeen && entries.some((entry) => entry.isIntersecting)) {
        priceSeen = true;
        reachGoal('price_view');
        observer.disconnect();
      }
    }, { threshold: 0.35 });
    observer.observe(price);
  }
}

function linkGoal(event) {
  if (!active) return;
  const a = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!a) return;
  let url;
  try { url = new URL(a.href, location.href); } catch { return; }
  if (url.protocol === 'tel:') return reachGoal('phone_click');
  if (url.protocol !== 'https:') return;
  const host = url.hostname;
  if (host === 'yclients.ru' || host.endsWith('.yclients.ru') || host === 'yclients.com' || host.endsWith('.yclients.com')) reachGoal('booking_click');
  else if (host === 't.me' || host === 'telegram.me') reachGoal('telegram_click');
  else if (host === 'max.ru' || host.endsWith('.max.ru')) reachGoal('max_click');
}

export function initMetrika({ preview = false } = {}) {
  if (preview || location.origin !== origin || !['/', '/index.html'].includes(location.pathname)) return;
  const existingPanel = document.getElementById('epil-analytics-notice');
  if (existingPanel) return existingPanel;
  window[disableKey] = true;
  const panel = document.createElement('aside');
  panel.id = 'epil-analytics-notice';
  panel.className = 'epil-analytics-notice';
  panel.setAttribute('aria-label', 'Настройки аналитики и cookies');
  panel.innerHTML = `<p>Мы хотим использовать Яндекс Метрику и аналитические cookies, чтобы улучшать сайт. Это необязательно для записи и прохождения теста. <a href="/privacy.html#analytics" target="_blank" rel="noopener">Подробнее о данных</a>.</p>
    <div class="epil-analytics-actions"><button type="button" data-choice="accept">Разрешить аналитику</button><button type="button" data-choice="reject">Отказаться</button></div>`;
  const settings = document.createElement('button');
  settings.type = 'button';
  settings.className = 'epil-analytics-settings';
  settings.textContent = 'Настройки cookies';
  const footer = document.querySelector('.foot a[href="./privacy.html"]')?.parentElement || document.querySelector('.foot') || document.body;
  footer.append(document.createElement('br'), settings);
  document.body.append(panel);
  const choice = readChoice();
  panel.hidden = choice !== null;
  settings.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) panel.querySelector('button').focus();
  });
  panel.addEventListener('click', (event) => {
    const value = event.target instanceof Element ? event.target.closest('button[data-choice]')?.dataset.choice : null;
    if (!['accept', 'reject'].includes(value)) return;
    const wasActive = active;
    saveChoice(value);
    panel.hidden = true;
    panel.closest('dialog')?.querySelector('#quiz-title')?.focus();
    if (value === 'accept') {
      try { loadCounter(); } catch { /* The website works without analytics. */ }
    } else {
      active = false;
      window[disableKey] = true;
      // A fresh document guarantees that the script is not initialized after refusal.
      if (wasActive && readChoice() !== 'accept') location.reload();
    }
  });
  document.addEventListener('click', linkGoal, true);
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey && event.newValue !== 'accept' && active) {
      active = false;
      window[disableKey] = true;
      saveChoice('reject');
      location.reload();
    }
  });
  if (choice === 'accept') {
    try { loadCounter(); } catch { /* The website works without analytics. */ }
  }
  return panel;
}
