import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";

const script = await readFile(new URL("../gpt-thinkon.user.js", import.meta.url), "utf8");

class FakeElement {
  constructor(tagName, attributes = {}, textContent = "") {
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map(Object.entries(attributes));
    this.textContent = textContent;
    this.children = [];
    this.parentElement = null;
    this.classList = [];
    this.clicks = 0;
    this.onClick = null;
  }

  append(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getClientRects() {
    return this.attributes.has("hidden") ? [] : [{}];
  }

  matches(selector) {
    if (selector === "button") return this.tagName === "BUTTON";
    if (selector === ":disabled") return this.attributes.has("disabled");
    if (selector === '[inert]') return this.attributes.has("inert");
    return false;
  }

  closest(selector) {
    for (let node = this; node; node = node.parentElement) {
      if (node.matches(selector)) return node;
    }
    return null;
  }

  querySelectorAll(selector) {
    const selectors = selector.split(",").map((item) => item.trim());
    return this.children.flatMap((child) => {
      const matches = selectors.some((item) => {
        if (item === "button[aria-pressed]") {
          return child.tagName === "BUTTON" && child.attributes.has("aria-pressed");
        }
        if (item === '#prompt-textarea') return child.attributes.get("id") === "prompt-textarea";
        if (item === "textarea") return child.tagName === "TEXTAREA";
        return item === '[contenteditable="true"][role="textbox"]' &&
          child.getAttribute("contenteditable") === "true" &&
          child.getAttribute("role") === "textbox";
      });
      return [
        ...(matches ? [child] : []),
        ...child.querySelectorAll(selector),
      ];
    });
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  click() {
    this.clicks += 1;
    this.onClick?.();
  }
}

class FakeDocument extends FakeElement {
  constructor() {
    super("document");
    this.listeners = new Map();
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type, target, isTrusted = true, key = "") {
    const event = { type, target, isTrusted, key };
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

class FakeMutationObserver {
  static active = [];

  constructor(callback) {
    this.callback = callback;
    this.connected = false;
    FakeMutationObserver.active.push(this);
  }

  observe() {
    this.connected = true;
  }

  disconnect() {
    this.connected = false;
  }

  static update() {
    for (const observer of FakeMutationObserver.active) {
      if (observer.connected) observer.callback();
    }
  }
}

function makeConversation(pressed = "false", options = {}) {
  const form = new FakeElement("form");
  form.append(new FakeElement("div", { contenteditable: "true", role: "textbox" }));
  let button = null;

  if (options.hasButton !== false) {
    button = form.append(
      new FakeElement("button", { "aria-pressed": pressed }, "思考"),
    );
    button.onClick = () => button.setAttribute("aria-pressed", "true");
  }

  return { form, get button() { return button; }, addButton(state = pressed) {
    button = form.append(
      new FakeElement("button", { "aria-pressed": state }, "思考"),
    );
    button.onClick = () => button.setAttribute("aria-pressed", "true");
    return button;
  } };
}

function fixture(initialConversation, initialPath = "/") {
  FakeMutationObserver.active = [];
  const document = new FakeDocument();
  if (initialConversation) document.append(initialConversation.form);

  const navigation = {
    url: new URL("https://chatgpt.com" + initialPath),
    currentEntry: { key: "entry-1" },
    listeners: new Set(),
    addEventListener(type, listener) {
      if (type === "currententrychange") this.listeners.add(listener);
    },
    createEntry() {
      const previousId = Number(this.currentEntry.key.split("-")[1]);
      this.currentEntry = { key: "entry-" + (previousId + 1) };
      this.url = new URL("https://chatgpt.com/");
      for (const listener of this.listeners) listener({ navigationType: "push" });
    },
  };
  let nextFrame = 1;
  const pendingFrames = new Map();
  const sandbox = {
    window: null,
    location: null,
    document,
    Element: FakeElement,
    MutationObserver: FakeMutationObserver,
    navigation,
    getComputedStyle: () => ({ visibility: "visible" }),
    requestAnimationFrame(callback) {
      const id = nextFrame++;
      pendingFrames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      pendingFrames.delete(id);
    },
  };
  sandbox.location = { pathname: initialPath };
  sandbox.window = {
    top: sandbox,
    self: sandbox,
    location: sandbox.location,
  };
  runInNewContext(script, sandbox);

  return {
    document,
    replaceConversation(conversation) {
      document.children = [];
      if (conversation) document.append(conversation.form);
      FakeMutationObserver.update();
    },
    appendConversation(conversation) {
      document.append(conversation.form);
      FakeMutationObserver.update();
    },
    updateDom() {
      FakeMutationObserver.update();
    },
    navigate(pathname, conversation) {
      sandbox.location.pathname = pathname;
      navigation.url = new URL("https://chatgpt.com" + pathname);
      const previousId = Number(navigation.currentEntry.key.split("-")[1]);
      navigation.currentEntry = { key: "entry-" + (previousId + 1) };
      document.children = [];
      if (conversation) document.append(conversation.form);
      for (const listener of navigation.listeners)
        listener({ navigationType: "push" });
      FakeMutationObserver.update();
    },
    runFrames(count = 1) {
      for (let frame = 0; frame < count; frame += 1) {
        const callbacks = [...pendingFrames.values()];
        pendingFrames.clear();
        for (const callback of callbacks) callback();
      }
    },
    newChat() {
      const button = new FakeElement("button", { "aria-label": "新聊天" });
      document.dispatch("click", button);
      sandbox.location.pathname = "/";
      navigation.createEntry();
    },
  };
}

test("first open enables thinking once and leaves an already-enabled session alone", () => {
  const disabled = makeConversation("false");
  const first = fixture(disabled);
  first.updateDom();
  first.runFrames(6);
  assert.equal(disabled.button.getAttribute("aria-pressed"), "true");
  assert.equal(disabled.button.clicks, 1);

  const enabled = makeConversation("true");
  const second = fixture(enabled);
  second.updateDom();
  second.runFrames(6);
  assert.equal(enabled.button.getAttribute("aria-pressed"), "true");
  assert.equal(enabled.button.clicks, 0);
});

test("a new conversation never clicks its previous session button", () => {
  const previous = makeConversation("true");
  const current = fixture(previous, "/c/old");
  current.runFrames(2);

  current.newChat();
  const next = makeConversation("false");
  current.replaceConversation(next);
  current.runFrames(4);

  assert.equal(previous.button.clicks, 0);
  assert.equal(next.button.getAttribute("aria-pressed"), "true");
  assert.equal(next.button.clicks, 1);
});

test("returning to a previous conversation does not trigger another automatic click", () => {
  const previous = makeConversation("true");
  const current = fixture(previous, "/c/old");
  current.newChat();
  const next = makeConversation("false");
  current.replaceConversation(next);
  current.runFrames(2);

  current.navigate("/c/old", previous);
  current.runFrames(4);

  assert.equal(previous.button.getAttribute("aria-pressed"), "true");
  assert.equal(previous.button.clicks, 0);
  assert.equal(next.button.clicks, 1);
});

test("each repeated blank-address new chat enables its own composer once", () => {
  const first = makeConversation("true");
  const current = fixture(first);

  for (let index = 0; index < 2; index += 1) {
    current.newChat();
    const conversation = makeConversation("false");
    current.replaceConversation(conversation);
    current.runFrames(4);
    assert.equal(conversation.button.getAttribute("aria-pressed"), "true");
    assert.equal(conversation.button.clicks, 1);
  }
});

test("a thinking button that appears after several frames still enables", () => {
  const delayed = makeConversation("false", { hasButton: false });
  const current = fixture(delayed);
  current.runFrames(6);
  assert.equal(delayed.form.querySelector("button[aria-pressed]"), null);

  const button = delayed.addButton("false");
  current.updateDom();
  current.runFrames(4);

  assert.equal(button.getAttribute("aria-pressed"), "true");
  assert.equal(button.clicks, 1);
});

test("composer replacement during rendering waits for its final button", () => {
  const previous = makeConversation("true");
  const current = fixture(previous);
  current.newChat();
  const loading = makeConversation("false", { hasButton: false });
  current.replaceConversation(loading);
  current.runFrames(6);
  assert.equal(loading.form.querySelector("button[aria-pressed]"), null);

  const conversation = makeConversation("false");
  current.replaceConversation(conversation);
  current.runFrames(4);

  assert.equal(previous.button.clicks, 0);
  assert.equal(conversation.button.getAttribute("aria-pressed"), "true");
  assert.equal(conversation.button.clicks, 1);
});

test("a new chat waits for its composer instead of reusing the previous one", () => {
  const previous = makeConversation("true");
  const current = fixture(previous);
  current.newChat();
  current.runFrames(2);

  const conversation = makeConversation("false");
  current.appendConversation(conversation);
  current.runFrames(4);

  assert.equal(previous.button.clicks, 0);
  assert.equal(conversation.button.getAttribute("aria-pressed"), "true");
  assert.equal(conversation.button.clicks, 1);
});

test("a new chat waits for an unknown previous composer when its initial candidate is ambiguous", () => {
  const previous = makeConversation("true");
  const companion = makeConversation("true");
  const current = fixture(previous);
  current.appendConversation(companion);
  current.newChat();

  companion.button.setAttribute("hidden", "");
  current.updateDom();
  current.runFrames(2);

  const conversation = makeConversation("false");
  current.appendConversation(conversation);
  current.runFrames(4);

  assert.equal(previous.button.clicks, 0);
  assert.equal(conversation.button.getAttribute("aria-pressed"), "true");
  assert.equal(conversation.button.clicks, 1);
});

test("a manual toggle stops further automation for the current page", () => {
  const first = makeConversation("false");
  const current = fixture(first);
  current.runFrames(1);
  current.document.dispatch("pointerdown", first.button);
  first.button.setAttribute("aria-pressed", "true");
  current.document.dispatch("click", first.button);
  current.runFrames(1);
  first.button.setAttribute("aria-pressed", "false");
  current.document.dispatch("pointerdown", first.button);
  current.document.dispatch("click", first.button);
  current.runFrames(4);

  assert.equal(first.button.getAttribute("aria-pressed"), "false");
  assert.equal(first.button.clicks, 0);

  current.newChat();
  const next = makeConversation("false");
  current.replaceConversation(next);
  current.runFrames(4);

  assert.equal(next.button.getAttribute("aria-pressed"), "false");
  assert.equal(next.button.clicks, 0);
});

test("a new document starts a fresh automatic attempt", () => {
  const next = makeConversation("false");
  const current = fixture(next);
  current.runFrames(4);

  assert.equal(next.button.getAttribute("aria-pressed"), "true");
  assert.equal(next.button.clicks, 1);
});
