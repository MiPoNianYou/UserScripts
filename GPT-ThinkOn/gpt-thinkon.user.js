// ==UserScript==
// @name         GPT ThinkOn
// @description  打开 ChatGPT 后自动开启思考模式
// @version      1.1.0
// @icon         https://raw.githubusercontent.com/MiPoNianYou/UserScripts/main/assets/icon/gpt-thinkon-icon.svg
// @homepageURL  https://github.com/MiPoNianYou/UserScripts/tree/main/GPT-ThinkOn
// @supportURL   https://github.com/MiPoNianYou/UserScripts/issues
// @author       MiPoNianYou
// @namespace    https://github.com/MiPoNianYou
// @license      MIT
// @match        https://chatgpt.com/*
// @grant        none
// @run-at       document-start
// @downloadURL  https://raw.githubusercontent.com/MiPoNianYou/UserScripts/main/GPT-ThinkOn/gpt-thinkon.user.js
// @updateURL    https://raw.githubusercontent.com/MiPoNianYou/UserScripts/main/GPT-ThinkOn/gpt-thinkon.user.js
// ==/UserScript==

(() => {
  "use strict";

  if (window.top !== window.self) return;

  const names = new Set([
    "\u601d\u8003",
    "\u601d\u8003\u4e2d",
    "think",
    "thinking",
  ]);
  const composerInput =
    '#prompt-textarea, textarea, [contenteditable="true"][role="textbox"]';
  let status = "waiting";
  let frame = 0;
  let previous = null;
  let previousComposers = new Set();

  function findComposer(element) {
    for (
      let parent = element.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      if (
        (parent.tagName === "FORM" ||
          [...parent.classList].some((name) =>
            name.startsWith("ComposerLayout"),
          )) &&
        parent.querySelector(composerInput)
      )
        return parent;
    }
    return null;
  }

  function isThinkingButton(button) {
    const name = (button.getAttribute("aria-label") || button.textContent)
      .trim()
      .toLowerCase();
    return names.has(name) && !!findComposer(button);
  }

  function findCandidate() {
    const buttons = [
      ...document.querySelectorAll("button[aria-pressed]"),
    ].filter(
      (button) =>
        isThinkingButton(button) &&
        (!previousComposers.size ||
          !previousComposers.has(findComposer(button))) &&
        button.getClientRects().length > 0 &&
        getComputedStyle(button).visibility === "visible" &&
        !button.closest("[inert]"),
    );
    if (buttons.length !== 1) return null;
    const button = buttons[0];
    const composer = findComposer(button);
    const state = button.getAttribute("aria-pressed");
    if (
      button.matches(":disabled") ||
      button.getAttribute("aria-disabled") === "true"
    )
      return null;
    return state === "true" || state === "false"
      ? { button, state, composer }
      : null;
  }

  function finish(nextStatus = "complete") {
    status = nextStatus;
    previous = null;
    if (nextStatus === "complete" || nextStatus === "manual")
      previousComposers.clear();
    observer.disconnect();
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function onUserAction(event) {
    if (
      !event.isTrusted ||
      status === "manual" ||
      (event.type === "keydown" && !["Enter", " "].includes(event.key))
    )
      return;
    const button =
      event.target instanceof Element ? event.target.closest("button") : null;
    if (button && isThinkingButton(button)) {
      finish("manual");
    }
  }

  function onNewChat(event) {
    if (!event.isTrusted || status === "manual") return;
    const button =
      event.target instanceof Element ? event.target.closest("button") : null;
    if (button?.getAttribute("aria-label") !== "新聊天") return;
    previousComposers = new Set(
      [...document.querySelectorAll(composerInput)]
        .map(findComposer)
        .filter(Boolean),
    );
    finish("awaiting_navigation");
  }

  function check() {
    frame = 0;
    if (!["waiting", "awaiting_composer"].includes(status)) return;
    const candidate = findCandidate();
    if (!candidate) {
      if (status !== "awaiting_composer") previous = null;
      return;
    }
    if (status === "awaiting_composer") {
      if (previousComposers.has(candidate.composer)) return;
      status = "waiting";
    }
    if (
      previous?.button !== candidate.button ||
      previous.state !== candidate.state
    ) {
      previous = candidate;
      schedule();
      return;
    }
    finish();
    if (candidate.state === "false") candidate.button.click();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(check);
  }

  const observer = new MutationObserver(schedule);
  const observerOptions = {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [
      "aria-pressed",
      "aria-label",
      "aria-disabled",
      "disabled",
      "class",
      "style",
      "hidden",
      "inert",
      "id",
    ],
  };
  document.addEventListener("click", onNewChat, true);
  for (const type of ["pointerdown", "click", "keydown"]) {
    document.addEventListener(type, onUserAction, true);
  }
  navigation.addEventListener("currententrychange", () => {
    if (window.location.pathname !== "/") {
      if (
        ["waiting", "awaiting_navigation", "awaiting_composer"].includes(
          status,
        )
      )
        finish("complete");
      return;
    }
    if (status === "awaiting_navigation") {
      status = "awaiting_composer";
      observer.observe(document, observerOptions);
      schedule();
    }
  });
  observer.observe(document, observerOptions);
  schedule();
})();
