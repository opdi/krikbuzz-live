import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { useMatchStore } from '../src/store/useMatchStore.js';
import { useAuthStore } from '../src/store/useAuthStore.js';
import { apiClient } from '../src/api/client.js';

// Register synchronous JSX loader using existing esbuild dependency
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
      for (const fn of this.listeners.get(event.type) ?? []) fn(event);
      return true;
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
    addEventListener: () => {},
    removeEventListener: () => {},
    activeElement: null,
    body: null,
  };
  fakeDoc.body = new FakeElement('body');

  const fakeWindow = {
    document: fakeDoc,
    location: { href: 'http://localhost/' },
    history: {
      state: null,
      replaceState() {},
      pushState() {},
    },
    addEventListener() {},
    removeEventListener() {},
    HTMLElement: FakeElement,
    HTMLIFrameElement: class HTMLIFrameElement extends FakeElement {},
    SVGElement: class SVGElement extends FakeElement {},
    Element: FakeElement,
    Node: FakeNode,
    Event: class Event { constructor(type) { this.type = type; } },
  };
  fakeDoc.defaultView = fakeWindow;

  globalThis.window = fakeWindow;
  globalThis.document = fakeDoc;
  globalThis.HTMLElement = FakeElement;
  globalThis.HTMLIFrameElement = fakeWindow.HTMLIFrameElement;
  globalThis.SVGElement = fakeWindow.SVGElement;
  globalThis.Element = FakeElement;
  globalThis.Node = FakeNode;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  return { container: new FakeElement('div') };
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

beforeEach(() => {
  useMatchStore.getState().resetForTest();
  useAuthStore.getState().logout();
});

test('recordPrediction stores prediction by innings:over and selectMatch clears stale predictions and leaderboard', () => {
  const store = useMatchStore;
  store.getState().setMatches([
    { id: 'demo', title: 'Demo', currentInnings: 1 },
    { id: 'm2', title: 'Match 2', currentInnings: 1 },
  ]);

  store.getState().recordPrediction({
    id: 'p1',
    matchId: 'demo',
    innings: 1,
    over: 2,
    bucket: '6-10',
  });
  store.getState().setLeaderboard([
    { userId: 'u1', name: 'Fan One', points: 10, exactCount: 1, nearCount: 0 },
  ]);

  assert.equal(store.getState().submittedPredictions['1:2'].bucket, '6-10');
  assert.equal(store.getState().leaderboard.length, 1);

  store.getState().selectMatch('m2');
  assert.deepEqual(store.getState().submittedPredictions, {});
  assert.deepEqual(store.getState().leaderboard, []);
  assert.equal(store.getState().leaderboardError, '');
});

test('setLeaderboard normalizes non-array responses safely', () => {
  const store = useMatchStore;
  store.getState().setLeaderboard(null);
  assert.deepEqual(store.getState().leaderboard, []);

  store.getState().setLeaderboard([
    { userId: 'u1', name: 'Alice', points: 13 },
    { userId: 'u2', name: 'Bob', points: 3 },
  ]);
  assert.equal(store.getState().leaderboard.length, 2);
  assert.equal(store.getState().leaderboard[0].points, 13);
});

test('setSubmittedPredictions restores user predictions on reload and clearUserPredictions clears on logout/user change', () => {
  const store = useMatchStore;
  store.getState().setSubmittedPredictions([
    { id: 'p1', innings: 1, over: 1, bucket: '0-5', isResolved: true, pointsAwarded: 10 },
    { id: 'p2', innings: 1, over: 2, bucket: '6-10', isResolved: false, pointsAwarded: 0 },
  ]);

  assert.equal(store.getState().submittedPredictions['1:1'].pointsAwarded, 10);
  assert.equal(store.getState().submittedPredictions['1:2'].bucket, '6-10');

  store.getState().clearUserPredictions();
  assert.deepEqual(store.getState().submittedPredictions, {});
});

test('PredictionPanel clears User A predictions immediately on direct account switch and rejects stale responses', async () => {
  const { container } = installDomShim();
  const React = await import('react');
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const { MemoryRouter } = await import('react-router-dom');
  const { default: PredictionPanel } = await import('../src/components/PredictionPanel.jsx');

  const match = { id: 'demo', title: 'Demo Match', teamA: 'IND', teamB: 'AUS', status: 'LIVE', currentInnings: 1 };
  useMatchStore.getState().setMatches([match]);

  // Deferred promises controlled by test
  const deferredA1 = createDeferred();
  const deferredB1 = createDeferred();
  const deferredAStale = createDeferred();
  const deferredB2 = createDeferred();

  const originalGetMyPredictions = apiClient.getMyPredictions;
  apiClient.getMyPredictions = (_matchId, token) => {
    if (token === 'token-A') return deferredA1.promise;
    if (token === 'token-B') return deferredB1.promise;
    if (token === 'token-A-stale') return deferredAStale.promise;
    if (token === 'token-B-2') return deferredB2.promise;
    return Promise.resolve({ predictions: [] });
  };

  const root = createRoot(container);

  try {
    // 1. Mount PredictionPanel with User A authenticated
    useAuthStore.getState().setAuth('token-A', { id: 'user-A', name: 'User A', role: 'fan' });
    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(PredictionPanel, { match })
        )
      );
    });

    // 2-3. Resolve User A's prediction and verify it appears in UI and store
    await act(async () => {
      deferredA1.resolve({
        predictions: [{ id: 'pred-A', innings: 1, over: 1, bucket: '0-5', isResolved: false, pointsAwarded: 0 }],
      });
      await flushReact();
    });

    assert.equal(useMatchStore.getState().submittedPredictions['1:1']?.bucket, '0-5');
    assert.match(container.textContent, /Predicted:\s*0-5/);
    assert.match(container.textContent, /Inn 1, Over 1:\s*0-5/);

    // 4-5. Switch directly to User B while keeping the same match selected
    await act(async () => {
      useAuthStore.getState().setAuth('token-B', { id: 'user-B', name: 'User B', role: 'fan' });
      await flushReact();
    });

    // User A's predictions must be cleared immediately BEFORE User B's API request resolves
    assert.deepEqual(useMatchStore.getState().submittedPredictions, {});
    assert.doesNotMatch(container.textContent, /Predicted:\s*0-5/);
    assert.doesNotMatch(container.textContent, /Inn 1, Over 1:\s*0-5/);

    // Resolve User B's API request -> only User B's predictions appear
    await act(async () => {
      deferredB1.resolve({
        predictions: [{ id: 'pred-B', innings: 1, over: 2, bucket: '11+', isResolved: false, pointsAwarded: 0 }],
      });
      await flushReact();
    });
    assert.equal(useMatchStore.getState().submittedPredictions['1:1'], undefined);
    assert.equal(useMatchStore.getState().submittedPredictions['1:2']?.bucket, '11+');
    assert.match(container.textContent, /Inn 1, Over 2:\s*11\+/);

    // 6-9. Trigger an in-flight User A request, switch to User B before it resolves,
    // then resolve stale User A response first and verify it cannot overwrite User B.
    await act(async () => {
      useAuthStore.getState().setAuth('token-A-stale', { id: 'user-A', name: 'User A', role: 'fan' });
      await flushReact();
    });
    await act(async () => {
      useAuthStore.getState().setAuth('token-B-2', { id: 'user-B', name: 'User B', role: 'fan' });
      await flushReact();
    });

    await act(async () => {
      deferredAStale.resolve({
        predictions: [{ id: 'pred-A-stale', innings: 1, over: 1, bucket: '0-5', isResolved: false, pointsAwarded: 0 }],
      });
      await flushReact();
    });
    assert.deepEqual(useMatchStore.getState().submittedPredictions, {});
    assert.doesNotMatch(container.textContent, /Inn 1, Over 1:\s*0-5/);

    await act(async () => {
      deferredB2.resolve({
        predictions: [{ id: 'pred-B-2', innings: 1, over: 2, bucket: '11+', isResolved: false, pointsAwarded: 0 }],
      });
      await flushReact();
    });

    assert.equal(useMatchStore.getState().submittedPredictions['1:1'], undefined);
    assert.equal(useMatchStore.getState().submittedPredictions['1:2']?.bucket, '11+');
    assert.match(container.textContent, /Inn 1, Over 2:\s*11\+/);
    assert.doesNotMatch(container.textContent, /Inn 1, Over 1:\s*0-5/);
  } finally {
    apiClient.getMyPredictions = originalGetMyPredictions;
    await act(async () => {
      root.unmount();
    });
  }
});
