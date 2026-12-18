import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import './style.css';
import { mountParticleLogo } from './particle-logo.js';
import { icons } from './icons.js';
import { mountPricing } from './pricing.js';

// Where the buttons go. Change these if the backend routes move.
const LINKS = {
  discord: 'https://discord.gg/voidbyp',
  signin: '/auth/discord',
  dashboard: '/dashboard',
};
for (const a of document.querySelectorAll('a[data-link]')) {
  const href = LINKS[a.dataset.link];
  if (href) a.href = href;
  if (/^https?:/.test(a.href) && !a.href.startsWith(location.origin)) {
    a.target = '_blank';
    a.rel = 'noopener';
  }
}

// Inline icons.
for (const el of document.querySelectorAll('i.ico[data-ico]')) {
  el.outerHTML = icons[el.dataset.ico] || '';
}

// Plan cards: live plans, prices, discount codes and Stripe checkout from the backend.
const plans = document.getElementById('plans');
if (plans) mountPricing(plans, LINKS);

// Signed in? Swap "Sign in" for "Dashboard".
fetch('/api/me', { credentials: 'same-origin' })
  .then((r) => (r.ok ? r.json() : null))
  .then((me) => {
    if (!me?.user) return;
    for (const a of document.querySelectorAll('a[data-link="signin"]')) {
      a.href = LINKS.dashboard;
      a.lastChild.textContent = ' Dashboard';
    }
  })
  .catch(() => {});

// The void particle logo.
const logo = document.getElementById('void-logo');
if (logo) mountParticleLogo(logo, { src: '/logo.png', fill: 0.58 });

// Mobile menu.
const nav = document.querySelector('.nav');
const toggle = document.querySelector('.nav-toggle');
toggle?.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  toggle.setAttribute('aria-expanded', String(open));
});
nav?.addEventListener('click', (e) => {
  if (e.target.closest('a')) {
    nav.classList.remove('open');
    toggle?.setAttribute('aria-expanded', 'false');
  }
});

// Nav gets a backing once the page scrolls.
const onScroll = () => document.body.classList.toggle('scrolled', scrollY > 12);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

// Only one FAQ answer open at a time.
const faqs = [...document.querySelectorAll('.faq details')];
for (const d of faqs) {
  d.addEventListener('toggle', () => {
    if (d.open) for (const other of faqs) if (other !== d) other.open = false;
  });
}

// Fade sections in as they scroll into view.
const reveal = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (e.isIntersecting) {
      e.target.classList.add('in');
      reveal.unobserve(e.target);
    }
  }
}, { threshold: 0.12 });
for (const el of document.querySelectorAll('.window, .plan, .card, .faq, .cta, .section-head')) {
  el.classList.add('reveal');
  reveal.observe(el);
}

document.getElementById('year').textContent = new Date().getFullYear();
