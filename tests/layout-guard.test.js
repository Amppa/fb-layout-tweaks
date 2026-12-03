// tests/layout-guard.test.js
// Unit tests for the Architectural Layout Guard & Negative Invariant Enforcer

const test = require('node:test');
const assert = require('node:assert');

// Ensure self exists for defaults
globalThis.self ??= globalThis;
require('../src/shared/defaults.js');

const {
  isSafeExclusiveContainer,
  verifyLayoutHealth,
  tripLayoutCircuitBreaker,
  setCurrentSettings,
  CRITICAL_LAYOUT_SELECTORS
} = require('../src/content/content.js');

test('CRITICAL_LAYOUT_SELECTORS includes core layout foundations', () => {
  assert.ok(CRITICAL_LAYOUT_SELECTORS.includes('[role="main"]'));
  assert.ok(CRITICAL_LAYOUT_SELECTORS.includes('header'));
  assert.ok(CRITICAL_LAYOUT_SELECTORS.includes('[role="banner"]'));
  assert.ok(CRITICAL_LAYOUT_SELECTORS.includes('[role="navigation"]'));
});

test('isSafeExclusiveContainer rejects null, body, or documentElement candidates', () => {
  const fakeTarget = { contains: () => false };
  assert.strictEqual(isSafeExclusiveContainer(null, fakeTarget), false);
  assert.strictEqual(isSafeExclusiveContainer(fakeTarget, null), false);
});

test('isSafeExclusiveContainer rejects parent container when it contains main feed (anti-false-positive invariant)', () => {
  const mainFeedNode = { id: 'main-feed' };
  const rightRailNode = { id: 'right-rail', contains: (el) => el === rightRailNode };

  const threeColumnContainer = {
    children: [
      { id: 'left-rail', tagName: 'DIV', offsetWidth: 300, offsetHeight: 800, getAttribute: () => 'navigation' },
      mainFeedNode,
      rightRailNode
    ],
    querySelectorAll: (selector) => {
      if (selector === '[role="main"]') return [mainFeedNode];
      return [];
    }
  };

  const isSafe = isSafeExclusiveContainer(threeColumnContainer, rightRailNode);
  assert.strictEqual(
    isSafe,
    false,
    'A multi-column container holding [role="main"] must NEVER be recognized as an exclusive right rail parent'
  );
});

test('isSafeExclusiveContainer rejects container when it contains other critical sections', () => {
  const headerNode = { id: 'header' };
  const targetNode = { id: 'target', contains: (el) => el === targetNode };

  const container = {
    children: [headerNode, targetNode],
    querySelectorAll: (selector) => {
      if (selector === 'header' || selector === '[role="banner"]') return [headerNode];
      return [];
    }
  };

  assert.strictEqual(
    isSafeExclusiveContainer(container, targetNode),
    false,
    'Container enclosing header/banner landmark must be rejected'
  );
});

test('isSafeExclusiveContainer rejects container when it has unrelated visible layout siblings', () => {
  const targetNode = { id: 'target', contains: (el) => el === targetNode };
  const siblingNode = {
    id: 'sibling',
    tagName: 'DIV',
    offsetWidth: 200,
    offsetHeight: 400,
    getAttribute: (attr) => (attr === 'role' ? 'complementary' : null)
  };

  const container = {
    children: [targetNode, siblingNode],
    querySelectorAll: () => []
  };

  assert.strictEqual(
    isSafeExclusiveContainer(container, targetNode),
    false,
    'Container with active layout sibling elements must not be treated as an exclusive wrapper'
  );
});

test('isSafeExclusiveContainer approves dedicated single-child wrapper for target element', () => {
  const targetNode = { id: 'right-rail', contains: (el) => el === targetNode };
  const exclusiveWrapper = {
    children: [targetNode],
    querySelectorAll: () => []
  };

  assert.strictEqual(
    isSafeExclusiveContainer(exclusiveWrapper, targetNode),
    true,
    'Dedicated single-child wrapper without critical section intrusion must be approved'
  );
});

// Helper to run verifyLayoutHealth with isolated mock DOM globals
function withMockDom({ hidden = false, docClasses = [], mains = [], railParents = [] }, fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevInfo = console.info;

  const classSet = new Set(docClasses);
  const logs = [];
  console.info = (msg) => logs.push(msg);

  globalThis.window = {
    location: { pathname: '/' },
    getComputedStyle: (el) => el._style || { display: 'block', visibility: 'visible' }
  };

  globalThis.document = {
    hidden,
    visibilityState: hidden ? 'hidden' : 'visible',
    documentElement: {
      classList: {
        contains: (c) => classSet.has(c),
        remove: (c) => classSet.delete(c)
      }
    },
    querySelector: (sel) => {
      if (sel === '.fb-layout-tweaks-right-rail-parent') return railParents[0] || null;
      return mains[0] || null;
    },
    querySelectorAll: (sel) => {
      if (sel === '.fb-layout-tweaks-right-rail-parent') return railParents;
      return mains;
    }
  };

  setCurrentSettings({ enabled: true, sidebarScope: 'global' });

  try {
    return fn({ classSet, logs });
  } finally {
    setCurrentSettings(null);
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    console.info = prevInfo;
  }
}

test('verifyLayoutHealth skips check when tab is hidden in background', () => {
  const collapsedMain = { offsetWidth: 0, offsetHeight: 0, closest: () => ({}) };
  withMockDom({
    hidden: true,
    docClasses: ['fb-layout-tweaks-hide-right-rail'],
    mains: [collapsedMain]
  }, ({ classSet, logs }) => {
    assert.strictEqual(verifyLayoutHealth(), true);
    assert.strictEqual(logs.length, 0);
    assert.ok(classSet.has('fb-layout-tweaks-hide-right-rail'));
  });
});

test('verifyLayoutHealth skips check when no right-rail rules are active', () => {
  const collapsedMain = { offsetWidth: 0, offsetHeight: 0, closest: () => ({}) };
  withMockDom({
    hidden: false,
    docClasses: [],
    mains: [collapsedMain]
  }, ({ logs }) => {
    assert.strictEqual(verifyLayoutHealth(), true);
    assert.strictEqual(logs.length, 0);
  });
});

test('verifyLayoutHealth passes when a hidden SPA [role="main"] precedes a visible one', () => {
  const hiddenMain = { offsetWidth: 0, offsetHeight: 0, _style: { display: 'none', visibility: 'visible' }, closest: () => ({}) };
  const visibleMain = { offsetWidth: 680, offsetHeight: 900, _style: { display: 'block', visibility: 'visible' }, closest: () => null };
  withMockDom({
    hidden: false,
    docClasses: ['fb-layout-tweaks-hide-right-rail'],
    mains: [hiddenMain, visibleMain]
  }, ({ classSet, logs }) => {
    assert.strictEqual(verifyLayoutHealth(), true);
    assert.strictEqual(logs.length, 0);
    assert.ok(classSet.has('fb-layout-tweaks-hide-right-rail'));
  });
});

test('verifyLayoutHealth treats display:contents main container with 0x0 offset box as healthy', () => {
  const contentsMain = { offsetWidth: 0, offsetHeight: 0, _style: { display: 'contents', visibility: 'visible' }, closest: () => ({}) };
  withMockDom({
    hidden: false,
    docClasses: ['fb-layout-tweaks-hide-right-rail'],
    mains: [contentsMain]
  }, ({ classSet, logs }) => {
    assert.strictEqual(verifyLayoutHealth(), true);
    assert.strictEqual(logs.length, 0);
    assert.ok(classSet.has('fb-layout-tweaks-hide-right-rail'));
  });
});

test('verifyLayoutHealth ignores collapsed main container not enclosed by right-rail rules', () => {
  const unrelatedCollapsedMain = { offsetWidth: 0, offsetHeight: 0, _style: { display: 'block', visibility: 'visible' }, closest: () => null };
  withMockDom({
    hidden: false,
    docClasses: ['fb-layout-tweaks-hide-right-rail'],
    mains: [unrelatedCollapsedMain]
  }, ({ classSet, logs }) => {
    assert.strictEqual(verifyLayoutHealth(), true);
    assert.strictEqual(logs.length, 0);
    assert.ok(classSet.has('fb-layout-tweaks-hide-right-rail'));
  });
});

test('verifyLayoutHealth trips circuit breaker when all main landmarks are collapsed under active right-rail rules', () => {
  const collapsedMain = { offsetWidth: 0, offsetHeight: 0, _style: { display: 'block', visibility: 'visible' }, closest: () => ({}) };
  const railParentClasses = new Set(['fb-layout-tweaks-right-rail-parent']);
  const railParent = {
    classList: {
      remove: (c) => railParentClasses.delete(c)
    }
  };
  withMockDom({
    hidden: false,
    docClasses: ['fb-layout-tweaks-hide-right-rail'],
    mains: [collapsedMain],
    railParents: [railParent]
  }, ({ classSet, logs }) => {
    assert.strictEqual(verifyLayoutHealth(), false);
    assert.strictEqual(logs.length, 1);
    assert.strictEqual(classSet.has('fb-layout-tweaks-hide-right-rail'), false);
    assert.strictEqual(railParentClasses.has('fb-layout-tweaks-right-rail-parent'), false);
  });
});
