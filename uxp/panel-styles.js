"use strict";

const PANEL_FONT_FAMILY = '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Segoe UI", "Helvetica Neue"';
const PANEL_BACKGROUND = "#1e1e1e";

module.exports = `
  html {
    height: 100%;
    overflow: hidden;
  }

  body,
  body * {
    font-family: ${PANEL_FONT_FAMILY};
  }

  body {
    margin: 0;
    height: 100%;
    overflow: hidden;
    color: rgba(235, 240, 248, 0.92);
    background: #000000;
    cursor: default;
  }

  .ok-record-panel {
    box-sizing: border-box;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0;
    width: 100%;
    max-width: none;
    height: 100vh;
    min-height: 0;
    margin: 0;
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-width: none;
    padding: 10px;
    border: 0;
    border-radius: 0;
    background: ${PANEL_BACKGROUND};
    cursor: default;
  }

  .ok-record-control-button {
    box-sizing: border-box;
    min-height: 32px;
    margin: 0;
    font-size: 14px;
    font-weight: 400;
    line-height: 18px;
    cursor: pointer;
  }

  .ok-record-update-badge-slot {
    box-sizing: border-box;
    display: flex;
    flex: 0 0 auto;
    min-width: 0;
    height: 36px;
    margin: 0 0 0 6px;
    overflow: hidden;
    justify-content: flex-end;
    align-items: flex-start;
  }

  .ok-record-update-badge-slot:not(.ok-record-update-badge-slot-visible) {
    display: none;
  }

  .ok-record-update-badge {
    box-sizing: border-box;
    flex: 0 0 auto;
    min-width: 58px;
    min-height: 24px;
    font-size: 13px;
    font-weight: 700;
    line-height: 18px;
    text-align: center;
    white-space: nowrap;
    cursor: pointer;
  }

  .ok-record-update-dialog {
    box-sizing: border-box;
    display: none;
    position: absolute;
    inset: 0;
    z-index: 30;
    align-items: flex-start;
    justify-content: center;
    width: 100%;
    min-height: 100%;
    padding: 48px 16px 16px;
    background: rgba(0, 0, 0, 0.54);
  }

  .ok-record-update-dialog-visible {
    display: flex;
  }

  .ok-record-update-dialog-panel {
    box-sizing: border-box;
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    gap: 0;
    width: 100%;
    min-width: 0;
    max-width: 360px;
    padding: 14px;
    border: 1px solid rgba(126, 179, 255, 0.68);
    border-radius: 8px;
    background: #242424;
    color: rgba(235, 240, 248, 0.92);
  }

  .ok-record-update-dialog-header {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: space-between;
    min-width: 0;
    margin-bottom: 10px;
  }

  .ok-record-update-dialog-title {
    min-width: 0;
    color: #ffffff;
    font-size: 18px;
    font-weight: 700;
    line-height: 22px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ok-record-update-dialog-version,
  .ok-record-update-dialog-summary,
  .ok-record-update-dialog-hint {
    min-width: 0;
    color: rgba(235, 240, 248, 0.76);
    font-size: 13px;
    font-weight: 400;
    line-height: 18px;
    overflow-wrap: anywhere;
  }

  .ok-record-update-dialog-version,
  .ok-record-update-dialog-summary,
  .ok-record-update-dialog-actions {
    margin-bottom: 10px;
  }

  .ok-record-update-dialog-actions {
    display: flex;
    flex: 0 0 auto;
    gap: 0;
    width: 100%;
    min-width: 0;
  }

  .ok-record-update-dialog-actions > * + * {
    margin-left: 8px;
  }

  .ok-record-update-link-button {
    box-sizing: border-box;
    flex: 1 1 0;
    min-width: 0;
    min-height: 32px;
    font-size: 14px;
    font-weight: 700;
    line-height: 20px;
    text-align: center;
    cursor: pointer;
  }

  .ok-record-panel-section-gap {
    display: block;
    flex: 0 0 12px;
    width: 100%;
    height: 12px;
    min-height: 12px;
    pointer-events: none;
  }

  .ok-record-panel::-webkit-scrollbar {
    width: 0;
    height: 0;
    display: none;
  }

  .ok-record-group {
    box-sizing: border-box;
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    gap: 0;
    width: 100%;
    min-width: 0;
    padding: 0;
    background: transparent;
  }

  .ok-record-group + .ok-record-group {
    margin-top: 0;
  }

  .ok-record-group-title {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    gap: 0;
    width: 100%;
    min-height: 28px;
    margin: 0 0 6px;
    color: rgba(235, 240, 248, 0.64);
    font-size: 16px;
    font-weight: 700;
    line-height: 22px;
  }

  .ok-record-group-title-text {
    flex: 0 0 auto;
    min-width: 0;
    margin: 0 6px;
    text-align: center;
    white-space: nowrap;
    overflow-wrap: anywhere;
  }

  .ok-record-group-toggle {
    flex: 0 1 auto;
    min-width: 0;
    min-height: 28px;
    font-size: 16px;
    font-weight: 700;
  }

  .ok-record-group-toggle-icon {
    width: 12px;
    height: 12px;
    pointer-events: none;
  }

  .ok-record-group-title-rule {
    display: block;
    flex: 1 1 auto;
    height: 1px;
    min-width: 8px;
    background: #444444;
  }

  .ok-record-export-group .ok-record-group-title {
    margin-bottom: 0;
  }

  .ok-record-group-body {
    box-sizing: border-box;
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    gap: 12px;
    width: 100%;
    min-width: 0;
  }

  .ok-record-recording-group .ok-record-group-body {
    gap: 0;
  }

  .ok-record-export-group .ok-record-group-body {
    gap: 0;
  }

  .ok-record-export-progress {
    flex: 0 0 auto;
    width: 100%;
    margin-top: 10px;
  }

  .ok-record-export-progress-label {
    margin-bottom: 6px;
    color: #cccccc;
    font-size: 12px;
    line-height: 18px;
    font-variant-numeric: tabular-nums;
  }

  .ok-record-export-progress-track {
    width: 100%;
    height: 6px;
    overflow: hidden;
    border-radius: 3px;
    background: #3a3a3a;
  }

  .ok-record-export-progress-fill {
    width: 0;
    height: 100%;
    border-radius: 3px;
    background: #9db7ff;
  }

  .ok-record-export-success-dialog {
    box-sizing: border-box;
    width: 340px;
    max-width: 100%;
    padding: 20px;
    border: 1px solid rgba(126, 179, 255, 0.68);
    border-radius: 8px;
    background: #242424;
    color: rgba(235, 240, 248, 0.92);
  }

  .ok-record-export-success-title {
    margin-bottom: 20px;
    color: #ffffff;
    font-size: 18px;
    font-weight: 700;
    line-height: 22px;
  }

  .ok-record-export-success-actions {
    display: flex;
    justify-content: flex-end;
  }

  .ok-record-export-success-actions > * + * {
    margin-left: 8px;
  }

  .ok-record-export-success-actions .ok-record-control-button {
    min-height: 32px;
    font-weight: 700;
  }

  .ok-record-export-notice {
    box-sizing: border-box;
    display: none;
    flex: 0 0 auto;
    flex-direction: column;
    gap: 0;
    width: 100%;
    min-width: 0;
    margin: 0;
    padding: 12px;
    border: 1px solid rgba(157, 183, 255, 0.34);
    border-radius: 10px;
    background: #171717;
    color: rgba(235, 240, 248, 0.86);
  }

  .ok-record-export-notice-visible {
    display: flex;
    margin-top: 12px;
  }

  .ok-record-export-notice-success {
    border-color: rgba(23, 229, 126, 0.42);
  }

  .ok-record-export-notice-error {
    border-color: rgba(255, 102, 102, 0.52);
  }

  .ok-record-export-notice-header {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: space-between;
    min-width: 0;
  }

  .ok-record-export-notice-title {
    min-width: 0;
    color: rgba(235, 240, 248, 0.96);
    font-size: 16px;
    font-weight: 700;
    line-height: 20px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ok-record-notice-close-button {
    flex: 0 0 28px;
    width: 28px;
    min-width: 28px;
    min-height: 28px;
    line-height: 18px;
  }

  .ok-record-export-notice-body {
    box-sizing: border-box;
    display: block;
    flex: 0 0 auto;
    width: 100%;
    min-width: 0;
    min-height: 72px;
    margin: 0;
    padding: 0;
    border: 0;
    outline: 0;
    resize: none;
    background: transparent;
    color: rgba(235, 240, 248, 0.74);
    font-size: 13px;
    line-height: 18px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    overflow-x: hidden;
    overflow-y: auto;
    cursor: text;
    user-select: text;
  }

  .ok-record-field {
    box-sizing: border-box;
    display: flex;
    flex: 0 0 auto;
    flex-wrap: nowrap;
    gap: 0;
    align-items: center;
    width: 100%;
    min-height: 30px;
    padding: 0;
    color: #cccccc;
    font-size: 14px;
    line-height: 20px;
  }

  .ok-record-recording-group .ok-record-field {
    min-height: 28px;
  }

  .ok-record-field-label {
    flex: 1 1 180px;
    min-width: 0;
    color: #cccccc;
    font-weight: 400;
    text-align: left;
    overflow-wrap: anywhere;
  }

  .ok-record-field-label-gap {
    display: block;
    flex: 0 0 8px;
    width: 8px;
    min-width: 8px;
    height: 1px;
    pointer-events: none;
  }

  .ok-record-field-controls {
    display: flex;
    flex: 0 0 auto;
    gap: 0;
    align-items: center;
    justify-content: flex-end;
    min-width: 0;
    margin-left: 0;
    white-space: nowrap;
  }

  .ok-record-field-control-gap {
    display: block;
    flex: 0 0 8px;
    width: 8px;
    min-width: 8px;
    height: 1px;
    pointer-events: none;
  }

  .ok-record-number-control {
    box-sizing: border-box;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex: 0 0 88px;
    width: 88px;
    height: 28px;
    min-height: 28px;
    padding: 4px 8px;
    border: 1px solid #5a5a5a;
    border-radius: 6px;
    background: transparent;
    color: #ffffff;
    font-size: 14px;
    line-height: 18px;
    cursor: text;
  }

  .ok-record-number-input {
    appearance: none;
    box-sizing: border-box;
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    margin: 0;
    padding: 4px 8px;
    border: 0;
    border-radius: 6px;
    background: ${PANEL_BACKGROUND};
    font-size: 14px;
    line-height: 18px;
    cursor: text;
    opacity: 0;
  }

  .ok-record-number-display {
    display: block;
    width: 100%;
    min-width: 0;
    overflow: hidden;
    text-align: right;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }

  .ok-record-number-input:focus {
    opacity: 1;
  }

  .ok-record-number-input:focus + .ok-record-number-display {
    display: none;
  }

  .ok-record-number-input:disabled {
    opacity: 0;
  }

  .ok-record-number-input:disabled + .ok-record-number-display {
    display: block;
    color: #8f8f8f;
  }

  .ok-record-preset-select {
    box-sizing: border-box;
    flex: 0 0 128px;
    width: 128px;
    min-height: 28px;
    font-size: 14px;
    cursor: pointer;
  }

  .ok-record-quality-field {
    flex-wrap: wrap;
  }

  .ok-record-quality-field .ok-record-field-label {
    flex: 1 0 56px;
    white-space: nowrap;
  }

  .ok-record-quality-field .ok-record-field-controls {
    max-width: 100%;
  }

  .ok-record-quality-controls {
    display: flex;
    flex: 0 1 auto;
    gap: 0;
    align-items: center;
    min-width: 0;
    max-width: 100%;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .ok-record-quality-option {
    display: flex;
    flex: 0 0 auto;
    gap: 0;
    align-items: center;
    margin: 2px 0 2px 6px;
    min-width: 0;
    color: #cccccc;
    font-size: 14px;
    line-height: 20px;
  }

  .ok-record-quality-option-gap {
    display: block;
    flex: 0 0 8px;
    width: 8px;
    min-width: 8px;
    height: 1px;
    pointer-events: none;
  }

  .ok-record-quality-option-label {
    flex: 0 0 auto;
    white-space: nowrap;
  }

  .ok-record-quality-option .ok-record-preset-select {
    flex: 0 0 88px;
    width: 88px;
    min-width: 88px;
  }

  input.ok-record-checkbox {
    flex: 0 0 18px;
    width: 18px;
    min-height: 18px;
    padding: 0;
    accent-color: #b3b2ff;
    cursor: pointer;
  }

  .ok-record-short-number {
    flex-basis: 56px;
    width: 56px;
  }

  .ok-record-duration-second {
    flex-basis: 72px;
    width: 72px;
  }

  .ok-record-unit-label {
    flex: 0 0 auto;
    color: #cccccc;
    font-size: 14px;
    line-height: 20px;
  }

  .ok-record-timer-control-row {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: nowrap;
    gap: 0;
    align-items: flex-start;
    justify-content: center;
    width: 100%;
    height: 36px;
    min-height: 36px;
    margin-top: 0;
    overflow: hidden;
  }

  .ok-record-timer-status-button {
    box-sizing: border-box;
    flex: 1 1 180px;
    width: 180px;
    min-width: 180px;
    max-width: 280px;
    height: 36px;
    min-height: 36px;
    font-size: 14px;
    line-height: 20px;
    cursor: pointer;
  }

  .ok-record-timer-status-button.ok-record-timer-clock-active {
    color: rgba(255, 255, 255, 0.96);
  }

  .ok-record-timer-status-button.ok-record-timer-clock-ended {
    color: #ff6666;
  }

  .ok-record-status-text {
    font-size: 14px;
    font-weight: 700;
    line-height: 20px;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }

  .ok-record-status-icon {
    width: 14px;
    height: 14px;
    pointer-events: none;
  }

  .ok-record-status-icon-active,
  .ok-record-status-icon-error {
    fill: #ff5a5a;
  }

  .ok-record-status-icon-waiting,
  .ok-record-status-icon-success {
    fill: #17e57e;
  }

  .ok-record-status-icon-idle,
  .ok-record-status-icon-paused,
  .ok-record-status-icon-sampling {
    fill: #f2c94c;
  }

  .ok-record-button-row {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: nowrap;
    gap: 0;
    width: 100%;
    min-width: 0;
    margin: 0;
  }

  .ok-record-button-row > * {
    margin: 0;
  }

  .ok-record-button-row > * + * {
    margin-left: 8px;
  }

  .ok-record-button-row .ok-record-control-button {
    flex: 1 1 0;
    min-width: 0;
  }

  .ok-record-primary-action-row {
    justify-content: center;
  }

  .ok-record-primary-action-row .ok-record-record-status-button,
  .ok-record-primary-action-row .ok-record-step-status-button {
    flex: 1 1 0;
    width: 100%;
    min-width: 0;
    max-width: 280px;
  }

  .ok-record-recording-button-row-gap {
    display: block;
    flex: 0 0 6px;
    width: 100%;
    height: 6px;
    min-height: 6px;
    pointer-events: none;
  }

  .ok-record-recording-input-row-gap {
    display: block;
    flex: 0 0 6px;
    width: 100%;
    height: 6px;
    min-height: 6px;
    pointer-events: none;
  }

  .ok-record-export-action-row-gap {
    display: block;
    flex: 0 0 0;
    width: 100%;
    height: 0;
    min-height: 0;
    pointer-events: none;
  }

  .ok-record-export-button-row-gap {
    display: block;
    flex: 0 0 6px;
    width: 100%;
    height: 6px;
    min-height: 6px;
    pointer-events: none;
  }

  .ok-record-export-input-row-gap {
    display: block;
    flex: 0 0 6px;
    width: 100%;
    height: 6px;
    min-height: 6px;
    pointer-events: none;
  }

  .ok-record-directory-row .ok-record-control-button {
    box-sizing: border-box;
    height: 32px;
    min-height: 32px;
    max-height: 32px;
    line-height: 18px;
  }

  .ok-record-current-timeline-row {
    margin-top: 8px;
  }

  .ok-record-clear-recording-row {
    margin-top: 0;
  }

  .ok-record-danger-button {
    font-weight: 700;
  }

  .ok-record-compact-button {
    flex: 0 0 76px;
    min-width: 64px;
    max-width: 96px;
  }

  .ok-record-record-status-button,
  .ok-record-step-status-button {
    box-sizing: border-box;
    flex: 1 1 0;
    height: 36px;
    min-height: 36px;
    font-size: 14px;
    font-weight: 700;
    line-height: 20px;
  }

  .ok-record-export-status-button {
    box-sizing: border-box;
    flex: 1 1 0;
    height: 36px;
    min-height: 36px;
    font-size: 14px;
    font-weight: 700;
    line-height: 20px;
  }

  button:disabled,
  sp-button:disabled,
  input:disabled,
  select:disabled {
    cursor: default;
  }
`;
