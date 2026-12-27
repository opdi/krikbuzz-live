import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { useMatchStore } from '../src/store/useMatchStore.js';
import { useAuthStore } from '../src/store/useAuthStore.js';
import { apiClient, ApiError } from '../src/api/client.js';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.jsx')) {
      const source = fs.readFileSync(fileURLToPath(url), 'utf8');
      const { code } = esbuild.transformSync(source, {
        loader: 'jsx',
        jsx: 'automatic',
        format: 'esm',
      });
      return { format: 'module', source: code, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

function installDomShim() {
  class FakeEvent {
    constructor(type, opts = {}) {
      this.type = type;
      this.bubbles = Boolean(opts.bubbles ?? true);
      this.cancelable = Boolean(opts.cancelable ?? true);
      this.defaultPrevented = false;
      this.propagationStopped = false;
      this.target = null;
      this.currentTarget = null;
    }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() { this.propagationStopped = true; }
  }

  class FakeNode {
    constructor(nodeType, nodeName) {
      this.nodeType = nodeType;
      this.nodeName = nodeName;
      this.childNodes = [];
      this.parentNode = null;
      this._text = '';
      this.listeners = new Map();
    }
    get firstChild() { return this.childNodes[0] ?? null; }
    get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
    }
    get textContent() {
      if (this.nodeType === 3) return this._text;
      if (this.nodeType === 8) return '';
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      if (this.nodeType === 3 || this.nodeType === 8) {
        this._text = String(val ?? '');
      } else {
        this.childNodes = [];
        if (val !== '' && val !== null && val !== undefined) {
          this.appendChild(new FakeNode(3, '#text'))._text = String(val);
        }
      }
    }
    get nodeValue() { return this._text; }
    set nodeValue(v) { this._text = String(v ?? ''); }
    appendChild(child) {
      if (child.nodeType === 11) {
        for (const c of [...child.childNodes]) this.appendChild(c);
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.nodeType === 11) {
        for (const c of [...newNode.childNodes]) this.insertBefore(c, refNode);
        return newNode;
      }
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.childNodes.indexOf(refNode);
      if (idx === -1) return this.appendChild(newNode);
      newNode.parentNode = this;
      this.childNodes.splice(idx, 0, newNode);
      return newNode;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx !== -1) {
        this.childNodes.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(event) {
      if (!event.target) event.target = this;
      let node = this;
      while (node && !event.propagationStopped) {
        event.currentTarget = node;
        for (const fn of node.listeners.get(event.type) ?? []) {
          fn(event);
        }
        node = event.bubbles ? node.parentNode : null;
      }
      return !event.defaultPrevented;
    }
  }

  class FakeElement extends FakeNode {
    constructor(tagName) {
      super(1, tagName.toUpperCase());
      this.tagName = tagName.toUpperCase();
      this.attributes = new Map();
      this.style = {};
      this.className = '';
      this.disabled = false;
      this.checked = false;
      this.value = '';
    }
    get ownerDocument() { return fakeDoc; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    removeAttribute(k) { this.attributes.delete(k); }
    hasAttribute(k) { return this.attributes.has(k); }
    focus() {}
    querySelector(selector) {
      const queue = [...this.childNodes];
      while (queue.length > 0) {
        const node = queue.shift();
        if (node.nodeType === 1) {
          if (selector.startsWith('#') && (node.id === selector.slice(1) || node.getAttribute('id') === selector.slice(1))) return node;
          if (!selector.startsWith('#') && node.tagName.toLowerCase() === selector.toLowerCase()) return node;
          queue.push(...node.childNodes);
        }
      }
      return null;
    }
  }

  const fakeDoc = {
    nodeType: 9,
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (text) => {
      const n = new FakeNode(3, '#text');
      n._text = String(text ?? '');
      return n;
    },
    createComment: (text) => {
      const n = new FakeNode(8, '#comment');
      n._text = String(text ?? '');
      return n;
    },
    createDocumentFragment: () => new FakeNode(11, '#document-fragment'),
    listeners: new Map(),
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    },
    activeElement: null,
    body: null,
  };
  fakeDoc.body = new FakeElement('body');

  const fakeWindow = {
    document: fakeDoc,
    location: { href: 'http://localhost/' },
    history: { state: null, replaceState() {}, pushState() {} },
    addEventListener() {},
    removeEventListener() {},
    HTMLElement: FakeElement,
    HTMLIFrameElement: class HTMLIFrameElement extends FakeElement {},
    SVGElement: class SVGElement extends FakeElement {},
    Element: FakeElement,
    Node: FakeNode,
    Event: FakeEvent,
  };
  fakeDoc.defaultView = fakeWindow;

  globalThis.window = fakeWindow;
  globalThis.document = fakeDoc;
  globalThis.HTMLElement = FakeElement;
  globalThis.HTMLIFrameElement = fakeWindow.HTMLIFrameElement;
  globalThis.SVGElement = fakeWindow.SVGElement;
  globalThis.Element = FakeElement;
  globalThis.Node = FakeNode;
  globalThis.Event = FakeEvent;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  const container = new FakeElement('div');
  fakeDoc.body.appendChild(container);
  return { container, FakeEvent };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushReact() {
  await new Promise((r) => setTimeout(r, 20));
}

function setInputValue(input, value, FakeEvent) {
  input.value = value;
  const reactPropsKey = Object.keys(input).find((k) => k.startsWith('__reactProps$'));
  if (reactPropsKey && input[reactPropsKey]?.onChange) {
    input[reactPropsKey].onChange({ target: input });
  } else {
    input.dispatchEvent(new FakeEvent('input'));
  }
}

function submitForm(form, FakeEvent) {
  const reactPropsKey = Object.keys(form).find((k) => k.startsWith('__reactProps$'));
  if (reactPropsKey && form[reactPropsKey]?.onSubmit) {
    form[reactPropsKey].onSubmit(new FakeEvent('submit'));
  } else {
    form.dispatchEvent(new FakeEvent('submit'));
  }
}

beforeEach(() => {
  useMatchStore.getState().resetForTest();
  useAuthStore.getState().logout();
});

test('FanChatPanel: unauthenticated state, successful send, POST/WS dedup, and HTTP 403/422/429/503 errors', async () => {
  const { container, FakeEvent } = installDomShim();
  const React = await import('react');
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const { MemoryRouter } = await import('react-router-dom');
  const { default: FanChatPanel } = await import('../src/components/FanChatPanel.jsx');

  useMatchStore.getState().setMatches([{ id: 'demo', title: 'Demo', currentInnings: 1 }]);
  const root = createRoot(container);
  const originalSendChat = apiClient.sendChat;

  try {
    // 1. Unauthenticated state
    await act(async () => {
      root.render(
        React.createElement(MemoryRouter, null, React.createElement(FanChatPanel, { matchId: 'demo' }))
      );
    });
    assert.match(container.textContent, /Log in as a fan to join the live chat/);

    // 2. Non-fan role (admin) shows restriction
    useAuthStore.getState().setAuth('token-admin', { id: 'admin-1', name: 'Admin', role: 'admin' });
    await act(async () => { await flushReact(); });
    assert.match(container.textContent, /Only fan accounts can post in fan chat/);

    // 3. Authenticated fan: successful send + POST/WS duplicate prevention
    useAuthStore.getState().setAuth('token-fan', { id: 'fan-1', name: 'Fan One', role: 'fan' });
    await act(async () => { await flushReact(); });

    apiClient.sendChat = async () => ({
      message: {
        id: 'chat-1',
        matchId: 'demo',
        text: 'What a six!',
        senderName: 'Fan One',
        createdAt: '2026-12-27T10:00:00.000Z',
      },
    });

    await act(async () => {
      setInputValue(container.querySelector('#fan-chat-input'), 'What a six!', FakeEvent);
      await flushReact();
    });
    await act(async () => {
      submitForm(container.querySelector('form'), FakeEvent);
      await flushReact();
    });

    assert.equal(useMatchStore.getState().chatMessages.length, 1);
    assert.match(container.textContent, /What a six!/);

    // Incoming WS duplicate with same id 'chat-1' must not duplicate
    await act(async () => {
      useMatchStore.getState().applyWsEvent('demo', {
        type: 'chat',
        id: 'chat-1',
        matchId: 'demo',
        text: 'What a six!',
        senderName: 'Fan One',
      });
      await flushReact();
    });
    assert.equal(useMatchStore.getState().chatMessages.length, 1);

    // 4. Error handling: 422, 429, 503, 403
    for (const [status, msg, expectedRegex] of [
      [422, 'Abusive language rejected', /Abusive language rejected/],
      [429, 'Rate limit exceeded: maximum 5 messages per 10 seconds', /Rate limit exceeded/],
      [503, 'Moderation service unavailable', /temporarily unavailable/],
      [403, 'Forbidden', /Only fan accounts can post in fan chat/],
    ]) {
      apiClient.sendChat = async () => {
        throw new ApiError(msg, status);
      };
      await act(async () => {
        setInputValue(container.querySelector('#fan-chat-input'), 'test msg', FakeEvent);
        await flushReact();
      });
      await act(async () => {
        submitForm(container.querySelector('form'), FakeEvent);
        await flushReact();
      });
      assert.match(container.textContent, expectedRegex);
    }
  } finally {
    apiClient.sendChat = originalSendChat;
    await act(async () => { root.unmount(); });
  }
});

test('FanChatPanel: ignores stale response after match or account switch', async () => {
  const { container, FakeEvent } = installDomShim();
  const React = await import('react');
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const { MemoryRouter } = await import('react-router-dom');
  const { default: FanChatPanel } = await import('../src/components/FanChatPanel.jsx');

  useMatchStore.getState().setMatches([
    { id: 'demo', title: 'Demo', currentInnings: 1 },
    { id: 'm2', title: 'Match 2', currentInnings: 1 },
  ]);
  useAuthStore.getState().setAuth('token-A', { id: 'user-A', name: 'User A', role: 'fan' });

  const deferred = createDeferred();
  const originalSendChat = apiClient.sendChat;
  apiClient.sendChat = () => deferred.promise;

  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        React.createElement(MemoryRouter, null, React.createElement(FanChatPanel, { matchId: 'demo' }))
      );
    });

    await act(async () => {
      setInputValue(container.querySelector('#fan-chat-input'), 'Stale chat', FakeEvent);
      await flushReact();
    });
    await act(async () => {
      submitForm(container.querySelector('form'), FakeEvent);
    });

    // Switch match before response resolves
    await act(async () => {
      useMatchStore.getState().selectMatch('m2');
      root.render(
        React.createElement(MemoryRouter, null, React.createElement(FanChatPanel, { matchId: 'm2' }))
      );
      await flushReact();
    });

    await act(async () => {
      deferred.resolve({
        message: { id: 'stale-chat', matchId: 'demo', text: 'Stale chat', senderName: 'User A' },
      });
      await flushReact();
    });

    assert.equal(useMatchStore.getState().chatMessages.length, 0);
    assert.doesNotMatch(container.textContent, /Stale chat/);
  } finally {
    apiClient.sendChat = originalSendChat;
    await act(async () => { root.unmount(); });
  }
});

test('AskMatchPanel: unauthenticated, empty validation, loading, answer, 503, resets, and stale protection', async () => {
  const { container, FakeEvent } = installDomShim();
  const React = await import('react');
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const { MemoryRouter } = await import('react-router-dom');
  const { default: AskMatchPanel } = await import('../src/components/AskMatchPanel.jsx');

  useMatchStore.getState().setMatches([
    { id: 'demo', title: 'Demo', currentInnings: 1 },
    { id: 'm2', title: 'Match 2', currentInnings: 1 },
  ]);

  const root = createRoot(container);
  const originalAskMatch = apiClient.askMatch;

  try {
    // 1. Unauthenticated
    await act(async () => {
      root.render(
        React.createElement(MemoryRouter, null, React.createElement(AskMatchPanel, { matchId: 'demo' }))
      );
    });
    assert.match(container.textContent, /Log in to ask AI questions/);

    // 2. Empty input validation
    useAuthStore.getState().setAuth('token-A', { id: 'user-A', name: 'User A', role: 'fan' });
    await act(async () => { await flushReact(); });

    await act(async () => {
      setInputValue(container.querySelector('#ask-match-input'), '   ', FakeEvent);
      await flushReact();
    });
    await act(async () => {
      submitForm(container.querySelector('form'), FakeEvent);
      await flushReact();
    });
    assert.match(container.textContent, /Please enter a question/);

    // 3. Loading state -> Successful answer
    const deferredOk = createDeferred();
    apiClient.askMatch = () => deferredOk.promise;

    await act(async () => {
      setInputValue(container.querySelector('#ask-match-input'), 'What is the score?', FakeEvent);
      await flushReact();
    });
    await act(async () => {
      submitForm(container.querySelector('form'), FakeEvent);
    });
    assert.match(container.textContent, /Checking stored match data/);

    await act(async () => {
      deferredOk.resolve({ answer: 'Innings 1 score is 10/0 in 1.0 overs.' });
      await flushReact();
    });
    assert.match(container.textContent, /Innings 1 score is 10\/0 in 1\.0 overs\./);

    // 4. Reset after match switch
    await act(async () => {
      useMatchStore.getState().selectMatch('m2');
      root.render(
        React.createElement(MemoryRouter, null, React.createElement(AskMatchPanel, { matchId: 'm2' }))
      );
      await flushReact();
    });
    assert.doesNotMatch(container.textContent, /Innings 1 score is 10\/0/);

    // 5. 503 error
    apiClient.askMatch = async () => {
      throw new ApiError('AI service unavailable', 503);
    };
    await act(async () => {
      setInputValue(container.querySelector('#ask-match-input'), 'Summarize momentum', FakeEvent);
      await flushReact();
    });
    await act(async () => {
      submitForm(container.querySelector('form'), FakeEvent);
      await flushReact();
    });
    assert.match(container.textContent, /temporarily unavailable/);

    // 6. Account switch resets and rejects stale response
    const deferredStale = createDeferred();
    apiClient.askMatch = () => deferredStale.promise;
    await act(async () => {
      setInputValue(container.querySelector('#ask-match-input'), 'Who bowled best?', FakeEvent);
      await flushReact();
    });
    await act(async () => {
      submitForm(container.querySelector('form'), FakeEvent);
    });

    await act(async () => {
      useAuthStore.getState().setAuth('token-B', { id: 'user-B', name: 'User B', role: 'fan' });
      await flushReact();
    });
    await act(async () => {
      deferredStale.resolve({ answer: 'Stale answer for User A' });
      await flushReact();
    });
    assert.doesNotMatch(container.textContent, /Stale answer for User A/);
  } finally {
    apiClient.askMatch = originalAskMatch;
    await act(async () => { root.unmount(); });
  }
});

test('FanChatPanel: ignores stale response and error on same-match account switch from User A to User B', async () => {
  const { container, FakeEvent } = installDomShim();
  const React = await import('react');
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const { MemoryRouter } = await import('react-router-dom');
  const { default: FanChatPanel } = await import('../src/components/FanChatPanel.jsx');

  useMatchStore.getState().setMatches([{ id: 'demo', title: 'Demo', currentInnings: 1 }]);
  useAuthStore.getState().setAuth('token-A', { id: 'user-A', name: 'User A', role: 'fan' });

  const deferredA = createDeferred();
  const originalSendChat = apiClient.sendChat;
  apiClient.sendChat = () => deferredA.promise;

  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        React.createElement(MemoryRouter, null, React.createElement(FanChatPanel, { matchId: 'demo' }))
      );
    });

    await act(async () => {
      setInputValue(container.querySelector('#fan-chat-input'), 'User A pending msg', FakeEvent);
      await flushReact();
    });
    await act(async () => {
      submitForm(container.querySelector('form'), FakeEvent);
    });

    // Switch directly to User B on the same selected match
    await act(async () => {
      useAuthStore.getState().setAuth('token-B', { id: 'user-B', name: 'User B', role: 'fan' });
      await flushReact();
    });

    // Resolve User A's pending request after account switch
    await act(async () => {
      deferredA.resolve({
        message: { id: 'stale-msg-A', matchId: 'demo', text: 'User A pending msg', senderName: 'User A' },
      });
      await flushReact();
    });

    assert.equal(useMatchStore.getState().chatMessages.length, 0);
    assert.doesNotMatch(container.textContent, /User A pending msg/);
    assert.equal(container.querySelector('#fan-chat-input').value, '');
    assert.equal(container.querySelector('#fan-chat-input').disabled, false);
    assert.match(container.textContent, /Send/);

    // Also verify a stale error from User A after switching to User B is ignored
    useAuthStore.getState().setAuth('token-A-2', { id: 'user-A', name: 'User A', role: 'fan' });
    await act(async () => { await flushReact(); });

    const deferredAErr = createDeferred();
    apiClient.sendChat = () => deferredAErr.promise;
    await act(async () => {
      setInputValue(container.querySelector('#fan-chat-input'), 'User A error msg', FakeEvent);
      await flushReact();
    });
    await act(async () => {
      submitForm(container.querySelector('form'), FakeEvent);
    });

    await act(async () => {
      useAuthStore.getState().setAuth('token-B-2', { id: 'user-B', name: 'User B', role: 'fan' });
      await flushReact();
    });

    await act(async () => {
      deferredAErr.reject(new ApiError('Rejected by moderation', 422));
      await flushReact();
    });

    assert.doesNotMatch(container.textContent, /Rejected by moderation/);
    assert.equal(container.querySelector('#fan-chat-input').disabled, false);
  } finally {
    apiClient.sendChat = originalSendChat;
    await act(async () => { root.unmount(); });
  }
});
