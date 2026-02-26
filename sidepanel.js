// sidepanel.js - Crocy AI Browser Agent Logic

let userName   = '';
let userRole   = '';
let userSkills = '';
let openAIKey  = '';
let conversationHistory = [];
let currentPageData = null;

// ─── PAGE SCRIPT HELPERS ─────────────────────────────────────────────────────
// Call chrome.scripting.executeScript directly from the side panel — bypasses
// the MV3 background service worker (which can sleep and drop sendMessage responses).

async function runInPage(func, args = []) {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs[0]) throw new Error('No active tab');
  const results = await chrome.scripting.executeScript({ target: { tabId: tabs[0].id }, func, args });
  return results[0].result;
}

// ── Injected functions — each is fully self-contained (no external references) ──

function _extractPageContent() {
  const title = document.title, url = window.location.href, domain = window.location.hostname;
  const bodyText = (document.body.innerText || '').replace(/\s+/g, ' ').substring(0, 8000);
  const tables = [];
  document.querySelectorAll('table').forEach((t, i) => { if (i < 3) tables.push(t.innerText.substring(0, 1000)); });
  const navItems = [];
  document.querySelectorAll("nav a, [role='tab'], .tab, .nav-item, .menu-item").forEach(el => { const t = (el.innerText || '').trim(); if (t) navItems.push(t); });
  const headings = [];
  document.querySelectorAll('h1, h2, h3').forEach(h => { const t = (h.innerText || '').trim(); if (t) headings.push(t); });
  const listItems = [];
  document.querySelectorAll('li').forEach((li, i) => {
    if (i >= 60) return;
    const t = (li.innerText || '').replace(/\s+/g, ' ').trim();
    if (t && t.length > 5) listItems.push(t.substring(0, 120));
  });
  const interactables = [], seen = new Set();
  let counter = 1;
  document.querySelectorAll("button, a, input[type='submit'], [role='button'], [role='link'], [role='tab'], [role='menuitem'], [role='option']").forEach(el => {
    const s = window.getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || el.offsetWidth === 0) return;
    const rawText = (el.innerText || el.value || el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
    if (!rawText || rawText.length < 2 || interactables.length >= 400) return;
    if (seen.has(rawText.substring(0, 40))) return;
    seen.add(rawText.substring(0, 40));
    const crocyId = `crocy-idx-${counter++}`;
    el.setAttribute('data-crocy-id', crocyId);
    interactables.push(`${crocyId} : ${rawText.substring(0, 80)}`);
  });
  return { title, url, domain, bodyText, tables, navItems, headings, listItems, interactables };
}

function _clickElement(selector, textOrId, fallbackText) {
  // Walk up DOM to find the real clickable ancestor (avoids double-clicking when el is already a button)
  function forceClick(el) {
    let target = el;
    while (target && target !== document.body && target.tagName !== 'A' && target.tagName !== 'BUTTON' && target.getAttribute('role') !== 'link' && target.getAttribute('role') !== 'button') {
      target = target.parentElement;
    }
    if (!target || target === document.body) target = el;
    target.dispatchEvent(new MouseEvent('mousedown', { view: window, bubbles: true, cancelable: true }));
    target.dispatchEvent(new MouseEvent('mouseup',   { view: window, bubbles: true, cancelable: true }));
    target.click();
    // Also fire on the original child element if different (some SPA handlers live on child)
    if (el !== target) {
      el.dispatchEvent(new MouseEvent('mousedown', { view: window, bubbles: true, cancelable: true }));
      el.dispatchEvent(new MouseEvent('mouseup',   { view: window, bubbles: true, cancelable: true }));
      el.click();
    }
    if (target.tagName === 'A' && target.href && !target.href.startsWith('javascript:')) {
      setTimeout(() => { window.location.href = target.href; }, 150);
    }
    return (target.innerText || el.innerText || 'Element').substring(0, 60);
  }

  function findAndClickByText(text) {
    const lowerText = text.toLowerCase().trim();
    function tryRedirect(node) {
      if (node.tagName === 'A' && node.href && !node.href.startsWith('javascript:')) { setTimeout(() => { window.location.href = node.href; }, 50); return true; }
      const parent = node.closest('a');
      if (parent && parent.href && !parent.href.startsWith('javascript:')) { setTimeout(() => { window.location.href = parent.href; }, 50); return true; }
      return false;
    }
    function scores(et, ar) {
      if (!et && !ar) return 0;
      et = et || ''; ar = ar || '';
      if (et === lowerText || ar === lowerText) return 3;
      if (lowerText.length >= 2) {
        if (et.includes(lowerText) || lowerText.includes(et)) return 2;
        if (ar.includes(lowerText) || lowerText.includes(ar)) return 2;
      }
      const qw = lowerText.split(/\s+/).filter(w => w.length > 2);
      if (qw.length > 0 && qw.every(w => et.includes(w))) return 1;
      return 0;
    }
    let best = null, bestScore = 0;
    document.querySelectorAll("a, button, [role='button'], [role='link'], [role='tab'], [role='menuitem'], input[type='submit']").forEach(el => {
      const elText = (el.innerText || el.textContent || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const aria   = (el.getAttribute('aria-label') || '').toLowerCase().trim();
      const s = scores(elText, aria);
      if (s > bestScore) { bestScore = s; best = el; }
    });
    if (best && bestScore > 0) { const clicked = forceClick(best); tryRedirect(best); return { success: true, element: clicked, clicked: true }; }
    // Desperation pass — leaf text nodes
    for (const el of document.querySelectorAll('*')) {
      if (el.children.length === 0) {
        const elText = (el.innerText || el.textContent || '').toLowerCase().trim();
        if (elText && (elText.includes(lowerText) || lowerText.includes(elText)) && elText.length > 1) {
          const clicked = forceClick(el); tryRedirect(el); return { success: true, element: clicked, clicked: true };
        }
      }
    }
    return { success: false };
  }

  if (selector) { const el = document.querySelector(selector); if (el) return { success: true, element: forceClick(el), clicked: true }; }
  if (textOrId) {
    const cleanId = textOrId.replace(/['"\[\]]/g, '').trim();
    if (cleanId.startsWith('crocy-idx-')) {
      const exactEl = document.querySelector(`[data-crocy-id="${cleanId}"]`);
      if (exactEl) return { success: true, element: forceClick(exactEl), clicked: true };
    }
    return findAndClickByText(fallbackText || textOrId);
  }
  return { success: false };
}

function _fillSearchInput(query) {
  const selectors = ["input[type='search']","input[role='combobox']","input[role='searchbox']","input[aria-label*='Search' i]","input[aria-label*='Find' i]","input[placeholder*='Search' i]","input[placeholder*='search' i]","input[placeholder*='Find' i]","input[placeholder*='Type' i]","input[type='text']","textarea[placeholder*='search' i]"];
  for (const sel of selectors) {
    for (const input of document.querySelectorAll(sel)) {
      const style = window.getComputedStyle(input);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
      if (setter) setter.set.call(input, query); else input.value = query;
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

// ─── INIT ────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  // Microphone-permission helper tab
  if (window.location.search.includes('requestMic=true')) {
    document.body.innerHTML = `
      <div style="padding:40px;text-align:center;font-family:'DM Sans',sans-serif;color:white;background:#0a0c0f;height:100vh;">
        <h2 style="font-family:'Syne',sans-serif;font-size:32px;">🎤 Microphone Access</h2>
        <p style="margin-top:20px;color:#9aa3b0;font-size:16px;">Chrome requires microphone permission to be granted in a full tab.</p>
        <button id="grantBtn" style="margin-top:30px;padding:12px 24px;border:none;border-radius:8px;background:#00e5a0;cursor:pointer;font-weight:bold;font-size:16px;">Allow Microphone</button>
        <div id="status" style="margin-top:20px;color:#00e5a0;display:none;font-size:18px;">✅ Granted! Close this tab and continue in the Crocy side panel.</div>
      </div>
    `;
    document.getElementById('grantBtn').addEventListener('click', async () => {
      try {
        await navigator.mediaDevices.getUserMedia({ audio: true });
        document.getElementById('grantBtn').style.display = 'none';
        document.getElementById('status').style.display = 'block';
      } catch (err) {
        alert('Permission denied: ' + err);
      }
    });
    return;
  }

  await loadSettings();
  updatePageIndicator();
  setupSpeechRecognition();
  setInterval(updatePageIndicator, 3000);
});

// ─── SETTINGS LOAD ────────────────────────────────────────────────────────────

async function loadSettings() {
  const data = await chrome.storage.local.get(['userName', 'userRole', 'userSkills', 'openAIKey']);
  userName   = data.userName   || '';
  userRole   = data.userRole   || '';
  userSkills = data.userSkills || '';
  openAIKey  = data.openAIKey  || '';

  if (userName) showChat();

  if (openAIKey) {
    document.getElementById('apiBar').classList.add('hidden');
    document.getElementById('apiKeyInput').value = openAIKey;
  }
}

// ─── ONBOARDING ──────────────────────────────────────────────────────────────

document.getElementById('startBtn').addEventListener('click', () => {
  const nameInput = document.getElementById('nameInput');
  const name = nameInput.value.trim();
  if (!name) {
    nameInput.style.borderColor = 'var(--danger)';
    nameInput.focus();
    return;
  }
  userName = name;
  chrome.storage.local.set({ userName });
  showChat();
});

document.getElementById('nameInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('startBtn').click();
});

function showChat() {
  document.getElementById('onboarding').style.display = 'none';
  document.getElementById('chatContainer').classList.add('active');
  document.getElementById('userNameDisplay').textContent = userName;

  if (conversationHistory.length === 0) {
    const welcomeHtml = `Hi <strong>${userName}</strong>! 🐊 I'm Crocy, your AI browser agent.<br><br>
      I can see the page you're on right now and:
      <div class="content-card" style="margin-top:8px">
        <div class="content-card-body">
          <div class="item"><div class="item-dot"></div><div>Click any button, link, or section — on <em>any</em> site</div></div>
          <div class="item"><div class="item-dot"></div><div>Summarize pages — news, jobs, weather, dashboards</div></div>
          <div class="item"><div class="item-dot"></div><div>Search, navigate, and fill forms</div></div>
          <div class="item"><div class="item-dot"></div><div>Read job listings and tell you what's there</div></div>
        </div>
      </div>
      <br>Just tell me what to do!`;
    addMessage('crocy', welcomeHtml);
    speakText(`Hi ${userName}! I'm Crocy. I can see and interact with any page you're on. Just tell me what to do!`);
    showSuggestions(['Summarize this page', 'What can I click here?', 'Search for something']);
  }

  if (!openAIKey) document.getElementById('apiBar').classList.remove('hidden');
}

// ─── SETTINGS PANEL ──────────────────────────────────────────────────────────

document.getElementById('changeNameLink').addEventListener('click', () => {
  document.getElementById('onboarding').style.display = 'flex';
  document.getElementById('chatContainer').classList.remove('active');
  document.getElementById('nameInput').value = userName;
  conversationHistory = [];
});

document.getElementById('apiKeyLink').addEventListener('click', () => {
  document.getElementById('apiBar').classList.toggle('hidden');
});

document.getElementById('saveApiKey').addEventListener('click', () => {
  const key = document.getElementById('apiKeyInput').value.trim();
  if (key.startsWith('sk-')) {
    openAIKey = key;
    chrome.storage.local.set({ openAIKey });
    document.getElementById('apiBar').classList.add('hidden');
    addMessage('crocy', `✅ API key saved! I'm fully powered up now, <strong>${userName}</strong>.`);
  } else {
    document.getElementById('apiKeyInput').style.borderColor = 'var(--danger)';
  }
});

// ─── PAGE INDICATOR ───────────────────────────────────────────────────────────

async function updatePageIndicator() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0]) {
      const url = new URL(tabs[0].url);
      document.getElementById('pageDomain').textContent = url.hostname.replace('www.', '');
    }
  } catch (e) { /* ignore chrome:// tabs etc. */ }
}

// ─── CHAT INPUT ───────────────────────────────────────────────────────────────

const chatInput = document.getElementById('chatInput');
const sendBtn   = document.getElementById('sendBtn');

chatInput.addEventListener('input', () => {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 100) + 'px';
});

chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSend();
  }
});

sendBtn.addEventListener('click', handleSend);

// ─── CORE SEND HANDLER ────────────────────────────────────────────────────────

async function handleSend() {
  const text = chatInput.value.trim();
  if (!text) return;

  if (!openAIKey) {
    document.getElementById('apiBar').classList.remove('hidden');
    addMessage('crocy', `⚠️ Hey <strong>${userName}</strong>, I need your OpenAI API key to work. Please enter it above!`);
    return;
  }

  clearSuggestions();
  addMessage('user', text);
  chatInput.value = '';
  chatInput.style.height = 'auto';

  const thinkingId = addThinking();

  try {
    const pageData = await getPageContent();
    currentPageData = pageData;

    const response = await callCrocyAgent(text, pageData);
    removeThinking(thinkingId);
    await handleAgentResponse(response, text, pageData);
  } catch (e) {
    removeThinking(thinkingId);
    addMessage('crocy', `❌ Something went wrong: ${e.message}`);
  }
}

// ─── GET PAGE CONTENT ─────────────────────────────────────────────────────────

async function getPageContent() {
  try {
    return await runInPage(_extractPageContent);
  } catch (e) {
    return { title: 'Unknown', url: '', domain: '', bodyText: '', tables: [], navItems: [], headings: [], listItems: [], interactables: [] };
  }
}

// ─── OPENAI AGENT CALL ────────────────────────────────────────────────────────

async function callCrocyAgent(userMessage, pageData) {
  const domain = (pageData.domain || '').toLowerCase();

  // Site-type detection for tailored guidance
  const isJobSite = /linkedin|indeed|glassdoor|monster|ziprecruiter|simplyhired|dice\.com|careerbuilder|jobs\./.test(domain);
  const isGoogleSearch = domain.includes('google') && (pageData.url || '').includes('/search');
  const isNewsSite = /news|bbc|cnn|nytimes|reuters|techcrunch|theguardian/.test(domain);
  const isWeatherSite = /weather|forecast|accuweather|wunderground/.test(domain);

  // User profile context — critical for job matching
  const profileSection = [
    userRole   ? `- Role/Title: ${userRole}`     : '',
    userSkills ? `- Skills: ${userSkills}`        : '',
  ].filter(Boolean).join('\n');

  // Site-specific guidance injected into the prompt
  let siteGuidance = '';
  if (isJobSite) {
    siteGuidance = `
SITE TYPE: Job board (${domain})
- Scan the Page text and List items carefully for job listings (title, company, location, requirements).
- When user says "what jobs are here" or "jobs applicable for me" — list the jobs you find on the page. If the user has a Role/Skills profile, highlight which listings best match.
- When user says "click this job" or "open [job title]" — find that listing in the Clickable Elements list and use [[ACTION:CLICK:crocy-idx-N]].
- When user says "click [city]" or "filter by location" — find the location filter in Clickable Elements and click it.
- When user says "apply" — click the Apply button for the relevant job.
- Always give the user a short, scannable summary (job title, company, location, key requirements) before taking action.`;
  } else if (isGoogleSearch) {
    siteGuidance = `
SITE TYPE: Google Search results
- Scan Page text for search result titles, URLs, and snippets.
- When asked to summarize, list the top results clearly.
- When asked to click a result, find it in Clickable Elements and use [[ACTION:CLICK:crocy-idx-N]].
- When asked to search for something new, use [[ACTION:SEARCH:query]].`;
  } else if (isNewsSite) {
    siteGuidance = `
SITE TYPE: News site (${domain})
- Summarize the headlines and top stories visible on the page.
- When asked to open an article, find it in Clickable Elements and use [[ACTION:CLICK:crocy-idx-N]].`;
  } else if (isWeatherSite) {
    siteGuidance = `
SITE TYPE: Weather site (${domain})
- Extract temperature, conditions, forecast, and city info from the page text.
- When asked to click a city, find it in Clickable Elements and use [[ACTION:CLICK:crocy-idx-N]].`;
  }

  // Build interactables list — capped at 150 entries to avoid token overflow
  // (400 items × 80 chars = 32 000 chars which exceeds sensible prompt budgets)
  const interactablesText = (pageData.interactables || []).slice(0, 150).join('\n') || 'none';
  const listItemsText     = (pageData.listItems     || []).slice(0, 40).join(' | ').substring(0, 1500) || 'none';

  const systemPrompt = `You are Crocy, a smart and friendly AI browser agent. The user's name is "${userName}". Always address the user by name naturally.

USER PROFILE:
- Name: ${userName}
${profileSection || '- (No role/skills set — ask user if job matching is requested)'}

CURRENT PAGE CONTEXT:
- URL: ${pageData.url}
- Title: ${pageData.title}
- Site: ${pageData.domain}
- Navigation visible: ${(pageData.navItems || []).slice(0, 15).join(', ') || 'none'}
- Headings: ${(pageData.headings || []).slice(0, 8).join(' | ') || 'none'}
- List items (job cards, news items, etc.): ${listItemsText}
- Page text (first 4000 chars): ${(pageData.bodyText || '').substring(0, 4000)}
- Tables: ${(pageData.tables || []).slice(0, 2).join('\n---\n').substring(0, 600) || 'none'}

CLICKABLE ELEMENTS (ID : label — use EXACT ID in actions):
${interactablesText}
${siteGuidance}

ACTIONS — embed these tags directly in your response text when acting:
- [[ACTION:CLICK:crocy-idx-N]]     → Click/open an element using its exact ID from the list above
- [[ACTION:NAVIGATE:crocy-idx-N]]  → Follow a navigation link using its exact ID
- [[ACTION:SEARCH:query text]]     → Fill and submit the search box

⚠️ MANDATORY ACTION RULES — follow these without exception:
1. When the user asks to click, open, go to, navigate, select, or press something — you MUST include the [[ACTION:CLICK:...]] tag in your response. Do NOT just describe what you will do. Include the tag AND the natural language.
2. Find the element in the Clickable Elements list. Use its EXACT crocy-idx-N ID as the payload.
3. If you cannot find the element in the list, say "I can't see [X] in the clickable elements right now — try scrolling or tell me the exact label."
4. EXAMPLE: User says "click Calendars" → you say: "Sure, opening Calendars now! [[ACTION:CLICK:crocy-idx-7]]"
5. EXAMPLE: User says "go to the About page" → you say: "Taking you to About! [[ACTION:NAVIGATE:crocy-idx-12]]"
6. Never say "I'll take you to X" or "I'm clicking X" without the action tag — the tag is what makes it happen.

OTHER RULES:
- For summaries: extract key facts, numbers, and notable items as bullet points.
- Respond warmly and concisely. Use **bold** for key terms.
- Works on ANY website — municipal sites, LinkedIn, Google, news, weather, apps.`;

  conversationHistory.push({ role: 'user', content: userMessage });

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${openAIKey}`
    },
    body: JSON.stringify({
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: systemPrompt },
        ...conversationHistory.slice(-10)
      ],
      temperature: 0.2,   // lower = more reliable action-tag emission
      max_tokens: 1000
    })
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error?.message || 'OpenAI API error');
  }

  const data   = await res.json();
  const reply  = data.choices[0].message.content;
  conversationHistory.push({ role: 'assistant', content: reply });
  return reply;
}

// ─── HANDLE AGENT RESPONSE ────────────────────────────────────────────────────

async function handleAgentResponse(response, userMessage, pageData) {
  const actionPattern = /\[\[ACTION:([A-Z_]+):(.*?)\]\]/g;
  let match;
  const actions = [];

  while ((match = actionPattern.exec(response)) !== null) {
    let payload = match[2].trim();
    // Strip surrounding quotes the AI might add
    if ((payload.startsWith('"') && payload.endsWith('"')) ||
        (payload.startsWith("'") && payload.endsWith("'"))) {
      payload = payload.slice(1, -1);
    }
    actions.push({ type: match[1], payload });
  }

  const cleanResponse = response.replace(/\[\[ACTION:.*?\]\]/g, '').trim();

  speakText(cleanResponse);
  addMessage('crocy', parseResponseToHtml(cleanResponse));

  for (const action of actions) {
    await executeAction(action, pageData);
  }

  // ── SAFETY NET ────────────────────────────────────────────────────────────
  // If the user clearly wanted to click/navigate something but the AI forgot
  // to include an action tag, attempt the click directly from the user's words.
  if (actions.length === 0) {
    const clickTarget = extractClickIntent(userMessage);
    if (clickTarget) {
      // First try matching against the stored interactables list (most precise)
      let clicked = false;
      if (pageData.interactables && pageData.interactables.length > 0) {
        const lc = clickTarget.toLowerCase();
        const match = pageData.interactables.find(entry => {
          const label = (entry.split(' : ')[1] || '').toLowerCase();
          return label.includes(lc) || lc.includes(label);
        });
        if (match) {
          const id  = match.split(' : ')[0];
          const txt = match.split(' : ')[1] || clickTarget;
          let r;
          try { r = await runInPage(_clickElement, [null, id, txt]); } catch (e) { r = null; }
          if (r?.clicked) { showActionTag(`👆 Clicked: "${txt}"`, true); clicked = true; }
        }
      }
      // Fallback: pure text search on the live page
      if (!clicked) {
        let r2;
        try { r2 = await runInPage(_clickElement, [null, clickTarget, clickTarget]); } catch (e) { r2 = null; }
        if (r2?.clicked) showActionTag(`👆 Clicked: "${clickTarget}"`, true);
      }
    }
  }

  // Context-aware follow-up suggestions based on the site the user is on
  const domain = (pageData.domain || '').toLowerCase();
  if (/linkedin|indeed|glassdoor|monster|ziprecruiter/.test(domain)) {
    showSuggestions(['What jobs are on this page?', 'Apply to first job', 'Filter by remote']);
  } else if (domain.includes('google')) {
    showSuggestions(['Click first result', 'Search for something else', 'Summarize results']);
  } else if (/weather|forecast|accuweather/.test(domain)) {
    showSuggestions(["What's the forecast?", 'Click a city', 'Show hourly forecast']);
  } else if (/news|bbc|cnn|nytimes|reuters/.test(domain)) {
    showSuggestions(['Summarize top stories', 'Open first article', 'Find latest headlines']);
  } else if (/corcentric|supplier|erp|sap|oracle/.test(domain)) {
    showSuggestions(['Show pending invoices', 'Go to Orders tab', 'Find PO number']);
  } else {
    showSuggestions(['Summarize this page', 'What can I click here?', 'Find key info']);
  }
}

// ─── RESPONSE RENDERER ────────────────────────────────────────────────────────

function parseResponseToHtml(text) {
  text = text.replace(/CARD_START/g,  '<div class="content-card">');
  text = text.replace(/CARD_END/g,    '</div>');
  text = text.replace(/CARD_TITLE:([^\n]+)/g, '<div class="content-card-header">📋 $1</div><div class="content-card-body">');
  text = text.replace(/CARD_ITEMS:([^\n]+)/g, (_, items) =>
    items.split('|').map(i => `<div class="item"><div class="item-dot"></div><div>${i.trim()}</div></div>`).join('') + '</div>'
  );
  text = text.replace(/STATS:([^\n]+)/g, (_, stats) => {
    const rows = stats.split('|').map(s => {
      const [label, value] = s.split('=');
      return `<div class="stat-row"><span class="stat-label">${(label||'').trim()}</span><span class="stat-val highlight">${(value||'').trim()}</span></div>`;
    }).join('');
    return `<div class="content-card"><div class="content-card-body">${rows}</div></div>`;
  });
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\n\n/g, '<br><br>');
  text = text.replace(/\n/g,   '<br>');
  return text;
}

// ─── CLICK INTENT PARSER ──────────────────────────────────────────────────────
// Extracts what the user wants to click from natural language.
// Returns the target string, or null if no click intent detected.

function extractClickIntent(text) {
  const m = text.match(
    /(?:click(?:ing)?|open(?:ing)?|go(?:ing)?\s+to|navigate\s+to|select(?:ing)?|tap(?:ping)?|press(?:ing)?|take\s+me\s+to|show\s+me|visit)\s+(?:on\s+)?(?:the\s+)?["']?([^"'\n]{2,50})["']?/i
  );
  if (!m) return null;
  // Strip trailing noise words (section, page, tab, etc.)
  return m[1].replace(/\s+(?:section|page|tab|button|link|category|option|item|area|menu)$/i, '').trim();
}

// ─── EXECUTE ACTIONS ──────────────────────────────────────────────────────────

async function executeAction(action, pageData) {
  switch (action.type) {

    case 'NAVIGATE':
    case 'CLICK': {
      // Resolve fallback text from stored interactables (handles SPA re-renders wiping data-crocy-id)
      let fallbackText = action.payload;
      if (action.payload.startsWith('crocy-idx-') && pageData.interactables) {
        const item = pageData.interactables.find(i => i.startsWith(action.payload));
        if (item) fallbackText = item.split(' : ')[1] || action.payload;
      }

      let clickResult;
      try {
        clickResult = await runInPage(_clickElement, [null, action.payload, fallbackText]);
      } catch (e) {
        clickResult = { success: false };
      }

      const icon = action.type === 'NAVIGATE' ? '🔗' : '👆';
      showActionTag(`${icon} ${action.type === 'NAVIGATE' ? 'Navigated' : 'Clicked'}: "${fallbackText}"`, clickResult?.clicked || clickResult?.success);
      break;
    }

    case 'SEARCH': {
      let fillResult;
      try {
        fillResult = await runInPage(_fillSearchInput, [action.payload]);
      } catch (e) {
        fillResult = { success: false };
      }
      showActionTag(`🔍 Searching: "${action.payload}"`, fillResult?.success);
      break;
    }

    case 'GOOGLE_SEARCH': {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]) chrome.tabs.update(tabs[0].id, { url: `https://www.google.com/search?q=${encodeURIComponent(action.payload)}` });
      showActionTag(`🔍 Google: "${action.payload}"`, true);
      break;
    }
  }
}

// ─── ACTION TAG (feedback chip in last Crocy bubble) ──────────────────────────

function showActionTag(label, success) {
  // Query inside the side panel's own document
  const lastMsg = document.querySelector('.messages .message.crocy:last-child .bubble');
  if (!lastMsg) return;
  const tag = document.createElement('span');
  tag.className = 'action-tag';
  tag.innerHTML  = label;
  if (!success) tag.style.borderColor = 'rgba(255,77,109,0.4)';
  tag.style.marginTop  = '8px';
  tag.style.display    = 'inline-flex';
  lastMsg.appendChild(document.createElement('br'));
  lastMsg.appendChild(tag);
}

// ─── UI HELPERS ───────────────────────────────────────────────────────────────

function addMessage(role, html) {
  const messages = document.getElementById('messages');
  const msg = document.createElement('div');
  msg.className = `message ${role}`;

  const avatar = document.createElement('div');
  avatar.className = `avatar ${role}`;
  avatar.textContent = role === 'crocy' ? 'C' : (userName.charAt(0) || 'U').toUpperCase();

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.innerHTML  = html;

  msg.appendChild(avatar);
  msg.appendChild(bubble);
  messages.appendChild(msg);
  messages.scrollTop = messages.scrollHeight;
  return msg;
}

function addThinking() {
  const messages = document.getElementById('messages');
  const msg = document.createElement('div');
  msg.className = 'message crocy';
  msg.id = 'thinking-' + Date.now();

  const avatar = document.createElement('div');
  avatar.className = 'avatar crocy';
  avatar.textContent = 'C';

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.innerHTML  = '<div class="thinking"><span></span><span></span><span></span></div>';

  msg.appendChild(avatar);
  msg.appendChild(bubble);
  messages.appendChild(msg);
  messages.scrollTop = messages.scrollHeight;
  return msg.id;
}

function removeThinking(id) {
  const el = document.getElementById(id);
  if (el) el.remove();
}

function showSuggestions(chips) {
  const container = document.getElementById('suggestions');
  container.innerHTML = '';
  chips.forEach(chip => {
    const el = document.createElement('div');
    el.className = 'suggestion-chip';
    el.textContent = chip;
    el.addEventListener('click', () => {
      chatInput.value = chip;
      handleSend();
    });
    container.appendChild(el);
  });
}

function clearSuggestions() {
  document.getElementById('suggestions').innerHTML = '';
}

// ─── SPEECH SYNTHESIS ─────────────────────────────────────────────────────────

function speakText(text) {
  if (!('speechSynthesis' in window)) return;
  const spoken = text
    .replace(/\[\[ACTION:[^\]]+\]\]/g, '')
    .replace(/CARD_START|CARD_END/g, '')
    .replace(/CARD_TITLE:([^\n]+)/g, '$1.')
    .replace(/CARD_ITEMS:([^\n]+)/g, (_, items) => items.split('|').join('. '))
    .replace(/STATS:[^\n]+/g, '')
    .replace(/[*_~`<>]/g, '')
    .trim();
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(spoken);
  utterance.rate  = 1.0;
  utterance.pitch = 1.0;
  window.speechSynthesis.speak(utterance);
}

// ─── SPEECH RECOGNITION ───────────────────────────────────────────────────────

function setupSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const micBtn = document.getElementById('micBtn');

  if (!SpeechRecognition) {
    if (micBtn) micBtn.style.display = 'none';
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.continuous     = false;
  recognition.interimResults = true;
  recognition.lang           = 'en-US';
  let isListening = false;

  recognition.onstart = () => {
    isListening = true;
    micBtn.classList.add('listening');
    chatInput.placeholder = 'Listening...';
  };

  recognition.onend = () => {
    isListening = false;
    micBtn.classList.remove('listening');
    chatInput.placeholder = 'Ask Crocy anything about this page…';
    if (chatInput.value.trim().length > 0) handleSend();
  };

  recognition.onerror = (e) => {
    isListening = false;
    micBtn.classList.remove('listening');
    if (e.error === 'not-allowed') {
      chatInput.value = '';
      chatInput.placeholder = 'Opening mic permission tab...';
      setTimeout(() => {
        if (chrome && chrome.tabs) {
          chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html?requestMic=true') });
        }
      }, 1000);
    } else {
      chatInput.placeholder = 'Mic error: ' + e.error;
    }
  };

  recognition.onresult = (e) => {
    let transcript = '';
    for (let i = e.resultIndex; i < e.results.length; ++i) {
      transcript += e.results[i][0].transcript;
    }
    chatInput.value = transcript;
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 100) + 'px';
  };

  micBtn.addEventListener('click', () => {
    if (isListening) recognition.stop();
    else { chatInput.value = ''; recognition.start(); }
  });
}
