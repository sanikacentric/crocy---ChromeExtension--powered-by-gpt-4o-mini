// background.js - Crocy Service Worker

chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ tabId: tab.id });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {

  if (message.type === "GET_PAGE_CONTENT") {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      if (!tabs[0]) { sendResponse({ success: false, error: 'No active tab' }); return; }
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId: tabs[0].id },
          func: extractPageContent
        });
        sendResponse({ success: true, data: results[0].result });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
    });
    return true;
  }

  // FIX: Was using func: navigatePage which called clickElement — but clickElement is NOT
  // serialized alongside navigatePage when injected, causing ReferenceError in the page.
  // Fix: Use clickElement directly (it is self-contained with forceClick/findAndClickByText inside it).
  if (message.type === "NAVIGATE_TAB") {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      if (!tabs[0]) { sendResponse({ success: false, error: 'No active tab' }); return; }
      try {
        const result = await chrome.scripting.executeScript({
          target: { tabId: tabs[0].id },
          func: clickElement,
          args: [null, message.instruction, message.fallbackText]
        });
        sendResponse({ success: true, data: result[0].result });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
    });
    return true;
  }

  if (message.type === "CLICK_ELEMENT") {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      if (!tabs[0]) { sendResponse({ success: false, error: 'No active tab' }); return; }
      try {
        const result = await chrome.scripting.executeScript({
          target: { tabId: tabs[0].id },
          func: clickElement,
          args: [message.selector || null, message.text, message.fallbackText]
        });
        sendResponse({ success: true, data: result[0].result });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
    });
    return true;
  }

  if (message.type === "FILL_SEARCH") {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      if (!tabs[0]) { sendResponse({ success: false, error: 'No active tab' }); return; }
      try {
        const result = await chrome.scripting.executeScript({
          target: { tabId: tabs[0].id },
          func: fillSearchInput,
          args: [message.query]
        });
        sendResponse({ success: true, data: result[0].result });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
    });
    return true;
  }

});

// ─── INJECTED FUNCTIONS ──────────────────────────────────────────────────────
// These are serialized and injected into the active page via executeScript.
// IMPORTANT: Each function must be fully self-contained — no cross-function calls
// at the top level. (Helper functions must be defined INSIDE the function that uses them.)

function extractPageContent() {
  const title = document.title;
  const url = window.location.href;
  const domain = window.location.hostname;

  // Visible body text — enough for AI context without token overflow
  const bodyText = (document.body.innerText || '').replace(/\s+/g, ' ').substring(0, 8000);

  // Tables (useful for ERP/invoice apps)
  const tables = [];
  document.querySelectorAll('table').forEach((table, i) => {
    if (i < 3) tables.push(table.innerText.substring(0, 1000));
  });

  // Navigation items
  const navItems = [];
  document.querySelectorAll("nav a, [role='tab'], .tab, .nav-item, .menu-item").forEach(el => {
    const t = (el.innerText || '').trim();
    if (t) navItems.push(t);
  });

  // Headings
  const headings = [];
  document.querySelectorAll('h1, h2, h3').forEach(h => {
    const t = (h.innerText || '').trim();
    if (t) headings.push(t);
  });

  // List items — critical for job boards (LinkedIn cards are <li> elements)
  const listItems = [];
  document.querySelectorAll('li').forEach((li, i) => {
    if (i >= 60) return;
    const t = (li.innerText || '').replace(/\s+/g, ' ').trim();
    if (t && t.length > 5) listItems.push(t.substring(0, 120));
  });

  // All visible interactable elements — assigned unique crocy IDs for the AI to reference
  const interactables = [];
  let counter = 1;
  const seen = new Set();
  document.querySelectorAll(
    "button, a, input[type='submit'], [role='button'], [role='link'], [role='tab'], [role='menuitem'], [role='option']"
  ).forEach((el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || el.offsetWidth === 0) return;

    const rawText = (
      el.innerText ||
      el.value ||
      el.textContent ||
      el.getAttribute('aria-label') ||
      el.getAttribute('title') || ''
    ).replace(/\s+/g, ' ').trim();

    if (!rawText || rawText.length < 2) return;
    if (interactables.length >= 400) return;
    if (seen.has(rawText.substring(0, 40))) return; // deduplicate near-identical labels
    seen.add(rawText.substring(0, 40));

    const crocyId = `crocy-idx-${counter++}`;
    el.setAttribute('data-crocy-id', crocyId);
    interactables.push(`${crocyId} : ${rawText.substring(0, 80)}`);
  });

  return { title, url, domain, bodyText, tables, navItems, headings, listItems, interactables };
}

// clickElement — fully self-contained (forceClick and findAndClickByText defined inside)
// This is what gets serialized and injected. Never call external functions from here.
function clickElement(selector, textOrId, fallbackText) {

  function forceClick(el) {
    el.click();
    el.dispatchEvent(new MouseEvent('mousedown', { view: window, bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('mouseup',   { view: window, bubbles: true, cancelable: true }));

    // Walk up the DOM to find the real clickable wrapper
    let target = el;
    while (
      target && target !== document.body &&
      target.tagName !== 'A' &&
      target.tagName !== 'BUTTON' &&
      target.getAttribute('role') !== 'link' &&
      target.getAttribute('role') !== 'button'
    ) {
      target = target.parentElement;
    }
    if (!target || target === document.body) target = el;

    target.dispatchEvent(new MouseEvent('mousedown', { view: window, bubbles: true, cancelable: true }));
    target.dispatchEvent(new MouseEvent('mouseup',   { view: window, bubbles: true, cancelable: true }));
    target.click();

    // Force navigation for plain <a> tags (bypasses SPA router interception)
    if (target.tagName === 'A' && target.href && !target.href.startsWith('javascript:')) {
      setTimeout(() => { window.location.href = target.href; }, 150);
    }

    return (target.innerText || el.innerText || 'Element').substring(0, 60);
  }

  function findAndClickByText(text) {
    const lowerText = text.toLowerCase().trim();

    function tryRedirect(node) {
      if (node.tagName === 'A' && node.href && !node.href.startsWith('javascript:')) {
        setTimeout(() => { window.location.href = node.href; }, 50);
        return true;
      }
      const parent = node.closest('a');
      if (parent && parent.href && !parent.href.startsWith('javascript:')) {
        setTimeout(() => { window.location.href = parent.href; }, 50);
        return true;
      }
      return false;
    }

    // Bidirectional fuzzy match: handles singular/plural ("Calendar"/"Calendars"),
    // partial labels ("Community Events" matched by "Events"), and exact matches.
    function scores(elText, aria) {
      if (!elText && !aria) return 0;
      const et = elText || '';
      const ar = aria  || '';
      // Exact match — highest priority
      if (et === lowerText || ar === lowerText) return 3;
      // One contains the other (bidirectional)
      if (lowerText.length >= 2) {
        if (et.includes(lowerText) || lowerText.includes(et)) return 2;
        if (ar.includes(lowerText) || lowerText.includes(ar)) return 2;
      }
      // Word-boundary: every word in lowerText appears in elText
      const queryWords = lowerText.split(/\s+/).filter(w => w.length > 2);
      if (queryWords.length > 0 && queryWords.every(w => et.includes(w))) return 1;
      return 0;
    }

    const interactive = Array.from(document.querySelectorAll(
      "a, button, [role='button'], [role='link'], [role='tab'], [role='menuitem'], input[type='submit']"
    ));

    // Collect scored matches, pick best
    let best = null, bestScore = 0;
    for (const el of interactive) {
      const elText  = (el.innerText  || el.textContent || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const ariaLbl = (el.getAttribute('aria-label') || '').toLowerCase().trim();
      const s = scores(elText, ariaLbl);
      if (s > bestScore) { bestScore = s; best = el; }
    }

    if (best && bestScore > 0) {
      const clicked = forceClick(best);
      tryRedirect(best);
      return { success: true, element: clicked, clicked: true };
    }

    // Desperation pass — leaf-node text (catches text inside spans/divs)
    const all = Array.from(document.querySelectorAll('*'));
    for (const el of all) {
      if (el.children.length === 0) {
        const elText = (el.innerText || el.textContent || '').toLowerCase().trim();
        if (elText && (elText.includes(lowerText) || lowerText.includes(elText)) && elText.length > 1) {
          const clicked = forceClick(el);
          tryRedirect(el);
          return { success: true, element: clicked, clicked: true };
        }
      }
    }

    return { success: false };
  }

  // --- Main logic ---
  if (selector) {
    const el = document.querySelector(selector);
    if (el) {
      const clicked = forceClick(el);
      return { success: true, element: clicked, clicked: true };
    }
  }

  if (textOrId) {
    // Sanitize: strip quotes, brackets, extra whitespace (AI occasionally adds these)
    const cleanId = textOrId.replace(/['"\[\]]/g, '').trim();

    // Try our assigned crocy ID first
    if (cleanId.startsWith('crocy-idx-')) {
      const exactEl = document.querySelector(`[data-crocy-id="${cleanId}"]`);
      if (exactEl) {
        const clicked = forceClick(exactEl);
        return { success: true, element: clicked, clicked: true };
      }
      // ID was wiped by SPA re-render — fall through to text search using fallbackText
    }

    // Text-based fallback (handles SPA re-renders and non-ID commands)
    return findAndClickByText(fallbackText || textOrId);
  }

  return { success: false };
}

// fillSearchInput — improved selector coverage for LinkedIn, Google, weather sites, etc.
function fillSearchInput(query) {
  const selectors = [
    "input[type='search']",
    "input[role='combobox']",
    "input[role='searchbox']",
    "input[aria-label*='Search' i]",
    "input[aria-label*='Find' i]",
    "input[placeholder*='Search' i]",
    "input[placeholder*='search' i]",
    "input[placeholder*='Find' i]",
    "input[placeholder*='Type' i]",
    "input[type='text']",
    "textarea[placeholder*='search' i]"
  ];

  for (const sel of selectors) {
    const inputs = Array.from(document.querySelectorAll(sel));
    for (const input of inputs) {
      const style = window.getComputedStyle(input);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      input.focus();
      // React/Vue-compatible value setter
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
      if (nativeInputValueSetter) nativeInputValueSetter.set.call(input, query);
      else input.value = query;
      input.dispatchEvent(new Event('input',  { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown',  { key: 'Enter', keyCode: 13, bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', keyCode: 13, bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keyup',    { key: 'Enter', keyCode: 13, bubbles: true }));
      const form = input.closest('form');
      if (form) form.dispatchEvent(new Event('submit', { bubbles: true }));
      return { success: true };
    }
  }

  return { success: false };
}
