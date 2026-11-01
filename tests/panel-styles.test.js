const assert = require("assert");
const styles = require("../uxp/panel-styles");

function declarations(selector) {
  const rules = Array.from(styles.matchAll(/([^{}]+)\{([^{}]*)\}/g));
  const matches = rules.filter((rule) => rule[1].split(",").map((part) => part.trim()).includes(selector));
  assert(matches.length, `missing CSS rule: ${selector}`);
  return Object.fromEntries(matches.flatMap((rule) => rule[2].split(";").filter((part) => part.trim())
    .map((part) => {
      const colon = part.indexOf(":");
      return [part.slice(0, colon).trim(), part.slice(colon + 1).trim()];
    })));
}

const panel = declarations(".ok-record-panel");
assert.strictEqual(panel.width, "100%");
assert.strictEqual(panel.height, "100vh");
assert.strictEqual(panel["overflow-y"], "auto", "short panels must scroll instead of compressing fields");
assert.strictEqual(panel["max-width"], "none");
assert.strictEqual(panel.background, "#1e1e1e");
assert.strictEqual(panel.padding, "10px", "the compact panel must reserve its small-screen content width");
assert.strictEqual(declarations("body").cursor, "default");

const fonts = declarations("body *")["font-family"];
assert(fonts.includes('"Microsoft YaHei"'), "Chinese labels need an explicit Windows family");
assert(fonts.includes('"PingFang SC"'), "Chinese labels need an explicit macOS family");

// Native buttons, presets and numeric editors own their surfaces and interaction states.
for (const rule of styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  if (!/ok-record-(?:number-input|preset-select|group-toggle(?=[\s:.,]|$)|[\w-]*(?:button|badge)(?=[\s:.,]|$))/.test(rule[1])) {
    continue;
  }
  const customChrome = /(?:^|;)\s*(?:appearance|-webkit-appearance|background(?:-color)?|border|border-color|border-radius|box-shadow|transition)\s*:/m;
  assert(!customChrome.test(rule[2]),
    `native control chrome must not be repainted by panel CSS: ${rule[1].trim()}`);
  assert(!/:(?:hover|focus|active)/.test(rule[1]), "native focus/press feedback must stay with the host");
}
for (const retired of ["ok-record-preset-menu", "ok-record-preset-arrow", "ok-record-preset-option",
  "ok-record-number-editor", "ok-record-number-value", "ok-record-number-display", "ok-record-number-control",
  "ok-record-control-disabled", "ok-record-button-label"]) {
  assert(!styles.includes(retired), `retired custom widget styles must be removed: ${retired}`);
}

assert.strictEqual(declarations(".ok-record-quality-field")["flex-wrap"], "wrap");
assert.strictEqual(declarations(".ok-record-quality-controls")["flex-wrap"], "wrap",
  "preset fields must remain usable in narrow panels");
assert.strictEqual(declarations(".ok-record-quality-option .ok-record-preset-select").width, "88px");
const numericInput = declarations(".ok-record-number-input");
assert.strictEqual(numericInput.width, "60px", "all numeric fields must use the accepted compact width");
assert.strictEqual(numericInput.flex, "0 0 60px", "numeric fields must retain the same width in flex rows");
for (const retiredWidth of [".ok-record-short-number", ".ok-record-duration-second"]) {
  assert(!styles.includes(retiredWidth), "minute and second fields must not override the common numeric width");
}
for (const property of ["opacity", "visibility", "display", "position", "z-index", "pointer-events"]) {
  assert.strictEqual(numericInput[property], undefined,
    "native editing must remain visible and directly clickable in the normal layout");
}
assert.strictEqual(declarations(".ok-record-field").flex, "0 0 auto");
assert.strictEqual(declarations(".ok-record-field-controls").gap, "0",
  "input/unit layout must keep the UXP-supported explicit spacing path");
for (const selector of [".ok-record-timer-status-button", ".ok-record-record-status-button",
  ".ok-record-step-status-button", ".ok-record-export-status-button"]) {
  const button = declarations(selector);
  assert.strictEqual(button.height, "36px", "primary actions must fit the compact layout");
  assert.strictEqual(button["font-size"], "14px");
  assert.strictEqual(button["line-height"], "20px");
}
assert.strictEqual(declarations(".ok-record-group-title")["font-size"], "16px");
assert.strictEqual(declarations(".ok-record-group-toggle")["font-size"], "16px");
assert.strictEqual(declarations(".ok-record-group-toggle-icon")["pointer-events"], "none");
assert.strictEqual(declarations(".ok-record-timer-status-button")["min-width"], "180px",
  "the update badge must not compress the painting timer into an unreadable narrow button");
for (const selector of [".ok-record-recording-button-row-gap", ".ok-record-recording-input-row-gap",
  ".ok-record-export-button-row-gap", ".ok-record-export-input-row-gap"]) {
  assert.strictEqual(declarations(selector).height, "6px", "compact rows must use the explicit small spacing path");
}

const hiddenBadge = ".ok-record-update-badge-slot:not(.ok-record-update-badge-slot-visible)";
assert.strictEqual(declarations(hiddenBadge).display, "none", "no update must remove the entire badge slot from layout");
assert.strictEqual(declarations(".ok-record-update-badge-slot").flex, "0 0 auto",
  "the update badge must reserve only its own width");
assert(!styles.includes("ok-record-update-badge-balance-slot"), "the compact timer must not retain an empty balance slot");
assert.strictEqual(declarations(".ok-record-update-dialog").display, "none");
assert.strictEqual(declarations(".ok-record-update-dialog-visible").display, "flex");
assert.strictEqual(declarations(".ok-record-export-notice-body")["user-select"], "text");
assert.strictEqual(declarations(".ok-record-export-notice-body")["white-space"], "pre-wrap");
assert.strictEqual(declarations(".ok-record-export-success-dialog")["max-width"], "100%");
assert.strictEqual(declarations(".ok-record-export-success-actions > * + *")["margin-left"], "8px");
assert.strictEqual(declarations(".ok-record-export-progress-track").height, "6px");
assert.strictEqual(declarations(".ok-record-export-progress-fill").background, "#9db7ff");
console.log("panel-styles tests passed");
