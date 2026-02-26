// Simple test to verify the logic in background.js without Chrome APIs
const fs = require('fs');

// Read background.js to text
const bgCode = fs.readFileSync('background.js', 'utf8');

// We need a tiny DOM environment to test the extraction and click
const jsdom = require('jsdom');
const { JSDOM } = jsdom;

const html = `
<!DOCTYPE html>
<html>
<body>
  <div role="button" aria-label="First Repository">
     <span class="icon"></span>
     <span class="text">A2A_UCP_MultiBrand_MultiAgentic_Project</span>
  </div>
  <a href="/some/path">
     <span>dermscreener_AI--MedGemma-Google---Kaggle</span>
  </a>
</body>
</html>
`;

const dom = new JSDOM(html, { runScripts: "dangerously" });
const window = dom.window;
const document = window.document;

// Inject background functions into the mock DOM window
window.eval(bgCode + `
  window.extractPageContent = extractPageContent;
  window.clickElement = clickElement;
  window.forceClick = forceClick;
  window.findAndClickByText = findAndClickByText;
`);

// 1. Run Extraction
const pageData = window.extractPageContent();
console.log("--- Extracted Interactables ---");
console.log(pageData.interactables);

// 2. Simulate AI Command
// AI wants to click the first repo, it sees the ID in the list
const targetSnippet = pageData.interactables[0];
const targetIdMatch = targetSnippet.match(/\[(crocy-idx-\d+)\]/);
const targetId = targetIdMatch ? targetIdMatch[1] : null;

console.log("\n--- AI Attempting Click ---");
console.log("AI Output Command: [[ACTION:CLICK:[" + targetId + "]]]");

// We intercept that in sidepanel.js string parsing
const simulatedPayloadFromRegex = "[" + targetId + "]";

// 3. Run Click
const clickResult = window.clickElement(null, simulatedPayloadFromRegex);

console.log("Click Event Result: ", clickResult);

if (clickResult.success) {
    console.log("✅ TEST PASSED: Successfully found and clicked element by exact ID despite brackets.");
} else {
    console.log("❌ TEST FAILED: Could not click element.");
}
