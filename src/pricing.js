// Plan cards, wired to the backend's Stripe checkout.
//
//   GET  /api/plans           -> { plans: [{ slug, name, tagline, description, features[],
//                                  highlight, invite_only, active, prices: { term: { cents } } }] }
//   GET  /api/me              -> { user: null | {...} }
//   POST /api/codes/validate  { code, plan, term } -> { valid, type, percent_off, amount_off, error }
//   POST /checkout            { plan, term, code? } -> { url } (Stripe) or { error }
//
// If /api/plans can't be reached, the plan cards already in index.html stay as they are.

import { icons } from './icons.js';

const TERMS = ['quarter', 'half', 'lifetime'];           // the terms the site offers, in order
const TERM_LABEL = { month: '1 Month', quarter: '3 Months', half: '6 Months', lifetime: 'Lifetime' };
const TERM_PER = { month: '/ month', quarter: '/ 3 months', half: '/ 6 months', lifetime: 'one-time' };
const FAIL = 'Checkout unavailable — contact us on Discord';

const money = (cents) => '$' + (cents / 100).toFixed(0);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function getJSON(url, opts) {
  const res = await fetch(url, { credentials: 'same-origin', ...opts });
  // The backend sends errors as JSON with a 4xx status (a bad code is a 404), so read
  // any JSON reply; only a non-JSON reply counts as a failure.
  if (!(res.headers.get('content-type') || '').includes('json')) throw new Error(res.status);
  return res.json();
}
const postJSON = (url, body) =>
  getJSON(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function priceAfter(cents, code) {
  if (!code) return cents;
  if (code.type === 'gift') return 0;
  if (code.percent_off > 0) return Math.round(cents * (1 - code.percent_off / 100));
  if (code.amount_off > 0) return Math.max(0, cents - code.amount_off);
  return cents;
}

export async function mountPricing(container, { discord, signin }) {
  let plans, user;
  try {
    const [p, m] = await Promise.all([getJSON('/api/plans'), getJSON('/api/me').catch(() => ({ user: null }))]);
    plans = (p.plans || []).filter((x) => x.active !== false);
    user = m.user || null;
  } catch {
    return; // keep the static cards
  }
  if (!plans.length) return;

  container.innerHTML = '';
  plans.forEach((plan, i) => container.appendChild(card(plan, i)));

  function card(plan, i) {
    const terms = TERMS.filter((t) => plan.prices?.[t]);
    const state = { term: terms[0], code: null, codeText: '', busy: false, error: '' };
    const el = document.createElement('article');
    el.className = 'plan' + (plan.highlight || plan.invite_only ? ' plan-hot' : '') + ' reveal in';

    function render() {
      const price = plan.prices?.[state.term];
      const cents = price?.cents ?? 0;
      const final = priceAfter(cents, state.code);
      const canBuy = !plan.invite_only && cents > 0;
      const badge = plan.highlight ? 'Most popular' : plan.invite_only ? 'Private' : '';

      el.innerHTML = `
        <p class="plan-kicker">Tier ${String(i + 1).padStart(2, '0')} · ${esc(plan.tagline)}${badge ? ` <span class="badge">${badge}</span>` : ''}</p>
        <h3>${esc(plan.name)}</h3>
        <p class="plan-sub">${esc(plan.description)}</p>
        ${terms.length > 1 ? `<div class="terms" role="tablist">${terms.map((t) => `
          <button type="button" role="tab" data-term="${t}" aria-selected="${t === state.term}">
            ${TERM_LABEL[t]}${t === 'lifetime' ? '<small>Best value</small>' : ''}
          </button>`).join('')}</div>` : ''}
        <div class="price">
          ${final !== cents ? `<s class="was">${money(cents)}</s>` : ''}
          <span class="amt">${cents ? money(final) : '—'}</span>
          <span class="per">${cents ? TERM_PER[state.term] : ''}</span>
        </div>
        <ul class="ticks">${(plan.features || []).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
        ${canBuy ? `
          <form class="code" ${state.code ? 'data-ok' : ''}>
            <input name="code" placeholder="Discount code" autocomplete="off" spellcheck="false" value="${esc(state.codeText)}" ${state.code ? 'readonly' : ''}>
            <button type="submit" class="btn btn-ghost btn-sm">${state.code ? 'Remove' : 'Apply'}</button>
          </form>` : ''}
        ${state.error ? `<p class="plan-err">${esc(state.error)}</p>` : ''}
        ${canBuy
          ? `<button type="button" class="btn ${plan.highlight ? 'btn-violet' : 'btn-light'} btn-block buy" ${state.busy ? 'disabled' : ''}>
               ${state.busy ? 'Opening checkout…' : user ? `Buy ${esc(plan.name.split(' ')[0])}` : 'Sign in to buy'} ${icons.arrow}
             </button>`
          : `<a class="btn btn-violet btn-block" href="${discord}" target="_blank" rel="noopener">
               ${cents > 0 ? 'Request access on Discord' : 'Get a quote on Discord'} ${icons.arrow}
             </a>`}
      `;
    }

    el.addEventListener('click', async (e) => {
      const tab = e.target.closest('[data-term]');
      if (tab) {
        state.term = tab.dataset.term;
        state.error = '';
        // A code may only apply to some terms: check it again for the new one.
        if (state.code) await applyCode(state.codeText);
        render();
        return;
      }
      if (e.target.closest('.buy')) buy();
    });

    el.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.code) {
        state.code = null; state.codeText = ''; state.error = '';
        render();
        return;
      }
      await applyCode(new FormData(e.target).get('code'));
      render();
    });

    async function applyCode(raw) {
      const code = String(raw || '').trim().toUpperCase();
      if (!code) return;
      state.codeText = code;
      try {
        const r = await postJSON('/api/codes/validate', { code, plan: plan.slug, term: state.term });
        if (r.valid) { state.code = r; state.error = ''; }
        else { state.code = null; state.error = r.error || 'Invalid code'; }
      } catch {
        state.code = null;
        state.error = 'Could not validate code';
      }
    }

    async function buy() {
      if (!user) { location.href = signin; return; }
      state.busy = true; state.error = '';
      render();
      try {
        const body = { plan: plan.slug, term: state.term };
        if (state.code) body.code = state.codeText;
        const r = await postJSON('/checkout', body);
        if (r.url) { location.href = r.url; return; }
        state.error = r.error || FAIL;
      } catch {
        state.error = FAIL;
      }
      state.busy = false;
      render();
    }

    render();
    return el;
  }
}
