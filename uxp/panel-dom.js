"use strict";

const { formatNumberValue } = require("./status-messages");
const numericInputStates = new WeakMap();

function clearChildren(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function appendChildren(parent, children) {
  for (const child of children) {
    parent.appendChild(child);
  }
  return parent;
}

function createSpacer(className, tagName = "span") {
  const spacer = document.createElement(tagName);
  spacer.className = className;
  spacer.setAttribute("aria-hidden", "true");
  return spacer;
}

function intersperseWithSpacer(nodes, spacerClassName) {
  const spacedNodes = [];
  nodes.forEach((node, index) => {
    if (index > 0) {
      spacedNodes.push(createSpacer(spacerClassName));
    }
    spacedNodes.push(node);
  });
  return spacedNodes;
}

function createPanelSectionGap() {
  return createSpacer("ok-record-panel-section-gap", "div");
}

function createFieldContainer(tagName = "div") {
  const field = document.createElement(tagName);
  field.className = "ok-record-field";
  return field;
}

function createFieldLabel(label) {
  const fieldLabel = document.createElement("div");
  fieldLabel.className = "ok-record-field-label";
  fieldLabel.textContent = label;
  return fieldLabel;
}

function createUnitLabel(label) {
  const unit = document.createElement("span");
  unit.className = "ok-record-unit-label";
  unit.textContent = label;
  return unit;
}

function createNumericInput({ title, min, max, step, value, onInput, onChange }) {
  const input = document.createElement("input");
  // UXP number widgets can round fractional values; domain handlers own numeric validation.
  input.type = "text";
  input.inputMode = "decimal";
  input.setAttribute("inputmode", "decimal");
  input.setAttribute("aria-label", title);
  input.className = "ok-record-number-input";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  numericInputStates.set(input, { value: String(value), presentedValue: "", editing: false });
  presentNumericInputValue(input);
  // Keep the native editor visible: UXP text edits are not ordinary DOM layers.
  input.addEventListener("focus", () => {
    getNumericInputValue(input);
    numericInputStates.get(input).editing = true;
    presentNumericInputValue(input);
  });
  input.addEventListener("input", (event) => {
    const state = numericInputStates.get(input);
    state.value = input.value;
    state.presentedValue = input.value;
    if (onInput) {
      onInput(event);
    }
  });
  input.addEventListener("change", (event) => {
    getNumericInputValue(input);
    if (onChange) {
      onChange(event);
    }
    if (!numericInputStates.get(input).editing) {
      presentNumericInputValue(input);
    }
  });
  input.addEventListener("blur", () => {
    getNumericInputValue(input);
    numericInputStates.get(input).editing = false;
    presentNumericInputValue(input);
  });
  return input;
}

function presentNumericInputValue(input) {
  const state = numericInputStates.get(input);
  const numericValue = Number(state.value);
  const text = !state.editing && state.value.trim() && Number.isFinite(numericValue) ?
    formatNumberValue(numericValue, 2) : state.value;
  if (input.value !== text) {
    input.value = text;
  }
  state.presentedValue = text;
}

function getNumericInputValue(input) {
  const state = numericInputStates.get(input);
  // A presentation write, including blur before change, is never a new numeric edit.
  if (input.value !== state.presentedValue) {
    state.value = input.value;
    state.presentedValue = input.value;
  }
  return state.value;
}

function setNumericInputValue(input, value) {
  numericInputStates.get(input).value = String(value);
  presentNumericInputValue(input);
}

function createMinuteSecondField({ label, parts, minuteMax, secondMax, secondStep, onInput, onChange }) {
  const field = createFieldContainer();
  const fieldLabel = createFieldLabel(label);
  const minutes = createNumericInput({
    title: `${label}（分）`,
    min: 0,
    max: minuteMax,
    step: 1,
    value: parts.minutes,
    onInput,
    onChange,
  });
  const seconds = createNumericInput({
    title: `${label}（秒）`,
    min: 0,
    max: secondMax,
    step: secondStep,
    value: parts.seconds,
    onInput,
    onChange,
  });

  appendFieldControls(field, fieldLabel, [
    minutes,
    createUnitLabel("分"),
    seconds,
    createUnitLabel("秒"),
  ]);
  return { field, minutesInput: minutes, secondsInput: seconds };
}

function createSecondField({ label, value, min, max, step, onInput, onChange }) {
  const field = createFieldContainer();
  const fieldLabel = createFieldLabel(label);
  const number = createNumericInput({
    title: label,
    min,
    max,
    step,
    value,
    onInput,
    onChange,
  });

  appendFieldControls(field, fieldLabel, [number, createUnitLabel("秒")]);
  return { field, input: number };
}

function createInlineSelectControl(label, select) {
  const control = document.createElement("div");
  control.className = "ok-record-quality-option";

  const text = document.createElement("span");
  text.className = "ok-record-quality-option-label";
  text.textContent = label;

  appendChildren(control, [
    text,
    createSpacer("ok-record-quality-option-gap"),
    select,
  ]);
  return control;
}

function createPresetSelect({ title, options, value, onChange }) {
  const select = document.createElement("select");
  select.className = "ok-record-preset-select";
  select.title = title;
  select.setAttribute("aria-label", title);
  for (const option of options) {
    const node = document.createElement("option");
    node.value = option.id;
    node.textContent = option.label;
    select.appendChild(node);
  }
  select.value = value;
  select.addEventListener("change", onChange);
  return select;
}

function createFieldControls(controls) {
  const controlsNode = document.createElement("div");
  controlsNode.className = "ok-record-field-controls";
  return appendChildren(controlsNode, intersperseWithSpacer(controls, "ok-record-field-control-gap"));
}

function appendFieldControls(field, fieldLabel, controls) {
  appendChildren(field, [
    fieldLabel,
    createSpacer("ok-record-field-label-gap"),
    createFieldControls(controls),
  ]);
}

function createPanelGroup(titleText, children, options = {}) {
  const group = document.createElement("section");
  group.className = "ok-record-group";

  const body = document.createElement("div");
  body.className = "ok-record-group-body";

  appendChildren(body, children);
  if (options.showTitle !== false) {
    const title = document.createElement("div");
    title.className = "ok-record-group-title";

    const titleTextNode = document.createElement("span");
    titleTextNode.className = "ok-record-group-title-text";
    titleTextNode.textContent = titleText;

    const leftRule = document.createElement("span");
    leftRule.className = "ok-record-group-title-rule";
    leftRule.setAttribute("aria-hidden", "true");

    const rightRule = document.createElement("span");
    rightRule.className = "ok-record-group-title-rule";
    rightRule.setAttribute("aria-hidden", "true");

    let heading = titleTextNode;
    if (options.collapsible) {
      body.id = `${options.id}-body`;
      body.setAttribute("id", body.id);
      const toggle = createButton("", () => {
        const expanded = toggle.getAttribute("aria-expanded") !== "true";
        updateExpanded(expanded);
        options.onExpandedChange(expanded);
      }, "ok-record-group-toggle");
      toggle.setAttribute("quiet", "true");
      toggle.setAttribute("aria-controls", body.id);
      const icon = document.createElement("div");
      icon.setAttribute("slot", "icon");
      icon.setAttribute("aria-hidden", "true");
      icon.className = "ok-record-group-toggle-icon";
      appendChildren(toggle, [titleTextNode, icon]);
      function updateExpanded(expanded) {
        toggle.setAttribute("aria-expanded", String(expanded));
        body.style.display = expanded ? "flex" : "none";
        const path = expanded ? "M2 4 L6 8 L10 4" : "M4 2 L8 6 L4 10";
        icon.innerHTML = `<svg viewBox="0 0 12 12" style="width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:1.5"><path d="${path}"/></svg>`;
      }
      updateExpanded(options.expanded);
      heading = toggle;
    }
    appendChildren(title, [leftRule, heading, rightRule]);
    appendChildren(group, [title, body]);
  } else {
    group.appendChild(body);
  }
  return group;
}

function createButton(labelText, onClick, className = "", variant = "secondary") {
  // Built-in UXP buttons own activation, focus, disabled feedback and click modifiers.
  const button = document.createElement("sp-button");
  button.setAttribute("variant", variant);
  setButtonClassName(button, className);
  setButtonLabel(button, labelText);
  button.addEventListener("click", (event) => {
    if (button.disabled) {
      return;
    }
    const result = onClick(event);
    if (result && typeof result.catch === "function") {
      result.catch((error) => {
        console.log("[OK-Record] control action failed:", error);
      });
    }
  });
  return button;
}

function createButtonRow(buttons, className = "") {
  const row = document.createElement("div");
  row.className = ["ok-record-button-row", className].filter(Boolean).join(" ");
  return appendChildren(row, buttons);
}

function setButtonClassName(button, ...classNames) {
  if (button) {
    button.className = ["ok-record-control-button", ...classNames].filter(Boolean).join(" ");
  }
}

function setButtonLabel(button, labelText) {
  if (button && button.textContent !== labelText) {
    button.textContent = labelText;
  }
}

function setButtonTextMetrics(button, fontSize, lineHeight) {
  if (button) {
    button.style.fontSize = fontSize;
    button.style.lineHeight = lineHeight;
  }
}

function setControlDisabled(control, disabled) {
  if (!control) {
    return;
  }
  control.disabled = Boolean(disabled);
}

module.exports = {
  clearChildren,
  appendChildren,
  createSpacer,
  createPanelSectionGap,
  createFieldContainer,
  createFieldLabel,
  createMinuteSecondField,
  createSecondField,
  getNumericInputValue,
  setNumericInputValue,
  createInlineSelectControl,
  createPresetSelect,
  appendFieldControls,
  createPanelGroup,
  createButton,
  createButtonRow,
  setButtonClassName,
  setButtonLabel,
  setButtonTextMetrics,
  setControlDisabled,
};
