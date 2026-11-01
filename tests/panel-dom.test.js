const assert = require("assert");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const panelDom = require(path.join(repoRoot, "uxp", "panel-dom.js"));
const { MockDocument, MockEvent, hasClass, textOf } = require("./helpers/mock-dom");

function installMockDom() {
  const document = new MockDocument();
  global.document = document;
  global.Event = MockEvent;
  return { document };
}

function testStructuralHelpers() {
  installMockDom();

  const parent = document.createElement("div");
  const first = document.createElement("span");
  const second = document.createElement("span");
  assert.strictEqual(panelDom.appendChildren(parent, [first, second]), parent);
  assert.deepStrictEqual(parent.children, [first, second]);
  panelDom.clearChildren(parent);
  assert.strictEqual(parent.children.length, 0, "clearChildren must remove all children");

  const spacer = panelDom.createSpacer("ok-record-field-label-gap");
  assert.strictEqual(spacer.tagName, "SPAN");
  assert(hasClass(spacer, "ok-record-field-label-gap"));
  assert.strictEqual(spacer.getAttribute("aria-hidden"), "true");

  const sectionGap = panelDom.createPanelSectionGap();
  assert.strictEqual(sectionGap.tagName, "DIV");
  assert(hasClass(sectionGap, "ok-record-panel-section-gap"));
}

function testFieldHelpers() {
  installMockDom();

  const secondField = panelDom.createSecondField({
    label: "采样间隔",
    value: 30,
    min: 1,
    max: 3600,
    step: 1,
  });
  assert(hasClass(secondField.field, "ok-record-field"));
  assert.strictEqual(textOf(secondField.field.querySelector(".ok-record-field-label")), "采样间隔");
  assert.strictEqual(secondField.input.value, "30");
  assert.strictEqual(secondField.input.tagName, "INPUT");
  assert.strictEqual(secondField.input.type, "text");
  assert.strictEqual(secondField.input.min, "1");
  assert.strictEqual(secondField.input.max, "3600");
  assert.strictEqual(secondField.input.getAttribute("aria-label"), "采样间隔");
  assert.strictEqual(textOf(secondField.field.querySelector(".ok-record-unit-label")), "秒");

  const durationField = panelDom.createMinuteSecondField({
    label: "视频时长",
    parts: { minutes: 2, seconds: 3.5 },
    minuteMax: 60,
    secondMax: 59.999,
    secondStep: 0.1,
  });
  assert.strictEqual(textOf(durationField.field.querySelector(".ok-record-field-label")), "视频时长");
  assert.strictEqual(durationField.minutesInput.value, "2");
  assert.strictEqual(durationField.secondsInput.value, "3.5");
  assert.strictEqual(durationField.minutesInput.className, secondField.input.className);
  assert.strictEqual(durationField.secondsInput.className, secondField.input.className,
    "all numeric inputs must use the same compact style");
  assert.deepStrictEqual(durationField.field.querySelectorAll(".ok-record-unit-label").map(textOf), ["分", "秒"]);
}

function testSelectAndGroupHelpers() {
  installMockDom();

  let changed = 0;
  const select = panelDom.createPresetSelect({
    title: "质量",
    value: "default",
    options: [
      { id: "low", label: "低" },
      { id: "default", label: "默认" },
    ],
    onChange: () => {
      changed += 1;
    },
  });
  assert.strictEqual(select.tagName, "SELECT");
  assert.deepStrictEqual(select.children.map((node) => [node.tagName, node.value, textOf(node)]),
    [["OPTION", "low", "低"], ["OPTION", "default", "默认"]]);
  assert.strictEqual(select.title, "质量");
  assert.strictEqual(select.getAttribute("aria-label"), "质量");
  assert.strictEqual(select.value, "default");
  select.value = "low";
  assert.strictEqual(changed, 0, "programmatic value synchronization must not emit a user change");
  select.dispatchEvent(new MockEvent("change"));
  assert.strictEqual(changed, 1, "native change events must reach the settings owner");
  select.disabled = true;
  assert.strictEqual(select.disabled, true);
  assert.strictEqual(select.dispose, undefined, "native menus need no plugin teardown");

  const inline = panelDom.createInlineSelectControl("分辨率", select);
  assert(hasClass(inline, "ok-record-quality-option"));
  assert.strictEqual(textOf(inline.querySelector(".ok-record-quality-option-label")), "分辨率");
  assert(hasClass(inline.querySelector(".ok-record-quality-option-gap"), "ok-record-quality-option-gap"));

  const child = document.createElement("button");
  const titledGroup = panelDom.createPanelGroup("录制设置", [child]);
  assert.strictEqual(titledGroup.tagName, "SECTION");
  assert.strictEqual(textOf(titledGroup.querySelector(".ok-record-group-title-text")), "录制设置");
  assert.strictEqual(titledGroup.querySelectorAll(".ok-record-group-title-rule").length, 2);
  assert.strictEqual(titledGroup.querySelectorAll(".ok-record-group-title-rule")[0].getAttribute("aria-hidden"), "true");
  assert(titledGroup.querySelector(".ok-record-group-body"), "group must render a body node");

  const untitledGroup = panelDom.createPanelGroup("", [document.createElement("div")], { showTitle: false });
  assert.strictEqual(untitledGroup.querySelector(".ok-record-group-title"), null);
  assert(untitledGroup.querySelector(".ok-record-group-body"), "untitled group must still render a body node");
}

function testCollapsibleGroupPreservesControls() {
  installMockDom();
  const expandedChanges = [];
  let valueChanges = 0;
  const field = panelDom.createSecondField({
    label: "每帧停留", value: "0.909", min: 0.000001, max: 3600, step: 0.001,
    onChange: () => { valueChanges += 1; },
  });
  const group = panelDom.createPanelGroup("导出设置", [field.field], {
    collapsible: true,
    id: "test-export-settings",
    expanded: false,
    onExpandedChange: (expanded) => expandedChanges.push(expanded),
  });
  document.body.appendChild(group);
  const body = group.querySelector(".ok-record-group-body");
  const toggle = group.querySelector(".ok-record-group-toggle");
  assert.strictEqual(toggle.tagName, "SP-BUTTON", "folding must use the native button activation path");
  assert.notStrictEqual(toggle.getAttribute("quiet"), null);
  assert.strictEqual(toggle.getAttribute("variant"), "secondary");
  assert.strictEqual(textOf(toggle.querySelector(".ok-record-group-title-text")), "导出设置");
  assert(body.id, "foldable settings must expose a body target");
  assert.strictEqual(toggle.getAttribute("aria-controls"), body.id);
  assert.strictEqual(toggle.getAttribute("aria-expanded"), "false");
  assert.strictEqual(body.style.display, "none");
  assert.deepStrictEqual(expandedChanges, [], "constructing a view must not report a user toggle");

  field.input.value = "0.000001";
  field.input.dispatchEvent(new MockEvent("change"));
  for (const key of ["Enter", " "]) {
    toggle.dispatchEvent(new MockEvent("keydown", { key }));
  }
  assert.strictEqual(body.style.display, "none", "keydown must not duplicate the host's native click");
  assert.deepStrictEqual(expandedChanges, []);
  assert.deepStrictEqual(Array.from(toggle.eventListeners.keys()), ["click"]);

  for (const expanded of [true, false, true]) {
    toggle.dispatchEvent(new MockEvent("click"));
    assert.strictEqual(toggle.getAttribute("aria-expanded"), String(expanded));
    assert.strictEqual(body.style.display, expanded ? "flex" : "none");
    assert.strictEqual(group.querySelector(".ok-record-group-body"), body);
    assert.deepStrictEqual(body.children, [field.field], "folding must hide existing controls instead of replacing them");
    assert.strictEqual(group.querySelector("input"), field.input);
    assert.strictEqual(field.input.value, "0", "folding must preserve the compact numeric presentation");
    assert.strictEqual(panelDom.getNumericInputValue(field.input), "0.000001",
      "folding must preserve the full numeric value behind its rounded presentation");
  }
  assert.deepStrictEqual(expandedChanges, [true, false, true], "each native click must report one state change");
  assert.strictEqual(valueChanges, 1, "folding must not synthesize numeric change events");
  toggle.disabled = true;
  toggle.dispatchEvent(new MockEvent("click"));
  assert.strictEqual(toggle.getAttribute("aria-expanded"), "true");
  assert.deepStrictEqual(expandedChanges, [true, false, true]);

  const restoredGroup = panelDom.createPanelGroup("录制设置", [], {
    collapsible: true, id: "test-recording-settings", expanded: true,
    onExpandedChange: (expanded) => expandedChanges.push(expanded),
  });
  const restoredBody = restoredGroup.querySelector(".ok-record-group-body");
  const restoredToggle = restoredGroup.querySelector(".ok-record-group-toggle");
  assert.notStrictEqual(restoredBody.id, body.id, "settings groups must have distinct control targets");
  assert.strictEqual(restoredToggle.getAttribute("aria-controls"), restoredBody.id);
  assert.strictEqual(restoredToggle.getAttribute("aria-expanded"), "true");
  assert.strictEqual(restoredBody.style.display, "flex", "a remembered expanded state must be applied on construction");
  assert.deepStrictEqual(expandedChanges, [true, false, true]);
}

function testButtonHelpers() {
  installMockDom();
  const events = [];
  const button = panelDom.createButton("绘画计时", (event) => events.push(event));
  assert.strictEqual(button.tagName, "SP-BUTTON");
  assert.strictEqual(button.getAttribute("variant"), "secondary");
  assert.strictEqual(button.children.length, 0, "native buttons must own their own label rendering");
  assert.strictEqual(textOf(button), "绘画计时");
  assert.deepStrictEqual(Array.from(button.eventListeners.keys()), ["click"],
    "keyboard and pointer activation must be left to the native widget");

  const click = new MockEvent("click", { altKey: true, ctrlKey: true, shiftKey: true });
  button.dispatchEvent(click);
  assert.strictEqual(events[0], click, "native click modifiers must reach the timer handler unchanged");
  assert.strictEqual(events[0].altKey, true);
  button.dispatchEvent(new MockEvent("keydown", { key: "Enter" }));
  assert.strictEqual(events.length, 1, "keydown must not synthesize a second action alongside native click");

  button.disabled = true;
  panelDom.setButtonClassName(button, "ok-record-timer-status-button");
  assert(hasClass(button, "ok-record-control-button"));
  assert.strictEqual(button.disabled, true, "class changes must preserve native disabled state");
  button.dispatchEvent(new MockEvent("click"));
  assert.strictEqual(events.length, 1);
  panelDom.setControlDisabled(button, false);
  button.dispatchEvent(new MockEvent("click"));
  assert.strictEqual(events.length, 2);
  panelDom.setButtonLabel(button, "绘画总时长 00:05:23");
  panelDom.setButtonLabel(button, "绘画总时长 00:05:23");
  assert.strictEqual(textOf(button), "绘画总时长 00:05:23");
  assert.strictEqual(button.children.length, 0);
  panelDom.setButtonTextMetrics(button, "16px", "22px");
  assert.strictEqual(button.style.fontSize, "16px");
  assert.strictEqual(button.style.lineHeight, "22px");

  let ordinaryClicks = 0;
  const warning = panelDom.createButton("清空序列帧", () => { ordinaryClicks += 1; }, "ok-record-danger-button", "warning");
  assert.strictEqual(warning.tagName, "SP-BUTTON", "ordinary actions must use the same built-in widget as the timer");
  assert.strictEqual(warning.getAttribute("variant"), "warning", "destructive actions must request the native red warning variant");
  warning.dispatchEvent(new MockEvent("click"));
  warning.disabled = true;
  warning.dispatchEvent(new MockEvent("click"));
  assert.strictEqual(ordinaryClicks, 1);
  panelDom.setControlDisabled(warning, false);
  warning.dispatchEvent(new MockEvent("click"));
  assert.strictEqual(ordinaryClicks, 2, "ordinary native buttons must resume after re-enabling");
  const row = panelDom.createButtonRow([button, warning]);
  assert.deepStrictEqual(row.children, [button, warning]);
}

function testNativeNumericInput() {
  const { document } = installMockDom();
  const values = [];
  const field = panelDom.createSecondField({
    label: "每帧停留", value: 0.909, min: 0.000001, max: 3600, step: 0.001,
    onInput: (event) => values.push(["input", panelDom.getNumericInputValue(event.target)]),
    onChange: (event) => values.push(["change", panelDom.getNumericInputValue(event.target)]),
  });
  document.body.appendChild(field.field);
  const input = field.input;
  assert.strictEqual(input.tagName, "INPUT");
  assert.strictEqual(input.type, "text");
  assert.strictEqual(input.getAttribute("inputmode"), "decimal");
  assert.strictEqual(input.value, "0.91");
  assert.strictEqual(panelDom.getNumericInputValue(input), "0.909",
    "reading an unfocused field must retain more precision than its presentation");
  const control = input.parentNode;
  assert.strictEqual(control.querySelector(".ok-record-number-display"), null,
    "native editing must not depend on a second readout covering an invisible input");
  input.dispatchEvent(new MockEvent("focus"));
  assert.strictEqual(input.value, "0.909", "native focus must restore the full edit text");
  assert.deepStrictEqual(values, [], "focus must not synthesize a user edit");
  input.value = "0.000001";
  input.dispatchEvent(new MockEvent("input"));
  input.dispatchEvent(new MockEvent("change"));
  assert.deepStrictEqual(values, [["input", "0.000001"], ["change", "0.000001"]],
    "fractional text must reach the existing numeric validation without widget rounding");
  assert.strictEqual(input.value, "0.000001", "editing must not round fractional text");
  input.dispatchEvent(new MockEvent("blur"));
  assert.strictEqual(input.value, "0");
  assert.strictEqual(panelDom.getNumericInputValue(input), "0.000001",
    "displaying a small positive value as zero must not change its value or validation");
  panelDom.setNumericInputValue(input, "2.");
  assert.strictEqual(input.value, "2", "unfocused controller writes must use the compact presentation");
  assert.strictEqual(panelDom.getNumericInputValue(input), "2.");
  input.dispatchEvent(new MockEvent("focus"));
  assert.strictEqual(input.value, "2.", "focus must restore the controller's original text");
  input.dispatchEvent(new MockEvent("input"));
  assert.strictEqual(input.value, "2.", "typing a decimal point must leave the draft intact");
  input.value = "2.5";
  input.dispatchEvent(new MockEvent("input"));
  assert.strictEqual(input.value, "2.5");
  assert.strictEqual(panelDom.getNumericInputValue(input), "2.5");
  panelDom.setNumericInputValue(input, "2.5");
  assert.strictEqual(input.value, "2.5", "controller recalculations must update the native editor");
  input.dispatchEvent(new MockEvent("blur"));
  assert.deepStrictEqual(values, [
    ["input", "0.000001"], ["change", "0.000001"], ["input", "2."], ["input", "2.5"],
  ], "controller writes, focus and blur must not dispatch synthetic user edit events");
  assert.strictEqual(input.parentNode, control);
  assert.strictEqual(control.querySelector("input"), input, "focus changes must reuse the native editor");
  assert.strictEqual(document.querySelectorAll("input").length, 1,
    "editing must reuse the persistent native input");
  assert.deepStrictEqual(Array.from(input.eventListeners.keys()).sort(), ["blur", "change", "focus", "input"]);
  for (const listeners of input.eventListeners.values()) {
    assert.strictEqual(listeners.length, 1, "each native numeric event must have one owner");
  }
  panelDom.setControlDisabled(input, true);
  assert.strictEqual(input.disabled, true);
  panelDom.setControlDisabled(input, false);
  assert.strictEqual(input.disabled, false);
}

function testNumericPresentationPreservesPrecision() {
  installMockDom();
  for (const [value, presentation] of [
    [0.909, "0.91"], [1 / 3, "0.33"], [0.000001, "0"], [2.5, "2.5"], [59.999, "60"],
  ]) {
    const { input } = panelDom.createSecondField({
      label: "数值", value, min: 0.000001, max: 3600, step: 0.001,
    });
    const precise = String(value);
    assert.strictEqual(input.value, presentation);
    assert.strictEqual(panelDom.getNumericInputValue(input), precise,
      "an untouched field must expose its full precision to the controller");
    input.dispatchEvent(new MockEvent("focus"));
    assert.strictEqual(input.value, precise);
    input.dispatchEvent(new MockEvent("blur"));
    assert.strictEqual(input.value, presentation);
    assert.strictEqual(panelDom.getNumericInputValue(input), precise);
    panelDom.setNumericInputValue(input, 1 / 3);
    assert.strictEqual(input.value, "0.33");
    assert.strictEqual(panelDom.getNumericInputValue(input), String(1 / 3));
    input.value = "0.777777";
    assert.strictEqual(panelDom.getNumericInputValue(input), "0.777777",
      "a direct native value update must be accepted even without an input event");
    input.dispatchEvent(new MockEvent("focus"));
    assert.strictEqual(input.value, "0.777777");
  }
}

function testNumericCommitEventOrders() {
  installMockDom();
  for (const eventOrder of [["change", "blur"], ["blur", "change"]]) {
    const edits = [];
    const { input } = panelDom.createSecondField({
      label: "每帧停留", value: 1 / 3, min: 0.000001, max: 3600, step: 0.001,
      onInput: (event) => edits.push(["input", panelDom.getNumericInputValue(event.target)]),
      onChange: (event) => edits.push(["change", panelDom.getNumericInputValue(event.target)]),
    });
    input.dispatchEvent(new MockEvent("focus"));
    input.value = "0.909";
    input.dispatchEvent(new MockEvent("input"));
    for (const type of eventOrder) {
      input.dispatchEvent(new MockEvent(type));
    }
    assert.deepStrictEqual(edits, [["input", "0.909"], ["change", "0.909"]],
      `${eventOrder.join(" then ")} must commit the original text once`);
    assert.strictEqual(input.value, "0.91");
    assert.strictEqual(panelDom.getNumericInputValue(input), "0.909");
    input.dispatchEvent(new MockEvent("focus"));
    assert.strictEqual(input.value, "0.909", "a committed field must recover its precision on the next edit");
  }
}

function testNumericControllerCorrectionWins() {
  installMockDom();
  for (const eventOrder of [["change", "blur"], ["blur", "change"]]) {
    const edits = [];
    const { input } = panelDom.createSecondField({
      label: "数值", value: 2, min: 1.234567, max: 3600, step: 0.001,
      onInput: (event) => edits.push(["input", panelDom.getNumericInputValue(event.target)]),
      onChange: (event) => {
        const value = panelDom.getNumericInputValue(event.target);
        edits.push(["change", value]);
        panelDom.setNumericInputValue(event.target, Math.max(Number(event.target.min), Number(value)));
      },
    });
    input.dispatchEvent(new MockEvent("focus"));
    input.value = "0.123456";
    input.dispatchEvent(new MockEvent("input"));
    for (const type of eventOrder) {
      input.dispatchEvent(new MockEvent(type));
    }
    assert.deepStrictEqual(edits, [["input", "0.123456"], ["change", "0.123456"]]);
    assert.strictEqual(input.value, "1.23", "presentation must use the controller's corrected value");
    assert.strictEqual(panelDom.getNumericInputValue(input), "1.234567",
      "commit handling must not restore a stale draft over a controller correction");
  }
}

testStructuralHelpers();
testFieldHelpers();
testSelectAndGroupHelpers();
testCollapsibleGroupPreservesControls();
testButtonHelpers();
testNativeNumericInput();
testNumericPresentationPreservesPrecision();
testNumericCommitEventOrders();
testNumericControllerCorrectionWins();
console.log("panel-dom tests passed");
