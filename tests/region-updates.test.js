const test = require('node:test');
const assert = require('node:assert/strict');
const {
  addScanScope, tagRailElements, refreshRegionBindings, queueRegionMutations,
  handleLifecycleMutations, runThrottledScan, disconnectRegions, setCurrentSettings
} = require('../src/content/content.js');

class Element {
  constructor(tag, attributes = {}) {
    this.tagName = tag.toUpperCase();
    this.nodeType = 1;
    this.attributes = attributes;
    this.children = [];
    this.parentElement = null;
    this.isConnected = true;
    this.dataset = {};
    const classes = new Set();
    this.classList = {
      add: name => classes.add(name),
      contains: name => classes.has(name),
      toggle: (name, value) => value ? classes.add(name) : classes.delete(name)
    };
  }
  append(child) {
    this.children.push(child);
    child.parentElement = this;
    return child;
  }
  matches(selectors) {
    return selectors.split(',').some(value => {
      const selector = value.trim();
      if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
      const match = selector.match(/^(\w+)?(?:\[([\w-]+)(\*?=)"([^"]+)"\])?$/);
      if (!match) return false;
      const [, tag, key, operator, expected] = match;
      if (tag && tag.toUpperCase() !== this.tagName) return false;
      if (!key) return Boolean(tag);
      return operator === '*=' ? (this.attributes[key] || '').includes(expected) : this.attributes[key] === expected;
    });
  }
  contains(child) {
    for (let node = child; node; node = node.parentElement) if (node === this) return true;
    return false;
  }
  closest(selector) {
    for (let node = this; node; node = node.parentElement) if (node.matches(selector)) return node;
    return null;
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [ ...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector) ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  addEventListener() {}
  removeEventListener() {}
}

test('scan queue retains only connected, non-overlapping subtrees', () => {
  const root = new Element('div');
  const parent = root.append(new Element('div'));
  const child = parent.append(new Element('img'));
  const scopes = new Set();
  addScanScope(scopes, child);
  addScanScope(scopes, parent);
  addScanScope(scopes, child);
  assert.deepEqual([...scopes], [parent]);
  const removed = new Element('div');
  removed.isConnected = false;
  addScanScope(scopes, removed);
  assert.equal(scopes.size, 1);
});

test('rail classification preserves icons and updates replaced heading contents', () => {
  const rail = new Element('div');
  const row = rail.append(new Element('a'));
  const avatar = row.append(new Element('span'));
  avatar.append(new Element('img'));
  const label = row.append(new Element('span'));
  const wrapper = rail.append(new Element('div'));
  const heading = wrapper.append(new Element('h3'));
  const headingText = heading.append(new Element('span'));
  tagRailElements(rail, new Set([rail]));
  assert.equal(avatar.classList.contains('fb-layout-tweaks-rail-label'), false);
  assert.equal(label.classList.contains('fb-layout-tweaks-rail-label'), true);
  assert.equal(wrapper.classList.contains('fb-layout-tweaks-rail-heading'), true);
  assert.equal(headingText.classList.contains('fb-layout-tweaks-rail-heading-text'), true);
  heading.append(new Element('svg'));
  tagRailElements(rail, new Set([heading]));
  assert.equal(wrapper.classList.contains('fb-layout-tweaks-rail-heading'), false);
  assert.equal(headingText.classList.contains('fb-layout-tweaks-rail-heading-text'), false);
});

function withRegions(callback) {
  const body = new Element('body');
  const feed = body.append(new Element('div', { role: 'main' }));
  const events = [];
  let queries = 0;
  const observers = [];
  globalThis.document = {
    documentElement: { dataset: { fbLtDebug: '1' } },
    querySelectorAll: selector => { queries++; return body.querySelectorAll(selector); },
    dispatchEvent: event => events.push(event.detail)
  };
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(root) { this.root = root; }
    disconnect() { this.disconnected = true; }
  };
  globalThis.CustomEvent = class { constructor(type, options) { this.detail = options.detail; } };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  setCurrentSettings({ enabled: true, sidebarScope: 'global', trimLeftItems: false,
    hoverExpandLeftRail: false, trimRightRail: 'visible', trimMainFeed: true,
    feedMediaHeight: 'default', extendShareToGroupList: true });
  try {
    refreshRegionBindings();
    runThrottledScan();
    callback({ body, feed, events, observers, queryCount: () => queries });
  } finally {
    disconnectRegions();
    setCurrentSettings(null);
    for (const key of ['document', 'MutationObserver', 'CustomEvent', 'requestAnimationFrame', 'cancelAnimationFrame']) delete globalThis[key];
  }
}

test('feed additions never rescan sidebars or rediscover document containers', () => {
  withRegions(({ feed, events, queryCount }) => {
    const before = queryCount();
    const image = feed.append(new Element('img'));
    const record = { type: 'childList', target: feed, addedNodes: [image] };
    queueRegionMutations('feed', feed, [record]);
    handleLifecycleMutations([record]);
    runThrottledScan();
    assert.equal(queryCount(), before);
    assert.deepEqual(events.at(-1).regions, { left: 0, right: 0, feed: 1, dialog: 0 });
  });
});

test('container replacement disconnects the old observer and binds the new feed', () => {
  withRegions(({ body, feed, observers }) => {
    feed.isConnected = false;
    body.children = [];
    const replacement = body.append(new Element('div', { role: 'main' }));
    handleLifecycleMutations([{ type: 'childList', target: body, addedNodes: [replacement], removedNodes: [feed] }]);
    runThrottledScan();
    assert.equal(observers[0].disconnected, true);
    assert.equal(observers.at(-1).root, replacement);
  });
});

test('dialogs inserted inside a feed receive their own regional observer', () => {
  withRegions(({ feed, observers }) => {
    const dialog = feed.append(new Element('div', { role: 'dialog' }));
    handleLifecycleMutations([{ type: 'childList', target: feed, addedNodes: [dialog] }]);
    runThrottledScan();
    assert.ok(observers.some(observer => observer.root === dialog));
  });
});

test('character changes in React comment nodes are routed through their parent element', () => {
  withRegions(({ body, events }) => {
    const rail = body.append(new Element('div'));
    const comment = { nodeType: 8, parentElement: rail, isConnected: true };
    queueRegionMutations('left', rail, [{ type: 'characterData', target: comment }]);
    assert.doesNotThrow(() => runThrottledScan());
    assert.equal(events.at(-1).regions.left, 1);
  });
});
