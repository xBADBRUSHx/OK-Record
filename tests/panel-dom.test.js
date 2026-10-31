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
  assert(!hasClass(secondField.input.parentNode, "ok-record-short-number"),
    "standalone second fields must retain room for fractional values");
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
  assert(hasClass(durationField.minutesInput.parentNode, "ok-record-short-number"));
  assert(hasClass(durationField.secondsInput.parentNode, "ok-record-duration-second"),
    "duration seconds need more room than integer minutes");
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
  const display = field.input.parentNode.querySelector(".ok-record-number-display");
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
    assert.strictEqual(field.input.value, "0.000001", "folding must preserve fractional user input");
    assert.strictEqual(field.input.parentNode.querySelector(".ok-record-number-display"), display);
    assert.strictEqual(display.textContent, "0.000001");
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
    onInput: (event) => values.push(["input", event.target.value]),
    onChange: (event) => values.push(["change", event.target.value]),
  });
  document.body.appendChild(field.field);
  const input = field.input;
  assert.strictEqual(input.tagName, "INPUT");
  assert.strictEqual(input.type, "text");
  assert.strictEqual(input.getAttribute("inputmode"), "decimal");
  assert.strictEqual(input.value, "0.909");
  const control = input.parentNode;
  const display = control.querySelector(".ok-record-number-display");
  assert.strictEqual(display.textContent, "0.909");
  assert.strictEqual(display.getAttribute("aria-hidden"), "true");
  input.value = "0.000001";
  input.dispatchEvent(new MockEvent("input"));
  input.dispatchEvent(new MockEvent("change"));
  assert.deepStrictEqual(values, [["input", "0.000001"], ["change", "0.000001"]],
    "fractional text must reach the existing numeric validation without widget rounding");
  assert.strictEqual(display.textContent, "0.000001", "native edits must update the passive readout");
  panelDom.setNumericInputValue(input, "2.");
  assert.strictEqual(input.value, "2.", "programmatic synchronization must preserve fractional edit text");
  assert.strictEqual(display.textContent, "2.");
  panelDom.setNumericInputValue(input, "2.5");
  assert.strictEqual(display.textContent, "2.5", "controller recalculations must also update the readout");
  assert.strictEqual(values.length, 2, "controller writes must not dispatch synthetic user edit events");
  input.dispatchEvent(new MockEvent("focus"));
  input.dispatchEvent(new MockEvent("blur"));
  assert.strictEqual(input.parentNode, control);
  assert.strictEqual(control.querySelector(".ok-record-number-display"), display);
  assert.deepStrictEqual(control.children, [input, display], "focus changes must reuse both native editor and readout");
  assert.strictEqual(document.querySelectorAll("input").length, 1,
    "editing must reuse the persistent native input");
  assert.deepStrictEqual(Array.from(input.eventListeners.keys()), ["input", "change"]);
  panelDom.setControlDisabled(input, true);
  assert.strictEqual(input.disabled, true);
  panelDom.setControlDisabled(input, false);
  assert.strictEqual(input.disabled, false);
}

testStructuralHelpers();
testFieldHelpers();
testSelectAndGroupHelpers();
testCollapsibleGroupPreservesControls();
testButtonHelpers();
testNativeNumericInput();
console.log("panel-dom tests passed");
