/**
 * FB Layout Tweaks - Content Script
 * Applies CSS class tokens to document.documentElement based on user preferences,
 * and runs a targeted dynamic scan for asynchronous items like Ads Manager.
 */

(() => {
  let currentSettings = null;
  let appliedSettings = null;
  let appliedPathname = null;
  let expandTimer = null;
  let collapseTimer = null;
  let isRailExpanded = false;
  let rightExpandTimer = null;
  let rightCollapseTimer = null;
  let isRightRailExpanded = false;

  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  const LABEL_SCAN_COOLDOWN_MS = 1000;
  let adsLabelScanAfter = 0;
  let crisisLabelScanAfter = 0;
  let adsManagerTaggedEl = null;
  let crisisResponseTaggedEl = null;
  let shortcutsTaggedEl = null;

  function resetLeftRailLabelScanCache() {
    adsLabelScanAfter = 0;
    crisisLabelScanAfter = 0;
    adsManagerTaggedEl = null;
    crisisResponseTaggedEl = null;
    shortcutsTaggedEl = null;
  }

  const RAIL_MISS_COOLDOWN_MS = 250;
  const RIGHT_RAIL_SCAN_COOLDOWN_MS = 1000;
  let leftRailTaggedEl = null;
  let rightRailTaggedEl = null;
  let leftRailMissAfter = 0;
  let rightRailMissAfter = 0;
  let rightSponsoredScanAfter = 0;
  let rightBirthdaysScanAfter = 0;
  let rightMetaAiScanAfter = 0;
  let rightSponsoredTaggedEl = null;
  let rightBirthdaysTaggedEl = null;
  let rightMetaAiTaggedEl = null;

  function isConnectedEl(el) {
    return Boolean(el && el.isConnected !== false);
  }

  function isDescendantOf(child, parent) {
    if (!child || !parent) return false;
    if (child === parent) return true;
    if (typeof parent.contains === 'function') {
      try {
        return parent.contains(child);
      } catch (_) {}
    }
    let curr = child.parentElement;
    while (curr) {
      if (curr === parent) return true;
      curr = curr.parentElement;
    }
    return false;
  }

  function resetRailTaggingMissCache() {
    leftRailMissAfter = 0;
    rightRailMissAfter = 0;
  }

  function resetRightRailScanCache() {
    rightSponsoredScanAfter = 0;
    rightBirthdaysScanAfter = 0;
    rightMetaAiScanAfter = 0;
    rightSponsoredTaggedEl = null;
    rightBirthdaysTaggedEl = null;
    rightMetaAiTaggedEl = null;
  }

  function setRailExpanded(expanded) {
    if (isRailExpanded === expanded) return;
    isRailExpanded = expanded;
    document.documentElement.classList.toggle('fb-layout-tweaks-rail-expanded', expanded);
  }

  function setRightRailExpanded(expanded) {
    if (isRightRailExpanded === expanded) return;
    isRightRailExpanded = expanded;
    document.documentElement.classList.toggle('fb-layout-tweaks-right-rail-expanded', expanded);
  }

  function getUiCleanClassName(key) {
    // Maps show* settings keys to hide-based fb-layout-tweaks-* CSS tokens
    // (content.css rules suppress elements when the hide token is present).
    if (key === 'showLeftMetaAI') return 'fb-layout-tweaks-hide-left-metaai';
    if (key === 'showRightMetaAI') return 'fb-layout-tweaks-hide-right-metaai';
    return 'fb-layout-tweaks-' + key.replace(/^show/, 'hide').replace(/([A-Z])/g, '-$1').toLowerCase();
  }

  function deriveLayoutClasses(settings, isSidebarActive, isWidePage = false) {
    const classes = new Set();
    if (!settings || settings.enabled === false) return classes;

    const trimTopNav = settings.trimTopNav !== false;
    const trimLeftItems = isSidebarActive && settings.trimLeftItems !== false;
    const rightRailMode = normalizeRightRailMode(settings.trimRightRail, isSidebarActive);
    const isHoverRightRail = rightRailMode === 'hover';
    const isHideRightRail = rightRailMode === 'hidden';
    const trimMainFeed = isSidebarActive && settings.trimMainFeed !== false;

    for (const [key, value] of Object.entries(settings)) {
      if (!key.startsWith('show')) continue;
      if (key === 'showLeftProfile') continue; // Fixed anchor (Profile) has no hide rule
      const sectionActive = key.startsWith('showTop') ? trimTopNav
        : key.startsWith('showRight') ? (rightRailMode !== 'visible')
        : trimLeftItems;
      if (sectionActive && value === false) {
        classes.add(getUiCleanClassName(key));
      }
    }

    if (isSidebarActive && Boolean(settings.hoverExpandLeftRail)) {
      classes.add('fb-layout-tweaks-hover-expand-left-rail');
    }
    if (isHoverRightRail) {
      classes.add('fb-layout-tweaks-hover-expand-right-rail');
    }
    if (isHideRightRail) {
      classes.add('fb-layout-tweaks-hide-right-rail');
    }

    if (trimMainFeed && Boolean(settings.centerMainFeed)) {
      classes.add('fb-layout-tweaks-center-main-feed');
    }

    if (Boolean(settings.extendShareToGroupList)) {
      classes.add('fb-layout-tweaks-extend-share-to-group-list');
    }

    if (trimMainFeed) {
      const feedWidth = settings.feedWidth;
      if (feedWidth === 'w50') classes.add('fb-layout-tweaks-feed-width-50');
      else if (feedWidth === 'w60') classes.add('fb-layout-tweaks-feed-width-60');
      else if (feedWidth === 'w70') classes.add('fb-layout-tweaks-feed-width-70');
      else if (feedWidth === 'w75') classes.add('fb-layout-tweaks-feed-width-75');
      else if (feedWidth === 'w80') classes.add('fb-layout-tweaks-feed-width-80');
      else if (feedWidth === 'w90') classes.add('fb-layout-tweaks-feed-width-90');
      else if (feedWidth === 'w100') classes.add('fb-layout-tweaks-feed-width-100');

      if (isWidePage && feedWidth && feedWidth !== 'default') {
        classes.add('fb-layout-tweaks-wide-page');
      }

      const feedFontSize = settings.feedFontSize;
      if (feedFontSize === 'f150') classes.add('fb-layout-tweaks-feed-font-150');
      else if (feedFontSize === 'f200') classes.add('fb-layout-tweaks-feed-font-200');
      else if (feedFontSize === 'f300') classes.add('fb-layout-tweaks-feed-font-300');

      const feedMediaHeight = settings.feedMediaHeight;
      if (feedMediaHeight === 'h75') classes.add('fb-layout-tweaks-feed-media-h75');
      else if (feedMediaHeight === 'h50') classes.add('fb-layout-tweaks-feed-media-h50');
      else if (feedMediaHeight === 'h25') classes.add('fb-layout-tweaks-feed-media-h25');
      else if (feedMediaHeight === 'px500') classes.add('fb-layout-tweaks-feed-media-px500');
      else if (feedMediaHeight === 'px400') classes.add('fb-layout-tweaks-feed-media-px400');
      else if (feedMediaHeight === 'px300') classes.add('fb-layout-tweaks-feed-media-px300');
      else if (feedMediaHeight === 'px200') classes.add('fb-layout-tweaks-feed-media-px200');
    }

    return classes;
  }

  function applyUiCleanClasses(settings) {
    if (!settings) return;
    const pathname = typeof window === 'undefined' ? '' : window.location.pathname;
    const refresh = new Set();
    if (!appliedSettings || pathname !== appliedPathname ||
        settings.enabled !== appliedSettings.enabled || settings.sidebarScope !== appliedSettings.sidebarScope) {
      for (const name of ['left', 'right', 'feed', 'dialog']) refresh.add(name);
    } else {
      for (const key of Object.keys(settings)) {
        if (settings[key] === appliedSettings[key]) continue;
        if (key.startsWith('showLeft') || key === 'trimLeftItems' || key === 'hoverExpandLeftRail') refresh.add('left');
        if (key.startsWith('showRight') || key === 'trimRightRail') refresh.add('right');
        if (key.startsWith('feed') || key === 'trimMainFeed' || key === 'centerMainFeed') refresh.add('feed');
        if (key === 'extendShareToGroupList') refresh.add('dialog');
      }
    }
    appliedSettings = { ...settings };
    appliedPathname = pathname;
    if (refresh.has('left')) resetLeftRailLabelScanCache();
    if (refresh.has('right')) resetRightRailScanCache();
    const root = document.documentElement;
    if (!root) return;

    const isMasterEnabled = settings.enabled !== false;
    const isSidebarActive = isSidebarScopeActive(settings);

    const targetClasses = deriveLayoutClasses(settings, isSidebarActive, isWideLayoutPage());

    // Synchronize root layout classes efficiently
    const currentClasses = Array.from(root.classList);
    for (const cls of currentClasses) {
      if (cls.startsWith('fb-layout-tweaks-') &&
          cls !== 'fb-layout-tweaks-rail-expanded' &&
          cls !== 'fb-layout-tweaks-right-rail-expanded' &&
          !targetClasses.has(cls)) {
        root.classList.remove(cls);
      }
    }
    for (const cls of targetClasses) {
      if (!root.classList.contains(cls)) {
        root.classList.add(cls);
      }
    }

    // Stop auto refresh: the MAIN-world guard reads this flag at event time.
    if (isMasterEnabled && settings.stopAutoRefresh === true) {
      root.dataset.fbLtStopAutoRefresh = '1';
    } else {
      root.removeAttribute('data-fb-lt-stop-auto-refresh');
    }

    const isHoverExpand = targetClasses.has('fb-layout-tweaks-hover-expand-left-rail');
    const isHoverRightRail = targetClasses.has('fb-layout-tweaks-hover-expand-right-rail');
    const feedMediaHeight = (isMasterEnabled && isSidebarActive && settings.trimMainFeed !== false)
      ? (settings.feedMediaHeight || 'default')
      : 'default';

    if (feedMediaHeight !== 'default') {
      lastAppliedFeedMediaMode = feedMediaHeight;
    } else if (lastAppliedFeedMediaMode && lastAppliedFeedMediaMode !== 'default') {
      restoreFeedMedia();
      lastAppliedFeedMediaMode = 'default';
    }

    if (!isHoverExpand && isRailExpanded) {
      setRailExpanded(false);
    }
    if (!isHoverRightRail && isRightRailExpanded) {
      setRightRailExpanded(false);
    }

    if (!isMasterEnabled || settings.extendShareToGroupList !== true) {
      clearShareGroupPanelTags();
    }
    if (!isMasterEnabled || settings.showLeftCrisisResponse !== false) {
      clearCrisisResponseTags();
    }
    if (!isMasterEnabled || settings.showLeftAdsManager !== false) {
      clearAdsManagerTags();
    }
    if (!isMasterEnabled || settings.showLeftShortcuts !== false) {
      clearShortcutsTags();
    }

    if (isMasterEnabled) {
      triggerThrottledScan(true, refresh);
    } else {
      disconnectRegions();
    }
  }

  function isAdsManagerHidden() {
    if (!currentSettings) return false;
    return currentSettings.showLeftAdsManager === false;
  }

  let lastAppliedFeedMediaMode = null;
  let isFeedScopeActive = false;
  let homeFeedRoot = null;

  function rememberHomeFeedRoot() {
    if (!homeFeedRoot?.isConnected && typeof document !== 'undefined') {
      homeFeedRoot = document.querySelector(
        ':is([role="main"], [data-pagelet="Feed"], div[role="feed"]):not([role="dialog"] *, [aria-modal="true"] *)'
      );
    }
  }

  function isGroupPostPath(pathname) {
    return /^\/groups\/[^/]+\/(?:posts|permalink)\/[^/]+(?:\/|$)/i.test(pathname);
  }

  function hasConnectedHomeFeed() {
    if (typeof document === 'undefined') return false;
    const feed = document.querySelector(
      '[data-pagelet="Feed"], div[role="feed"], div[data-pagelet^="FeedUnit"], div[role="article"], [role="main"]'
    );
    return Boolean(feed && feed.isConnected !== false);
  }

  function isOverlayState(pathname) {
    if (typeof document !== 'undefined') {
      const hasOverlayEl = Boolean(
        document.querySelector('[role="dialog"], [aria-modal="true"], [data-pagelet="MediaViewer"], [data-pagelet*="Photo"], [data-pagelet*="Media"]')
      );
      if (hasOverlayEl) return true;
    }
    if (!pathname) return false;
    const p = pathname.toLowerCase();
    return p.includes('photo') ||
      p.includes('/posts/') ||
      p.includes('permalink') ||
      p.includes('/media/') ||
      p.includes('/stories/') ||
      p.includes('/reel/') ||
      p.includes('/watch');
  }

  // Wide non-feed pages (e.g. user profiles with ~1300px native two-column layout)
  // use a minimum width floor so percentage feedWidth options enlarge without shrinking.
  function isWideLayoutPage() {
    if (typeof window === 'undefined' || !window.location) return false;
    const pathname = window.location.pathname;
    if (typeof self !== 'undefined' && self.isFeedPage && self.isFeedPage(pathname)) {
      return false;
    }
    if (isFeedScopeActive && isOverlayState(pathname)) {
      return false;
    }
    return true;
  }

  // Sidebar scope gate shared by layout classes, rail tagging, and feed scans.
  function isSidebarScopeActive(settings) {
    if (!settings || settings.enabled === false) return false;
    if (settings.sidebarScope === 'global') return true;
    if (typeof window === 'undefined' || !window.location) return true;
    const pathname = window.location.pathname;
    const isFeed = (typeof self !== 'undefined' && self.isFeedPage)
      ? self.isFeedPage(pathname)
      : true;

    if (isFeed) {
      isFeedScopeActive = true;
      rememberHomeFeedRoot();
      return true;
    }

    // The group post URL can commit before the dialog is mounted.
    if (isFeedScopeActive && isGroupPostPath(pathname) && homeFeedRoot?.isConnected) {
      return true;
    }

    // Modal/overlay state: if already in feed scope, keep active while in overlay state
    if (isFeedScopeActive && (isOverlayState(pathname) || hasConnectedHomeFeed())) {
      // Only deactivate if explicitly navigating to a top-level non-feed standalone section
      const norm = (pathname.length > 1 && pathname.endsWith('/')) ? pathname.slice(0, -1) : pathname;
      const nonFeedRoutes = ['/marketplace', '/friends', '/gaming', '/messages', '/events', '/saved', '/memories', '/settings', '/groups'];
      const isExplicitNonFeed = nonFeedRoutes.some(r => norm === r || norm.startsWith(r + '/'));
      if (!isExplicitNonFeed) {
        return true;
      }
    }

    isFeedScopeActive = false;
    homeFeedRoot = null;
    return false;
  }

  // Left sidebar scans only matter when the sidebar master switch is on and the
  // current page is in the configured sidebar scope (mirrors applyUiCleanClasses).
  function isLeftSidebarActive(settings) {
    return isSidebarScopeActive(settings) && settings.trimLeftItems !== false;
  }

  // The left rail class also drives hover-expand, which works independently of
  // the trimLeftItems switch.
  function isLeftRailTaggingNeeded(settings) {
    return isSidebarScopeActive(settings)
      && (settings.trimLeftItems !== false || settings.hoverExpandLeftRail === true || settings.showLeftShortcuts === false);
  }

  // Right-rail tagging is needed for both hidden and hover modes; only visible
  // mode has no right-rail CSS to apply.
  function isRightRailTaggingNeeded(settings) {
    return isSidebarScopeActive(settings)
      && normalizeRightRailMode(settings.trimRightRail, true) !== 'visible';
  }

  const ADS_MANAGER_NODE_CLASS = 'fb-layout-tweaks-hide-left-ads-manager-node';
  const ADS_MANAGER_TEXTS = new Set([
    'ads manager',
    '廣告管理員',
    '廣告分析',
    '廣告中心',
    'ad center',
    'ad insights',
    'meta ads',
    'meta 廣告'
  ]);

  const PRIMARY_BOOKMARKS_SELECTOR = 'ul, a[href*="/friends"], a[href*="/saved"], a[href*="/memories"], a[href*="/feeds"], a[href*="/marketplace"], a[href*="/groups"], a[href*="/events"], a[href="/"]';

  function isPrimaryBookmarksContainer(node) {
    if (!node || typeof node !== 'object') return true;
    if (typeof document !== 'undefined' && (node === document.body || node === document.documentElement)) return true;
    if (node.tagName === 'UL' || node.tagName === 'NAV') return true;
    if (typeof node.matches === 'function' && node.matches('.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"], div[role="navigation"]')) {
      return true;
    }
    if (typeof node.querySelector === 'function' && node.querySelector(PRIMARY_BOOKMARKS_SELECTOR)) {
      return true;
    }
    return false;
  }

  function findLeftBookmarkRow(el, root) {
    if (!el || el === root) return null;
    const row = el.closest ? el.closest('li, [role="listitem"]') : null;
    if (row && row !== root && !isPrimaryBookmarksContainer(row)) {
      return row;
    }
    const link = el.closest ? el.closest('a') : null;
    if (link && !isPrimaryBookmarksContainer(link)) {
      return link;
    }
    return !isPrimaryBookmarksContainer(el) ? el : null;
  }

  function clearAdsManagerTags() {
    adsManagerTaggedEl = null;
    if (typeof document === 'undefined') return;
    const tagged = document.querySelectorAll(`.${ADS_MANAGER_NODE_CLASS}`);
    for (const el of tagged) {
      el.classList.remove(ADS_MANAGER_NODE_CLASS);
    }
  }

  // Crisis Response is rendered as a bookmark without a stable href in some
  // rollouts, so fall back to matching its visible label.
  const CRISIS_RESPONSE_LABELS = new Set(['crisis response', '危機回應', '危機應變', '危机响应']);
  const CRISIS_RESPONSE_NODE_CLASS = 'fb-layout-tweaks-hide-left-crisis-response-node';

  function clearCrisisResponseTags() {
    crisisResponseTaggedEl = null;
    if (typeof document === 'undefined') return;
    const tagged = document.querySelectorAll(`.${CRISIS_RESPONSE_NODE_CLASS}`);
    for (const el of tagged) {
      el.classList.remove(CRISIS_RESPONSE_NODE_CLASS);
    }
  }

  function tagCrisisResponseRows(root) {
    if (typeof document === 'undefined' || !root) return;
    const scope = (root === document.body)
      ? (document.querySelector('.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"], div[role="navigation"]:not(header *):not([role="banner"] *)') || null)
      : root;
    if (!scope) return;

    if (isConnectedEl(crisisResponseTaggedEl) && isDescendantOf(crisisResponseTaggedEl, scope)) return;
    crisisResponseTaggedEl = null;

    const alreadyTagged = scope.querySelector(`.${CRISIS_RESPONSE_NODE_CLASS}`);
    if (alreadyTagged && alreadyTagged.isConnected !== false) {
      crisisResponseTaggedEl = alreadyTagged;
      return;
    }

    // Prefer the bookmark href; it is stable and language-independent.
    const links = scope.querySelectorAll('a[href*="crisisresponse"], a[href*="crisis_response"]');
    for (const link of links) {
      const row = findLeftBookmarkRow(link, scope);
      if (row) {
        row.classList.add(CRISIS_RESPONSE_NODE_CLASS);
        if (!crisisResponseTaggedEl) crisisResponseTaggedEl = row;
      }
    }
    if (links.length > 0) return;

    // Fallback: match the visible label when the row has no anchor. Cache
    // misses so rollouts without the bookmark do not re-walk the rail every scan.
    const now = nowMs();
    if (now < crisisLabelScanAfter) return;

    const spans = scope.querySelectorAll('span');
    let found = false;
    for (const span of spans) {
      if (span.children && span.children.length !== 0) continue;
      const label = (span.textContent || '').trim().replace(/\s+/g, ' ').toLowerCase();
      if (!CRISIS_RESPONSE_LABELS.has(label)) continue;

      const row = findLeftBookmarkRow(span, scope);
      if (!row) continue;

      row.classList.add(CRISIS_RESPONSE_NODE_CLASS);
      crisisResponseTaggedEl = row;
      found = true;
      break;
    }
    if (!found) crisisLabelScanAfter = now + LABEL_SCAN_COOLDOWN_MS;
  }

  const SHORTCUTS_NODE_CLASS = 'fb-layout-tweaks-hide-left-shortcuts-node';
  const SHORTCUTS_HEADING_TEXTS = new Set([
    'your shortcuts',
    '你的捷徑',
    '你的快捷方式',
    'ショートカット',
    'tus accesos directos',
    'seus atalhos',
    'vos raccourcis',
    'deine shortcuts',
    'deine verknüpfungen'
  ]);

  function clearShortcutsTags() {
    shortcutsTaggedEl = null;
    if (typeof document === 'undefined') return;
    const tagged = document.querySelectorAll('.' + SHORTCUTS_NODE_CLASS);
    for (const el of tagged) {
      el.classList.remove(SHORTCUTS_NODE_CLASS);
    }
  }

  function isSafeShortcutsNode(el) {
    return !isPrimaryBookmarksContainer(el);
  }

  function tagShortcutsSection(root) {
    if (!root) return;
    if (isConnectedEl(shortcutsTaggedEl) && isDescendantOf(shortcutsTaggedEl, root)) return;
    shortcutsTaggedEl = null;

    const alreadyTagged = root.querySelector('.' + SHORTCUTS_NODE_CLASS);
    if (alreadyTagged && alreadyTagged.isConnected !== false) {
      shortcutsTaggedEl = alreadyTagged;
      return;
    }

    let targetOrigin = null;

    // 1. Search for heading by text content
    const headings = root.querySelectorAll('[role="heading"], h2, h3, h4, span');
    for (const h of headings) {
      if (h.children.length === 0) {
        const text = h.textContent.trim().toLowerCase();
        if (SHORTCUTS_HEADING_TEXTS.has(text)) {
          targetOrigin = h;
          break;
        }
      }
    }

    // 2. Fallback: Search for "Edit Shortcuts" button
    if (!targetOrigin) {
      const editBtn = root.querySelector(
        'a[href*="edit/shortcuts"], a[href*="shortcuts/edit"], a[href*="bookmarks/edit"], [aria-label*="shortcuts" i], [aria-label*="捷徑"]'
      );
      if (editBtn) targetOrigin = editBtn;
    }

    if (!targetOrigin) return;

    // Climb up to the highest container within the rail that does NOT contain primary bookmarks
    let targetBlock = targetOrigin;
    while (targetBlock.parentElement && targetBlock.parentElement !== root && isSafeShortcutsNode(targetBlock.parentElement)) {
      targetBlock = targetBlock.parentElement;
    }

    if (!isSafeShortcutsNode(targetBlock)) return;

    // A) Tag preceding separator if present
    const prev = targetBlock.previousElementSibling;
    if (prev && isSafeShortcutsNode(prev)) {
      if ((typeof prev.getAttribute === 'function' && prev.getAttribute('role') === 'separator') ||
          (typeof prev.querySelector === 'function' && prev.querySelector('[role="separator"]'))) {
        prev.classList.add(SHORTCUTS_NODE_CLASS);
      }
    }

    // B) Tag the shortcuts header/section block
    targetBlock.classList.add(SHORTCUTS_NODE_CLASS);
    shortcutsTaggedEl = targetBlock;

    // C) Tag following sibling lists/items (e.g., shortcut links ul/div) until footer is reached
    let sibling = targetBlock.nextElementSibling;
    while (sibling && isSafeShortcutsNode(sibling)) {
      if (typeof sibling.querySelector === 'function' &&
          sibling.querySelector('a[href*="privacy"], a[href*="policies"], a[href*="cookies"], a[href*="/terms/"]')) {
        break;
      }
      if (typeof sibling.getAttribute === 'function' && sibling.getAttribute('role') === 'contentinfo') {
        break;
      }
      sibling.classList.add(SHORTCUTS_NODE_CLASS);
      sibling = sibling.nextElementSibling;
    }
  }

  function scanLeftRailDynamicItems(settings = currentSettings) {
    try {
      if (!settings || settings.enabled === false) return;
      if (!isLeftSidebarActive(settings)) return;

      const hideAdsManager = settings.showLeftAdsManager === false;
      const hideCrisisResponse = settings.showLeftCrisisResponse === false;
      const hideShortcuts = settings.showLeftShortcuts === false;
      if (!hideAdsManager && !hideCrisisResponse && !hideShortcuts) return;

      if (!isConnectedEl(leftRailTaggedEl) && nowMs() < leftRailMissAfter) return;
      const leftRail = isConnectedEl(leftRailTaggedEl)
        ? leftRailTaggedEl
        : document.querySelector(
          '.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"], div[role="navigation"]:not(header *):not([role="banner"] *)'
        );
      if (!leftRail) return;
      const root = leftRail;

      let spansCount = 0;
      let candidateCount = 0;

      if (hideAdsManager) {
        // Fast-path: check in-memory reference first, then fallback to DOM class query
        const isTagged = (isConnectedEl(adsManagerTaggedEl) && isDescendantOf(adsManagerTaggedEl, root))
          || Boolean(root.querySelector(`.${ADS_MANAGER_NODE_CLASS}`));
        if (isTagged) {
          if (!adsManagerTaggedEl || !isDescendantOf(adsManagerTaggedEl, root)) {
            adsManagerTaggedEl = root.querySelector(`.${ADS_MANAGER_NODE_CLASS}`);
          }
          if (!hideCrisisResponse && !hideShortcuts) {
            return { spansCount: 0, candidateCount: 0, cached: true };
          }
        } else {
          adsManagerTaggedEl = null;
          const candidates = root.querySelectorAll(
            'a[href*="adsmanager"], a[href*="ads/manager"], a[href*="ads/manage"], a[href*="ad_campaign"], a[href*="bkmk_admgr"], a[href*="ad_center"], a[href*="adcenter"], a[href*="ad_insights"], ' +
            '[aria-label*="廣告管理員"], [aria-label*="廣告分析"], [aria-label*="廣告中心"], [aria-label*="Ads Manager" i], [aria-label*="Ad Center" i]'
          );
          for (const el of candidates) {
            const row = findLeftBookmarkRow(el, root);
            if (row) {
              row.classList.add(ADS_MANAGER_NODE_CLASS);
              if (!adsManagerTaggedEl) adsManagerTaggedEl = row;
            }
          }
          candidateCount += candidates.length;

          // Performance: only fall back to scanning spans if attribute selectors
          // found no candidates, and remember misses so accounts without this
          // bookmark do not re-walk the rail on every scan.
          if (candidates.length === 0) {
            const now = nowMs();
            if (now >= adsLabelScanAfter) {
              const spans = root.querySelectorAll('span');
              spansCount += spans.length;
              let found = false;
              for (const span of spans) {
                if (!span.children || span.children.length <= 1) {
                  const text = (span.textContent || '').trim().toLowerCase();
                  if (text && ADS_MANAGER_TEXTS.has(text)) {
                    const row = findLeftBookmarkRow(span, root);
                    if (row) {
                      row.classList.add(ADS_MANAGER_NODE_CLASS);
                      if (!adsManagerTaggedEl) adsManagerTaggedEl = row;
                      found = true;
                      break;
                    }
                  }
                }
              }
              if (!found) adsLabelScanAfter = now + LABEL_SCAN_COOLDOWN_MS;
            }
          }
        }
      }

      if (hideCrisisResponse && document.documentElement.classList.contains('fb-layout-tweaks-hide-left-crisis-response')) {
        tagCrisisResponseRows(root);
      }

      if (hideShortcuts && document.documentElement.classList.contains('fb-layout-tweaks-hide-left-shortcuts')) {
        tagShortcutsSection(root);
      }

      return { spansCount, candidateCount };
    } catch (e) {
      // Non-fatal
    }
  }

  function normalizeRightRailMode(rawVal, isSidebarActive) {
    if (!isSidebarActive) return 'visible';
    if (rawVal === 'hover' || rawVal === true) return 'hover';
    if (rawVal === 'visible' || rawVal === false) return 'visible';
    return 'hidden';
  }

  function isRightRailActive(settings = currentSettings) {
    if (!settings || settings.enabled === false) return false;
    const mode = settings.trimRightRail;
    return mode === 'hover' || mode === true;
  }

  function scanRightRailDynamicItems(settings = currentSettings) {
    try {
      if (!isRightRailActive(settings)) return;
      if (!settings) return;
      if (!isConnectedEl(rightRailTaggedEl) && nowMs() < rightRailMissAfter) return;
      const rail = isConnectedEl(rightRailTaggedEl)
        ? rightRailTaggedEl
        : (document.getElementById('right_rail_container')
          || document.querySelector('[data-pagelet="RightRail"] div[role="complementary"]')
          || document.querySelector('div[role="complementary"][data-pagelet="RightRail"]')
          || document.querySelector('[data-pagelet="RightRail"]')
          || document.querySelector('div[role="complementary"]:not([role="dialog"] *):not([aria-modal="true"] *):not([role="main"] *):not([data-pagelet*="Photo"] *):not([data-pagelet*="Media"] *)'));
      if (!rail) return;
      if (rail.closest('[role="dialog"], [aria-modal="true"], [role="main"], [data-pagelet*="Photo"], [data-pagelet*="Media"], [data-pagelet*="Tahoe"]')) return;

      const now = nowMs();

      // Sponsored: heading-text anchor only (no stable link). Walk up from the
      // heading while the ancestor holds a single h3; the first multi-h3
      // ancestor is the section boundary, so the last single-h3 node is the
      // Sponsored section root. Aborts at rail/depth cap to avoid over-hiding.
      if (settings.showRightSponsored === false) {
        if (!isConnectedEl(rightSponsoredTaggedEl)) {
          rightSponsoredTaggedEl = null;
          if (now >= rightSponsoredScanAfter) {
            const headings = rail.querySelectorAll('h3');
            let found = false;
            for (const h of headings) {
              if (h.closest('.fb-layout-tweaks-hide-right-sponsored-node')) continue;
              const title = h.textContent.replace(/[\u200b-\u200f\ufeff]/g, '').trim().toLowerCase();
              if (title !== 'sponsored' && !title.startsWith('贊助')) continue;
              let node = h.parentElement;
              let section = null;
              for (let depth = 0; depth < 15 && node && node !== rail; depth++) {
                if (node.querySelectorAll(':scope h3').length > 1) break;
                section = node;
                node = node.parentElement;
              }
              if (section && node && node !== rail) {
                section.classList.add('fb-layout-tweaks-hide-right-sponsored-node');
                rightSponsoredTaggedEl = section;
                found = true;
                break;
              }
            }
            rightSponsoredScanAfter = found ? 0 : now + RIGHT_RAIL_SCAN_COOLDOWN_MS;
          }
        }
      } else {
        rightSponsoredTaggedEl = null;
      }

      // Birthdays: hide the whole section (heading + row). Anchor on the stable
      // /events/birthdays/ link, then walk up to the smallest ancestor holding an h3.
      if (settings.showRightBirthdays === false) {
        if (!isConnectedEl(rightBirthdaysTaggedEl)) {
          rightBirthdaysTaggedEl = null;
          if (now >= rightBirthdaysScanAfter) {
            const links = rail.querySelectorAll('a[href*="/events/birthdays/"]');
            let found = false;
            for (const el of links) {
              if (el.closest('.fb-layout-tweaks-hide-right-birthdays-node')) continue;
              let node = el.parentElement;
              while (node && node !== rail) {
                const heading = node.querySelector(':scope h3');
                if (heading) {
                  const title = heading.textContent.trim().toLowerCase();
                  if (title === 'birthdays' || title === '生日') {
                    node.classList.add('fb-layout-tweaks-hide-right-birthdays-node');
                    rightBirthdaysTaggedEl = node;
                    found = true;
                  }
                  break;
                }
                node = node.parentElement;
              }
              if (found) break;
            }
            rightBirthdaysScanAfter = found ? 0 : now + RIGHT_RAIL_SCAN_COOLDOWN_MS;
          }
        }
      } else {
        rightBirthdaysTaggedEl = null;
      }

      // Meta AI row fallback (primary rule is static CSS on the aria-label icon).
      if (settings.showRightMetaAI === false) {
        if (!isConnectedEl(rightMetaAiTaggedEl)) {
          rightMetaAiTaggedEl = null;
          if (now >= rightMetaAiScanAfter) {
            const spans = rail.querySelectorAll('span');
            let found = false;
            for (const span of spans) {
              if (span.closest('.fb-layout-tweaks-hide-right-metaai-node')) continue;
              const hasName = Array.from(span.childNodes).some(
                n => n.nodeType === Node.TEXT_NODE && n.textContent.trim() === 'Meta AI'
              );
              if (!hasName) continue;
              const row = span.closest('li');
              if (row) {
                row.classList.add('fb-layout-tweaks-hide-right-metaai-node');
                rightMetaAiTaggedEl = row;
                found = true;
                break;
              }
            }
            rightMetaAiScanAfter = found ? 0 : now + RIGHT_RAIL_SCAN_COOLDOWN_MS;
          }
        }
      } else {
        rightMetaAiTaggedEl = null;
      }
    } catch (e) {
      // Non-fatal
    }
  }

  const RIGHT_RAIL_EXCLUDE_ANCESTORS = '[role="dialog"], [aria-modal="true"], [role="main"], [data-pagelet*="Photo"], [data-pagelet*="Media"], [data-pagelet*="Tahoe"]';

  // Share → To a group: Facebook caps the group picker with
  // height: calc(100vh - 500px) (about 3 rows). Tag the panel and its scroll
  // container so content.css can lengthen the visible list.
  const SHARE_GROUP_PANEL_CLASS = 'fb-layout-tweaks-share-group-panel';
  const SHARE_GROUP_SCROLL_CLASS = 'fb-layout-tweaks-share-group-scroll';

  function clearShareGroupPanelTags() {
    if (typeof document === 'undefined') return;
    const tagged = document.querySelectorAll(`.${SHARE_GROUP_PANEL_CLASS}, .${SHARE_GROUP_SCROLL_CLASS}`);
    for (const el of tagged) {
      el.classList.remove(SHARE_GROUP_PANEL_CLASS, SHARE_GROUP_SCROLL_CLASS);
    }
  }

  function tagShareGroupPanel(scope = null) {
    try {
      if (typeof document === 'undefined') return;

      // The group picker only exists inside an open share dialog. Gate on that
      // first so ordinary feed mutations never scan the whole document.
      const dialogs = scope ? [scope] : document.querySelectorAll('[role="dialog"], [aria-modal="true"]');
      if (!dialogs.length) return;

      for (const dialog of dialogs) {
        const searchInputs = dialog.querySelectorAll('input[type="search"]');
        for (const input of searchInputs) {
          // The picker pairs its group list with a search field in the same panel.
          let panel = input.parentElement;
          let matchedPanel = null;
          let groupLink = null;
          for (let depth = 0; depth < 8 && panel && panel !== document.body; depth++) {
            groupLink = panel.querySelector('div[role="list"] a[href*="/groups/"]');
            if (groupLink) {
              matchedPanel = panel;
              break;
            }
            panel = panel.parentElement;
          }
          if (!matchedPanel || !groupLink) continue;

          const list = groupLink.closest('div[role="list"]');
          // Skip navigation rails and other non-picker group lists.
          if (!list || list.closest('[role="navigation"], [role="banner"], [data-pagelet="LeftRail"]')) continue;

          matchedPanel.classList.add(SHARE_GROUP_PANEL_CLASS);

          // The nearest scrollable ancestor holds the fixed height that caps rows.
          let scroller = list.parentElement;
          while (scroller && scroller !== matchedPanel) {
            const overflowY = window.getComputedStyle(scroller).overflowY;
            if (overflowY === 'auto' || overflowY === 'scroll') {
              scroller.classList.add(SHARE_GROUP_SCROLL_CLASS);
              break;
            }
            scroller = scroller.parentElement;
          }
          return;
        }
      }
    } catch (e) {
      // Non-fatal
    }
  }

  // Architectural Layout Guard & Negative Invariant Enforcer
  const CRITICAL_LAYOUT_SELECTORS = [
    '[role="main"]',
    '[data-pagelet="Feed"]',
    'div[role="feed"]',
    'header',
    '[role="banner"]',
    '[role="navigation"]',
    'div[role="navigation"]'
  ];

  /**
   * Evaluates whether a candidate container is safe to tag as an exclusive wrapper for a target element.
   * Enforces:
   * 1. Boundary Guard: Candidate cannot be document.body or document.documentElement.
   * 2. Negative Invariant Guard: Candidate must not enclose any other critical layout sections (e.g. main feed).
   * 3. Exclusivity Guard: Candidate must not contain substantial visible layout siblings.
   *
   * @param {Element|null} candidate
   * @param {Element|null} targetPayload
   * @returns {boolean}
   */
  function isSafeExclusiveContainer(candidate, targetPayload) {
    if (!candidate || !targetPayload) return false;
    if (typeof document !== 'undefined' && (candidate === document.body || candidate === document.documentElement)) {
      return false;
    }

    // Invariant 1: Negative Guard - Candidate must not contain critical layout sections outside target
    for (const selector of CRITICAL_LAYOUT_SELECTORS) {
      try {
        const matches = candidate.querySelectorAll ? candidate.querySelectorAll(selector) : [];
        for (const m of matches) {
          if (m !== targetPayload && !targetPayload.contains(m)) {
            return false;
          }
        }
      } catch (_) {}
    }

    // Invariant 2: Exclusivity Guard - Candidate must not contain substantial sibling content
    if (candidate.children && candidate.children.length > 1) {
      for (const child of candidate.children) {
        if (child === targetPayload || targetPayload.contains(child)) continue;
        const tag = child.tagName ? child.tagName.toUpperCase() : '';
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') continue;
        if (child.getAttribute && (child.getAttribute('role') || child.getAttribute('data-pagelet'))) {
          return false;
        }
        if (typeof child.offsetWidth === 'number' && (child.offsetWidth > 0 || child.offsetHeight > 0)) {
          return false;
        }
      }
    }

    return true;
  }

  function tagRailContainers(force = false) {
    try {
      if (typeof document === 'undefined') return;

      const now = nowMs();
      const leftNeeded = isLeftRailTaggingNeeded(currentSettings);
      const rightNeeded = isRightRailTaggingNeeded(currentSettings);

      if (!force) {
        const leftOk = !leftNeeded || isConnectedEl(leftRailTaggedEl) || now < leftRailMissAfter;
        const rightOk = !rightNeeded || isConnectedEl(rightRailTaggedEl) || now < rightRailMissAfter;
        if (leftOk && rightOk) {
          return {
            leftCount: isConnectedEl(leftRailTaggedEl) ? 1 : 0,
            rightCount: isConnectedEl(rightRailTaggedEl) ? 1 : 0
          };
        }
      }

      let leftCount = 0;
      let rightCount = 0;

      if (force || (leftNeeded && !isConnectedEl(leftRailTaggedEl) && now >= leftRailMissAfter)) {
        const leftCandidates = document.querySelectorAll(
          '[data-pagelet="LeftRail"], div[role="navigation"]:not(header *):not([role="banner"] *):not([data-pagelet="Header"] *)'
        );
        let firstTagged = null;
        for (const el of leftCandidates) {
          if (el.parentElement && el.parentElement.closest('[data-pagelet="LeftRail"], .fb-layout-tweaks-left-rail')) {
            continue;
          }
          leftCount++;
          if (!el.classList.contains('fb-layout-tweaks-left-rail')) {
            el.classList.add('fb-layout-tweaks-left-rail');
          }
          if (!firstTagged) firstTagged = el;
          let parent = el.parentElement;
          if (isSafeExclusiveContainer(parent, el) && !parent.classList.contains('fb-layout-tweaks-left-rail-parent')) {
            parent.classList.add('fb-layout-tweaks-left-rail-parent');
          }
        }
        if (firstTagged) {
          if (leftRailTaggedEl !== firstTagged) resetLeftRailLabelScanCache();
          leftRailTaggedEl = firstTagged;
          leftRailMissAfter = 0;
        } else {
          leftRailTaggedEl = null;
          leftRailMissAfter = now + RAIL_MISS_COOLDOWN_MS;
        }
      }

      // Tag genuine Right Rail containers (strictly excluding photo/dialog overlays and nested descendants)
      if (force || (rightNeeded && !isConnectedEl(rightRailTaggedEl) && now >= rightRailMissAfter)) {
        const rightCandidates = document.querySelectorAll(
          '#right_rail_container, [data-pagelet="RightRail"], div[role="complementary"]'
        );
        let firstTagged = null;
        for (const el of rightCandidates) {
          if (el.closest(RIGHT_RAIL_EXCLUDE_ANCESTORS)) {
            el.classList.remove('fb-layout-tweaks-right-rail');
            continue;
          }
          if (el.parentElement && el.parentElement.closest('#right_rail_container, [data-pagelet="RightRail"], .fb-layout-tweaks-right-rail')) {
            continue;
          }
          rightCount++;
          if (!el.classList.contains('fb-layout-tweaks-right-rail')) {
            el.classList.add('fb-layout-tweaks-right-rail');
          }
          if (!firstTagged) firstTagged = el;
          let parent = el.parentElement;
          if (isSafeExclusiveContainer(parent, el) && !parent.classList.contains('fb-layout-tweaks-right-rail-parent')) {
            parent.classList.add('fb-layout-tweaks-right-rail-parent');
          }
        }
        if (firstTagged) {
          if (rightRailTaggedEl !== firstTagged) resetRightRailScanCache();
          rightRailTaggedEl = firstTagged;
          rightRailMissAfter = 0;
        } else {
          rightRailTaggedEl = null;
          rightRailMissAfter = now + RAIL_MISS_COOLDOWN_MS;
        }
      }

      return { leftCount, rightCount };
    } catch (e) {
      // Non-fatal
    }
  }

  // Layout anchors the extension expects on an applicable Facebook page.
  // Zero matches after page settle suggests a Facebook redesign broke targeting.
  const LAYOUT_ANCHOR_SELECTORS = [
    '[data-pagelet="LeftRail"]',
    '[data-pagelet="RightRail"]',
    '[data-pagelet="Feed"]',
    'div[role="feed"]',
    'div[role="navigation"]',
    'div[role="complementary"]',
    '#right_rail_container'
  ];

  function countLayoutAnchors(root) {
    const scope = root || (typeof document !== 'undefined' ? document : null);
    if (!scope || typeof scope.querySelectorAll !== 'function') return 0;
    let count = 0;
    for (const sel of LAYOUT_ANCHOR_SELECTORS) {
      try {
        count += scope.querySelectorAll(sel).length;
      } catch (_) {
        // Skip invalid selectors in this environment.
      }
    }
    return count;
  }

  // Content health check: reports {ok, ts} under the "health" storage key for
  // the background badge. Only runs where tweaks are expected to be active,
  // only writes on state change, and uses delayed checks so async Facebook
  // rendering is not mistaken for breakage.
  let lastReportedHealthOk = null;
  let healthCheckTimers = [];
  const HEALTH_RECOVERY_COOLDOWN_MS = 2000;
  let lastHealthRecoveryAt = 0;

  function clearHealthCheckTimers() {
    for (const t of healthCheckTimers) {
      try { clearTimeout(t); } catch (_) {}
    }
    healthCheckTimers = [];
  }

  function isHealthCheckApplicable() {
    if (!currentSettings || currentSettings.enabled === false) return false;
    if (currentSettings.sidebarScope === 'global') return true;
    const pathname = (typeof window !== 'undefined' && window.location) ? window.location.pathname : '';
    const isFeed = (typeof self !== 'undefined' && self.isFeedPage) ? self.isFeedPage(pathname) : true;
    return isFeed;
  }

  function reportHealth(ok) {
    if (lastReportedHealthOk === ok) return;
    lastReportedHealthOk = ok;
    try {
      const store = (typeof chrome !== 'undefined' && chrome.storage) ? chrome.storage.local : null;
      if (store) {
        const done = store.set({ health: { ok, ts: Date.now() } });
        if (done && typeof done.catch === 'function') done.catch(() => {});
      }
    } catch (_) {
      // Non-fatal
    }
  }

  /**
   * Layout Circuit Breaker: detects catastrophic false-positive hides (e.g. main feed height 0 or display:none)
   * and automatically rolls back disruptive classes to safe mode.
   */
  function tripLayoutCircuitBreaker(reason) {
    try {
      if (typeof console !== 'undefined' && console.info) {
        console.info('[FB Layout Tweaks] Circuit breaker triggered: ' + reason);
      }
      if (typeof document !== 'undefined') {
        const docEl = document.documentElement;
        if (docEl && docEl.classList) {
          docEl.classList.remove('fb-layout-tweaks-hide-right-rail');
          docEl.classList.remove('fb-layout-tweaks-hover-expand-right-rail');
        }
        const rightRailParents = document.querySelectorAll('.fb-layout-tweaks-right-rail-parent');
        for (const el of rightRailParents) {
          el.classList.remove('fb-layout-tweaks-right-rail-parent');
        }
      }
      reportHealth(false);
    } catch (_) {}
  }

  const RIGHT_RAIL_IMPACT_SELECTOR = '.fb-layout-tweaks-right-rail, .fb-layout-tweaks-right-rail-parent, [data-pagelet="RightRail"], #right_rail_container, div[role="complementary"]';

  function isElementCollapsedOrHidden(el) {
    const s = (typeof window !== 'undefined' && window.getComputedStyle) ? window.getComputedStyle(el) : null;
    if (s) {
      if (s.display === 'none' || s.visibility === 'hidden') return true;
      // display: contents generates no layout box (offsetWidth/Height are always 0) while children render visibly
      if (s.display === 'contents') return false;
    }
    return typeof el.offsetHeight === 'number' && el.offsetHeight === 0 && el.offsetWidth === 0;
  }

  function isAffectedByRightRailRules(el) {
    if (!el || typeof el.closest !== 'function') return false;
    return Boolean(el.closest(RIGHT_RAIL_IMPACT_SELECTOR));
  }

  function hasActiveRightRailRules() {
    if (typeof document === 'undefined') return false;
    const docEl = document.documentElement;
    if (docEl && docEl.classList && (
      docEl.classList.contains('fb-layout-tweaks-hide-right-rail') ||
      docEl.classList.contains('fb-layout-tweaks-hover-expand-right-rail')
    )) {
      return true;
    }
    return Boolean(document.querySelector && document.querySelector('.fb-layout-tweaks-right-rail-parent'));
  }

  function verifyLayoutHealth() {
    if (typeof document === 'undefined') return true;
    if (document.hidden || document.visibilityState === 'hidden') return true;
    if (!isHealthCheckApplicable()) return true;
    if (!hasActiveRightRailRules()) return true;

    const queryAll = typeof document.querySelectorAll === 'function'
      ? document.querySelectorAll.bind(document)
      : null;
    const candidates = queryAll
      ? Array.from(queryAll('[role="main"], [data-pagelet="Feed"], div[role="feed"]'))
      : (document.querySelector ? [document.querySelector('[role="main"], [data-pagelet="Feed"], div[role="feed"]')].filter(Boolean) : []);

    if (candidates.length === 0) return true;

    // Healthy if at least one main/feed landmark is visible (FB SPA often retains hidden cached [role="main"] nodes)
    const hasVisibleMain = candidates.some((el) => !isElementCollapsedOrHidden(el));
    if (!hasVisibleMain && candidates.some(isAffectedByRightRailRules)) {
      tripLayoutCircuitBreaker('Main feed collapsed to zero dimensions or display:none');
      return false;
    }
    return true;
  }

  function evaluateHealth() {
    if (!isHealthCheckApplicable()) return;
    const isHealthy = verifyLayoutHealth();
    if (!isHealthy) return;
    reportHealth(countLayoutAnchors() > 0);
  }

  function scheduleHealthChecks() {
    clearHealthCheckTimers();
    if (!isHealthCheckApplicable()) return;
    // Fast check at 1500ms to immediately trip breaker on catastrophic collision, plus delayed checks
    for (const delayMs of [1500, 4000, 10000]) {
      try {
        healthCheckTimers.push(setTimeout(evaluateHealth, delayMs));
      } catch (_) {}
    }
  }

  function recoverHealthIfFound() {
    if (lastReportedHealthOk !== false) return;
    if (!isHealthCheckApplicable()) return;
    const now = nowMs();
    if (lastHealthRecoveryAt && now - lastHealthRecoveryAt < HEALTH_RECOVERY_COOLDOWN_MS) return;
    lastHealthRecoveryAt = now;
    if (countLayoutAnchors() > 0) reportHealth(true);
  }

  let lastPathname = typeof window !== 'undefined' ? window.location.pathname : '';

  function isHomePostDialogTransition(from, to) {
    if (!from || currentSettings.sidebarScope === 'global' ||
        !isFeedScopeActive || !homeFeedRoot?.isConnected || typeof self === 'undefined') {
      return false;
    }
    const fromHome = self.isFeedPage?.(from);
    const toHome = self.isFeedPage?.(to);
    if (fromHome === toHome) return false;
    const postPath = fromHome ? to : from;
    return isGroupPostPath(postPath) || postPath === '/permalink.php' ||
      /^\/(?:[^/]+\/)?(?:posts|permalink)\/[^/]+(?:\/|$)/i.test(postPath);
  }

  function checkUrlChange() {
    if (typeof window === 'undefined') return;
    const currentPath = window.location.pathname;
    const groupPostLostHomeFeed = isFeedScopeActive && homeFeedRoot?.isConnected === false &&
      isGroupPostPath(currentPath);
    if (currentPath !== lastPathname || groupPostLostHomeFeed) {
      lastPathname = currentPath;
      if (currentSettings) {
        // The lifecycle observer discovers the dialog without refreshing the unchanged homepage.
        if (isHomePostDialogTransition(appliedPathname, currentPath)) {
          appliedPathname = currentPath;
          return;
        }
        applyUiCleanClasses(currentSettings);
        scheduleHealthChecks();
      }
    } else if (!homeFeedRoot?.isConnected && typeof self !== 'undefined' && self.isFeedPage?.(currentPath)) {
      rememberHomeFeedRoot();
    }
  }

  const FEED_MEDIA_SCALE_FACTORS = {
    h75: 0.75,
    h50: 0.5,
    h25: 0.25
  };
  const FEED_MEDIA_PIXEL_LIMITS = {
    px500: 500,
    px400: 400,
    px300: 300,
    px200: 200
  };

  function scanAndScaleFeedMedia(mode, scopes = null) {
    try {
      if (typeof document === 'undefined') return;
      if (!mode || mode === 'default') {
        restoreFeedMedia();
        return;
      }
      const isFactorMode = FEED_MEDIA_SCALE_FACTORS[mode] !== undefined;
      const isPixelMode = FEED_MEDIA_PIXEL_LIMITS[mode] !== undefined;
      if (!isFactorMode && !isPixelMode) {
        restoreFeedMedia();
        return;
      }

      // Query media image elements inside main feed column with incremental mode stamp exclusion
      const feed = scopes || [(typeof document.querySelector === 'function' && document.querySelector('[data-pagelet="Feed"], div[role="feed"], [role="main"]')) || document];
      const mediaElements = new Set();
      for (const scope of feed) {
        if (scope.matches?.('img')) mediaElements.add(scope);
        for (const image of scope.querySelectorAll(`img:not([data-fb-lt-scaled-mode="${mode}"])`)) {
          mediaElements.add(image);
        }
      }

      // Pass 1: Read & Collect phase (zero writes to avoid forced reflows)
      const tasks = [];

      for (const el of mediaElements) {
        // Incremental stamp cache: if already scaled to current mode, skip
        if (el.dataset.fbLtScaledMode === mode) continue;

        // Skip dialogs, overlays, media viewer, banners, and navigations
        if (el.closest && el.closest('[role="dialog"], [aria-modal="true"], [data-pagelet="MediaViewer"], [data-pagelet*="Photo"], [data-pagelet*="Media"], [role="banner"], [role="navigation"]')) continue;

        // Skip small icons, badges, avatars (threshold 140px width or height)
        // Prefer natural metadata first to avoid triggering layout reflow
        const w = el.naturalWidth || parseFloat(el.getAttribute('width')) || el.clientWidth || 0;
        const h = el.naturalHeight || parseFloat(el.getAttribute('height')) || el.clientHeight || 0;
        if (w < 140 && h < 90) continue;

        // Walk up ancestors to find the padding-top aspect wrapper.
        // First check all inline styles up to depth 12 to avoid getComputedStyle calls on intermediate nodes.
        let curr = el.parentElement;
        let wrapper = null;
        const ancestors = [];
        let d = 0;
        while (curr && curr !== document.body && d < 12) {
          ancestors.push(curr);
          const inlineStyle = curr.getAttribute('style') || '';
          if (inlineStyle.includes('padding-top') || inlineStyle.includes('--x-paddingTop')) {
            wrapper = curr;
            break;
          }
          curr = curr.parentElement;
          d++;
        }

        // Fallback: check computed paddingTop if inline style was absent
        if (!wrapper && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
          for (const a of ancestors) {
            const cs = window.getComputedStyle(a);
            if (cs && parseFloat(cs.paddingTop) > 40) {
              wrapper = a;
              break;
            }
          }
        }

        if (wrapper) {
          let origPadding = wrapper.dataset.fbLtOrigPadding ? parseFloat(wrapper.dataset.fbLtOrigPadding) : null;
          let origWidth = wrapper.dataset.fbLtOrigWidth ? parseFloat(wrapper.dataset.fbLtOrigWidth) : null;

          if (origPadding === null || origWidth === null) {
            const wcs = (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function')
              ? window.getComputedStyle(wrapper)
              : null;
            if (origPadding === null) {
              origPadding = parseFloat(wcs && wcs.paddingTop) || 0;
            }
            if (origWidth === null) {
              origWidth = parseFloat(wcs && wcs.width) ||
                wrapper.offsetWidth ||
                wrapper.clientWidth ||
                (typeof wrapper.getBoundingClientRect === 'function' ? wrapper.getBoundingClientRect().width : 0) ||
                0;
            }
          }

          let factor = 1.0;
          if (isFactorMode) {
            factor = FEED_MEDIA_SCALE_FACTORS[mode];
          } else if (isPixelMode && origPadding > 0) {
            const maxPx = FEED_MEDIA_PIXEL_LIMITS[mode];
            factor = origPadding > maxPx ? (maxPx / origPadding) : 1.0;
          }

          if (factor < 1.0 && origPadding > 0) {
            const targetPadding = Math.round(origPadding * factor);
            const targetWidth = origWidth > 0 ? Math.round(origWidth * factor) : 0;

            let parentInfo = null;
            const parent = wrapper.parentElement;
            if (parent && parent !== document.body && (!parent.matches || !parent.matches('[role="article"], [role="main"], [data-pagelet^="FeedUnit"], .post-card'))) {
              const pInline = parent.getAttribute('style') || '';
              let origH = parent.dataset.fbLtOrigHeight ? parseFloat(parent.dataset.fbLtOrigHeight) : 0;
              if (!origH && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
                const pcs = window.getComputedStyle(parent);
                const computedH = pcs ? parseFloat(pcs.height) : 0;
                if (pInline.includes('height:') || computedH > (targetPadding + 40)) {
                  origH = computedH;
                }
              }
              if (origH > 0) {
                parentInfo = { parent, origH, pInline };
              }
            }

            tasks.push({
              el,
              wrapper,
              origPadding,
              origWidth,
              targetPadding,
              targetWidth,
              factor,
              parentInfo
            });
          }
        }
      }

      // Pass 2: Batch DOM write phase
      for (const task of tasks) {
        const { el, wrapper, origPadding, origWidth, targetPadding, targetWidth, factor, parentInfo } = task;

        if (!wrapper.dataset.fbLtOrigPadding) {
          wrapper.dataset.fbLtOrigPadding = String(origPadding);
          wrapper.dataset.fbLtOrigWidth = String(origWidth);
          wrapper.dataset.fbLtOrigStyle = wrapper.getAttribute('style') || '__EMPTY__';
        }
        wrapper.style.setProperty('padding-top', `${targetPadding}px`, 'important');
        if (targetWidth > 0) {
          wrapper.style.setProperty('width', `${targetWidth}px`, 'important');
          wrapper.style.setProperty('max-width', `${targetWidth}px`, 'important');
          wrapper.style.setProperty('margin-inline', 'auto', 'important');
        }
        wrapper.style.setProperty('overflow', 'hidden', 'important');

        if (!el.dataset.fbLtOrigStyle) {
          el.dataset.fbLtOrigStyle = el.getAttribute('style') || '__EMPTY__';
        }
        el.style.setProperty('object-fit', 'contain', 'important');
        el.style.setProperty('object-position', 'center', 'important');
        el.dataset.fbLtScaledMode = mode;

        if (parentInfo) {
          const { parent, origH, pInline } = parentInfo;
          if (!parent.dataset.fbLtOrigStyle) {
            parent.dataset.fbLtOrigStyle = pInline || '__EMPTY__';
            parent.dataset.fbLtOrigHeight = String(origH);
          }
          parent.style.setProperty('max-height', `${Math.round(origH * factor)}px`, 'important');
          parent.style.setProperty('overflow', 'hidden', 'important');
        }
      }
    } catch (_) {
      // Non-fatal
    }
  }

  function restoreFeedMedia() {
    try {
      if (typeof document === 'undefined') return;
      const modified = document.querySelectorAll('[data-fb-lt-orig-style]');
      for (const el of modified) {
        const orig = el.dataset.fbLtOrigStyle;
        if (orig && orig !== '__EMPTY__') {
          el.setAttribute('style', orig);
        } else {
          el.removeAttribute('style');
        }
        delete el.dataset.fbLtOrigStyle;
        delete el.dataset.fbLtOrigPadding;
        delete el.dataset.fbLtOrigWidth;
        delete el.dataset.fbLtOrigHeight;
        delete el.dataset.fbLtScaledMode;
      }
      const scaledImages = document.querySelectorAll('[data-fb-lt-scaled-mode]');
      for (const el of scaledImages) {
        delete el.dataset.fbLtScaledMode;
      }
    } catch (_) {
      // Non-fatal
    }
  }

  const REGION_ANCHORS = '[data-pagelet="LeftRail"], [data-pagelet="RightRail"], #right_rail_container, [data-pagelet="Feed"], [role="navigation"], [role="complementary"], [role="main"], [role="feed"], [role="dialog"], [aria-modal="true"]';
  const RAIL_ICONS = 'svg, img, i, [role="img"]';
  const RAIL_HEADINGS = 'h1, h2, h3, [role="heading"]';
  // Preserve bookmark URL and primary-list guards while classifying changed rail nodes.
  const LEFT_ITEM_RULES = [
    [
      'messenger',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/messages"], a[href*="messenger.com"])'
    ],
    [
      'friends',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/friends"])'
    ],
    [
      'groups',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, div[role="listitem"]):has( ' +
      'a[href$="/groups/"], a[href$="/groups"], a[href*="/groups/?"], a[href*="/groups?"], ' +
      'a[href*="/groups/feed"], a[href*="/groups/#"] )'
    ],
    [
      'marketplace',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/marketplace"])'
    ],
    [
      'reels',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/reel"], a[href*="/watch"], a[href*="/videos"])'
    ],
    [
      'memories',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/memories"], a[href*="/onthisday"])'
    ],
    [
      'saved',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/saved"])'
    ],
    [
      'pages',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, div[role="listitem"]):has( ' +
      'a[href$="/pages/"], a[href$="/pages"], a[href*="/pages/?"], a[href*="/pages?"], a[href*="/pages/#"] ' +
      ')'
    ],
    [
      'events',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(ul:first-of-type, ' +
      '[role="list"]:first-of-type) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/events"]:not([href*="birthday"]))'
    ],
    [
      'birthdays',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="birthday"])'
    ],
    [
      'gaming',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(ul:first-of-type, ' +
      '[role="list"]:first-of-type) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/gaming"]:not([href*="games_video_bookmark"]):not([href*="video"]' +
      '), a[href*="/games"]:not([href*="games_video_bookmark"]):not([href*="video"]), ' +
      'a[href*="games_bookmark"]:not([href*="games_video_bookmark"]))'
    ],
    [
      'gaming-video',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="games_video_bookmark"], a[href*="gaming/video"], ' +
      'a[href*="gaming_video"])'
    ],
    [
      'metaai',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/meta_ai"], a[href*="/metaai"], a[href*="meta.ai"], ' +
      'a[aria-label*="Meta AI" i])'
    ],
    [
      'ads-manager',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"], div[role="navigation"]:not(header ' +
      '*):not([role="banner"] *)) :is(li, div[role="listitem"]):has( a[href*="adsmanager"], ' +
      'a[href*="ads/manager"], a[href*="ads/manage"], a[href*="ad_campaign"], a[href*="bkmk_admgr"], ' +
      'a[href*="ad_center"], a[href*="adcenter"], a[href*="ad_insights"], a[aria-label*="廣告管理員"], ' +
      'a[aria-label*="廣告分析"], a[aria-label*="廣告中心"], a[aria-label*="Ads Manager" i], a[aria-label*="Ad ' +
      'Center" i] )'
    ],
    [
      'recent-ad-activity',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, div[role="listitem"], ' +
      'div[role="button"]):has(a[href*="ads/activity"], a[aria-label*="廣告動態"], a[aria-label*="Ad Activity" ' +
      'i])'
    ],
    [
      'professional-dashboard',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="professional_dashboard"])'
    ],
    [
      'messenger-kids',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="messenger_kids"], a[href*="/kids"])'
    ],
    [
      'meta-quest',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="quest"])'
    ],
    [
      'fundraisers',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/fundraisers"])'
    ],
    [
      'crisis-response',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"], div[role="navigation"]:not(header ' +
      '*):not([role="banner"] *)) :is(li, div[role="listitem"], ' +
      'div[role="button"]):has(a[href*="crisisresponse"], a[href*="crisis_response"]), ' +
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"], div[role="navigation"]:not(header ' +
      '*):not([role="banner"] *)) a[href*="crisisresponse"], :is(.fb-layout-tweaks-left-rail, ' +
      '[data-pagelet="LeftRail"], div[role="navigation"]:not(header *):not([role="banner"] *)) ' +
      'a[href*="crisis_response"]'
    ],
    [
      'orders-payments',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(li, ' +
      'div[role="listitem"]):has(a[href*="/facebook_pay"], a[href*="/orders"])'
    ],
    [
      'feeds',
      ':is(.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"]) :is(ul:first-of-type, ' +
      '[role="list"]:first-of-type) :is(li, div[role="listitem"]):has(a[href*="sk=h_chr"])'
    ]
  ];
  const RAIL_MARKERS = {
    label: 'fb-layout-tweaks-rail-label',
    block: 'fb-layout-tweaks-rail-label-block',
    heading: 'fb-layout-tweaks-rail-heading',
    headingText: 'fb-layout-tweaks-rail-heading-text',
    footer: 'fb-layout-tweaks-rail-footer',
    item: 'fb-layout-tweaks-rail-item',
    interactive: 'fb-layout-tweaks-rail-interactive'
  };
  const regionBindings = new Map();
  const pendingRegions = new Map();
  const refreshRegions = new Set();
  let discoveryPending = false;
  let scanTimer = null;
  let scanFrame = null;

  function addScanScope(scopes, node) {
    if (!node || node.isConnected === false) return;
    for (const existing of scopes) {
      if (isDescendantOf(node, existing)) return;
      if (isDescendantOf(existing, node)) scopes.delete(existing);
    }
    scopes.add(node);
  }

  function queueRegion(name, root, node = root, deep = true) {
    let work = pendingRegions.get(root);
    if (!work) {
      work = { name, scopes: new Set(), ancestors: new Set() };
      pendingRegions.set(root, work);
    }
    if (deep) addScanScope(work.scopes, node);
    else if (node?.isConnected !== false) work.ancestors.add(node);
  }

  function isPlainRailHeading(node) {
    if (!node?.matches) return false;
    const heading = node.matches(RAIL_HEADINGS) ||
      (node.matches('div, span') && Array.from(node.children).some(child => child.matches(RAIL_HEADINGS)));
    return heading && !node.querySelector(RAIL_ICONS);
  }

  function tagRailElements(root, scopes, changedAncestors = []) {
    const candidates = new Set();
    for (const scope of scopes) {
      if (!isDescendantOf(scope, root)) continue;
      candidates.add(scope);
      for (const node of scope.querySelectorAll('div, span, h1, h2, h3, a, ul, ol, li, [role="button"], [role="heading"], footer, [role="contentinfo"]')) {
        candidates.add(node);
      }
      for (let node = scope.parentElement; node && node !== root; node = node.parentElement) {
        candidates.add(node);
      }
    }
    for (const target of changedAncestors) {
      for (let node = target; node && node !== root; node = node.parentElement) {
        if (isDescendantOf(node, root)) candidates.add(node);
      }
    }
    for (const node of candidates) {
      if (!node.matches) continue;
      if (node.classList?.contains(RAIL_MARKERS.heading) !== isPlainRailHeading(node)) {
        for (const child of node.querySelectorAll('span, a, [role="button"]')) candidates.add(child);
      }
    }

    // Collect classification before changing classes; no geometry reads are needed.
    const updates = [];
    for (const node of candidates) {
      if (node === root || !node.matches) continue;
      const noIcons = !node.querySelector(RAIL_ICONS);
      const interactive = node.closest('a, [role="button"]');
      const inItem = interactive && isDescendantOf(interactive, root);
      const heading = isPlainRailHeading(node);
      let headingText = heading && node.matches(RAIL_HEADINGS);
      if (!headingText && node.matches('span, a, [role="button"]')) {
        for (let parent = node.parentElement; parent && parent !== root; parent = parent.parentElement) {
          if (isPlainRailHeading(parent)) {
            headingText = true;
            break;
          }
        }
      }
      const footer = node.matches('footer, [role="contentinfo"]') ||
        (node.matches('div') && !node.querySelector('ul, [role="list"], [role="listitem"]') &&
          Boolean(node.querySelector('a[href*="privacy"], a[href*="policies"], a[href*="cookies"], a[href*="/terms/"]')));
      const markers = {
        label: Boolean(inItem && node.matches('span') && noIcons),
        block: Boolean(inItem && node.matches('div') && noIcons && node.querySelector('span')),
        heading,
        headingText,
        footer: Boolean(footer),
        item: node.matches('ul, ol, li, div[role="listitem"], a, [role="button"]'),
        interactive: node.matches('a, [role="button"]')
      };
      if (root.classList.contains('fb-layout-tweaks-left-rail')) {
        const eligible = node.matches('li, div[role="listitem"], div[role="button"], a');
        for (const [name, selector] of LEFT_ITEM_RULES) {
          markers['fb-layout-tweaks-left-item-' + name] = eligible && node.matches(selector);
        }
      }
      updates.push([node, markers]);
    }
    for (const [node, markers] of updates) {
      for (const [key, enabled] of Object.entries(markers)) {
        const cls = RAIL_MARKERS[key] || key;
        if (node.classList.contains(cls) !== enabled) node.classList.toggle(cls, enabled);
      }
    }
  }

  const FEED_TRAY_ANCHORS = '[data-type="hscroll-child"], [data-focus-target*="tray"]';
  const FEED_OVERLAYS = '[role="dialog"], [aria-modal="true"], [data-pagelet*="Media"], [data-pagelet*="Photo"], [data-pagelet*="Tahoe"]';
  const FEED_SHELL_CLASS = 'fb-layout-tweaks-feed-shell';
  const FEED_CAROUSEL_CLASS = 'fb-layout-tweaks-feed-carousel';

  function tagFeedShell(parent) {
    if (!parent?.matches('div')) return;
    const enabled = !parent.closest(FEED_OVERLAYS) &&
      Array.from(parent.children).some(child => child.matches('[role="main"], [data-pagelet="Feed"]'));
    if (parent.classList.contains(FEED_SHELL_CLASS) !== enabled) parent.classList.toggle(FEED_SHELL_CLASS, enabled);
  }

  function tagFeedStructure(root, scopes, changedAncestors = []) {
    tagFeedShell(root.parentElement);
    const candidates = new Set();
    for (const scope of scopes) {
      if (!isDescendantOf(scope, root) || scope.matches('img')) continue;
      const anchors = Array.from(scope.querySelectorAll(FEED_TRAY_ANCHORS));
      if (scope.matches(FEED_TRAY_ANCHORS)) anchors.push(scope);
      for (const anchor of anchors) {
        for (let parent = anchor.parentElement; parent && parent !== root; parent = parent.parentElement) {
          if (parent.matches('div')) candidates.add(parent);
        }
      }
      for (const node of scope.querySelectorAll('.' + FEED_CAROUSEL_CLASS)) candidates.add(node);
      if (scope.classList.contains(FEED_CAROUSEL_CLASS)) candidates.add(scope);
      for (let node = scope; node && node !== root; node = node.parentElement) {
        if (node.classList.contains(FEED_CAROUSEL_CLASS)) candidates.add(node);
      }
    }
    for (const target of changedAncestors) {
      for (let node = target; node && node !== root; node = node.parentElement) {
        if (node.classList.contains(FEED_CAROUSEL_CLASS)) candidates.add(node);
      }
    }
    for (const node of candidates) {
      if (!isDescendantOf(node, root)) continue;
      const feed = node.parentElement?.closest('[role="feed"], [data-pagelet="Feed"]');
      const inFeed = feed && isDescendantOf(feed, root);
      const inMain = root.matches('[role="main"]') && node.parentElement !== root;
      const enabled = Boolean((inFeed || inMain) && !node.closest(FEED_OVERLAYS) && node.querySelector(FEED_TRAY_ANCHORS));
      if (node.classList.contains(FEED_CAROUSEL_CLASS) !== enabled) node.classList.toggle(FEED_CAROUSEL_CLASS, enabled);
    }
  }

  function queueRegionMutations(name, root, mutations) {
    if (currentSettings?.enabled === false) return;
    for (const mutation of mutations) {
      const target = mutation.target?.nodeType === 1 ? mutation.target : mutation.target?.parentElement;
      if (!target || target.isConnected === false) continue;
      if (name === 'feed') {
        if (mutation.type === 'attributes') {
          if (target.matches('img') && (mutation.attributeName === 'src' || mutation.attributeName === 'srcset')) {
            delete target.dataset.fbLtScaledMode;
          }
          queueRegion(name, root, target);
        }
        if (mutation.type === 'childList') queueRegion(name, root, target, false);
        for (const node of mutation.addedNodes || []) {
          if (node.nodeType === 1) queueRegion(name, root, node);
        }
      } else if (mutation.type === 'childList') {
        queueRegion(name, root, target, false);
        for (const node of mutation.addedNodes || []) {
          if (node.nodeType === 1) queueRegion(name, root, node);
        }
      } else if (mutation.type === 'characterData') {
        queueRegion(name, root, target, false);
      } else {
        queueRegion(name, root, target);
      }
    }
    if (pendingRegions.size) triggerThrottledScan(false);
  }

  function disconnectRegions() {
    for (const [root, binding] of regionBindings) {
      binding.observer.disconnect();
      if (binding.onLoad) root.removeEventListener('load', binding.onLoad, true);
      if (binding.name === 'feed') tagFeedShell(binding.parent);
    }
    regionBindings.clear();
    pendingRegions.clear();
    refreshRegions.clear();
    discoveryPending = false;
    if (scanTimer !== null) clearTimeout(scanTimer);
    if (scanFrame !== null) cancelAnimationFrame(scanFrame);
    scanTimer = null;
    scanFrame = null;
    scanScheduled = false;
  }

  function refreshRegionBindings() {
    const active = new Map();
    const addRoots = (name, selector) => {
      for (const root of document.querySelectorAll(selector)) {
        if (name === 'right' && root.closest(RIGHT_RAIL_EXCLUDE_ANCESTORS)) continue;
        // Observe the outer container once, including when Facebook nests feed landmarks.
        if (Array.from(active).some(([parent, region]) => region === name && isDescendantOf(root, parent))) continue;
        active.set(root, name);
      }
    };
    if (isLeftRailTaggingNeeded(currentSettings)) addRoots('left', '.fb-layout-tweaks-left-rail');
    if (isRightRailTaggingNeeded(currentSettings)) addRoots('right', '.fb-layout-tweaks-right-rail');
    if (isSidebarScopeActive(currentSettings) && currentSettings.trimMainFeed !== false) {
      addRoots('feed', '[role="main"], [data-pagelet="Feed"], [role="feed"]');
    }
    if (currentSettings.extendShareToGroupList) addRoots('dialog', '[role="dialog"], [aria-modal="true"]');

    for (const [root, binding] of regionBindings) {
      if (active.get(root) === binding.name) continue;
      binding.observer.disconnect();
      if (binding.onLoad) root.removeEventListener('load', binding.onLoad, true);
      if (binding.name === 'feed') tagFeedShell(binding.parent);
      regionBindings.delete(root);
      pendingRegions.delete(root);
    }
    for (const [root, name] of active) {
      const isNew = !regionBindings.has(root);
      const binding = regionBindings.get(root);
      const moved = binding && binding.parent !== root.parentElement;
      if (moved) {
        if (name === 'feed') tagFeedShell(binding.parent);
        binding.parent = root.parentElement;
      }
      if (isNew) {
        const observer = new MutationObserver(records => queueRegionMutations(name, root, records));
        const attributes = name === 'feed'
          ? ['src', 'srcset', 'data-type', 'data-focus-target', 'role', 'data-pagelet']
          : ['href', 'aria-label', 'role'];
        observer.observe(root, { childList: true, subtree: true, characterData: name !== 'feed', attributes: true, attributeFilter: attributes });
        const onLoad = name === 'feed' ? event => {
          if (event.target.matches?.('img')) {
            queueRegion(name, root, event.target);
            triggerThrottledScan(false);
          }
        } : null;
        if (onLoad) root.addEventListener('load', onLoad, true);
        regionBindings.set(root, { name, observer, onLoad, parent: root.parentElement });
      }
      if (isNew || moved || refreshRegions.has(name)) queueRegion(name, root);
    }
    refreshRegions.clear();
  }

  function handleLifecycleMutations(mutations) {
    if (!currentSettings || currentSettings.enabled === false) return;
    checkUrlChange();
    let discover = Array.from(regionBindings.keys()).some(root => root.isConnected === false);
    for (const mutation of mutations) {
      // Regional observers handle changes inside an existing container.
      const binding = Array.from(regionBindings).find(([root]) => isDescendantOf(mutation.target, root));
      if (binding) {
        if (mutation.type === 'attributes' && mutation.target.matches?.('[role="dialog"], [aria-modal="true"]')) discover = true;
        for (const node of mutation.addedNodes || []) {
          if (node.nodeType === 1 && (node.matches('[role="dialog"], [aria-modal="true"]') ||
              node.querySelector('[role="dialog"], [aria-modal="true"]'))) discover = true;
        }
        continue;
      }
      if (mutation.type === 'attributes') {
        if (mutation.target.matches?.(REGION_ANCHORS)) discover = true;
        continue;
      }
      for (const node of mutation.addedNodes || []) {
        if (node.nodeType !== 1 || IRRELEVANT_TAG_NAMES.has(node.tagName)) continue;
        if (node.matches(REGION_ANCHORS) || node.querySelector(REGION_ANCHORS)) discover = true;
      }
    }
    if (discover) triggerThrottledScan();
  }

  const SCAN_MIN_INTERVAL_MS = 150;
  let scanScheduled = false;
  let lastScanAt = 0;

  function runThrottledScan() {
    if (scanTimer !== null) clearTimeout(scanTimer);
    scanScheduled = false;
    scanTimer = null;
    scanFrame = null;
    if (!currentSettings || currentSettings.enabled === false) return;
    lastScanAt = nowMs();
    const isDebug = Boolean(document.documentElement?.dataset?.fbLtDebug);
    const started = isDebug ? nowMs() : 0;
    const timing = isDebug ? {
      urlCheckMs: 0, tagRailMs: 0, leftRailMs: 0, rightRailMs: 0,
      leftRailSpans: 0, leftRailCandidates: 0, feedMediaMs: 0, dialogMs: 0
    } : null;
    let tagStats;
    if (discoveryPending) {
      discoveryPending = false;
      resetRailTaggingMissCache();
      tagStats = tagRailContainers();
      refreshRegionBindings();
      recoverHealthIfFound();
    }
    if (isDebug) timing.tagRailMs = nowMs() - started;
    const work = Array.from(pendingRegions);
    pendingRegions.clear();
    const feedScopes = new Set();
    const counts = { left: 0, right: 0, feed: 0, dialog: 0 };
    for (const [root, { name, scopes, ancestors }] of work) {
      if (!isConnectedEl(root)) continue;
      counts[name]++;
      const regionStart = isDebug ? nowMs() : 0;
      if (name === 'left' || name === 'right') {
        tagRailElements(root, scopes, ancestors);
        if (name === 'left') {
          adsLabelScanAfter = 0;
          crisisLabelScanAfter = 0;
          const stats = scanLeftRailDynamicItems();
          if (isDebug) {
            timing.leftRailSpans += stats?.spansCount || 0;
            timing.leftRailCandidates += stats?.candidateCount || 0;
          }
        } else {
          rightSponsoredScanAfter = 0;
          rightBirthdaysScanAfter = 0;
          rightMetaAiScanAfter = 0;
          scanRightRailDynamicItems();
        }
      } else if (name === 'feed') {
        if (currentSettings.feedWidth && currentSettings.feedWidth !== 'default') {
          tagFeedStructure(root, scopes, ancestors);
        }
        for (const scope of scopes) addScanScope(feedScopes, scope);
      } else if (currentSettings.extendShareToGroupList) {
        tagShareGroupPanel(root);
      }
      if (isDebug && name !== 'feed') {
        const key = name === 'dialog' ? 'dialogMs' : name + 'RailMs';
        timing[key] += nowMs() - regionStart;
      }
    }
    const mediaStart = isDebug ? nowMs() : 0;
    if (feedScopes.size && currentSettings.feedMediaHeight && currentSettings.feedMediaHeight !== 'default') {
      scanAndScaleFeedMedia(currentSettings.feedMediaHeight, Array.from(feedScopes));
    }
    if (isDebug) {
      timing.feedMediaMs = nowMs() - mediaStart;
      document.dispatchEvent(new CustomEvent('__fb_lt_perf__', { detail: {
        type: 'scan', totalMs: nowMs() - started, regions: counts, ...timing,
        tagLeftCount: tagStats?.leftCount || 0, tagRightCount: tagStats?.rightCount || 0,
        timestamp: Date.now()
      } }));
    }
  }

  function triggerThrottledScan(discover = true, refresh = []) {
    discoveryPending = discoveryPending || discover;
    for (const name of refresh) refreshRegions.add(name);
    if (scanScheduled) return;
    scanScheduled = true;
    const wait = Math.max(0, SCAN_MIN_INTERVAL_MS - (nowMs() - lastScanAt));
    const scheduleFrame = () => { scanFrame = requestAnimationFrame(runThrottledScan); };
    if (wait === 0) scheduleFrame();
    else scanTimer = setTimeout(scheduleFrame, wait);
  }



  const IRRELEVANT_TAG_NAMES = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT']);

  function hasRelevantMutations(mutations) {
    if (!mutations || !mutations.length) return false;
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      const added = m?.addedNodes;
      if (!added || added.length === 0) continue;
      for (let j = 0; j < added.length; j++) {
        const node = added[j];
        if (!node) continue;
        const isElement = node.nodeType ? node.nodeType === 1 : Boolean(node.tagName);
        if (!isElement) continue;
        const tag = (node.tagName || node.nodeName || '').toUpperCase();
        if (tag && IRRELEVANT_TAG_NAMES.has(tag)) continue;
        return true;
      }
    }
    return false;
  }

  function hasOpenDialog() {
    return typeof document !== 'undefined' && Boolean(
      document.querySelector('[role="dialog"], [aria-modal="true"], [data-pagelet="MediaViewer"]')
    );
  }

  // Check if current settings require dynamic DOM subtree scanning
  function needsDynamicScan(settings) {
    if (!settings || settings.enabled === false) return false;
    const isLeftActive = isLeftSidebarActive(settings);
    const isAdsManagerActive = isLeftActive && settings.showLeftAdsManager === false && !isConnectedEl(adsManagerTaggedEl);
    const isCrisisResponseActive = isLeftActive && settings.showLeftCrisisResponse === false && !isConnectedEl(crisisResponseTaggedEl);
    const isShortcutsActive = isLeftActive && settings.showLeftShortcuts === false && !isConnectedEl(shortcutsTaggedEl);
    const isFeedMediaActive = isSidebarScopeActive(settings) &&
      settings.trimMainFeed !== false &&
      Boolean(settings.feedMediaHeight) && settings.feedMediaHeight !== 'default';
    const isRightRailDynamicActive = (settings.trimRightRail === 'hover' || settings.trimRightRail === true) && (
      (settings.showRightSponsored === false && !isConnectedEl(rightSponsoredTaggedEl)) ||
      (settings.showRightBirthdays === false && !isConnectedEl(rightBirthdaysTaggedEl)) ||
      (settings.showRightMetaAI === false && !isConnectedEl(rightMetaAiTaggedEl))
    );
    const isShareGroupActive = settings.extendShareToGroupList === true && hasOpenDialog();
    const leftRailNeeded = isLeftRailTaggingNeeded(settings);
    const rightRailNeeded = isRightRailTaggingNeeded(settings);
    const now = nowMs();
    const railsNeedTagging = typeof document !== 'undefined' && (
      (leftRailNeeded && !isConnectedEl(leftRailTaggedEl) && now >= leftRailMissAfter) ||
      (rightRailNeeded && !isConnectedEl(rightRailTaggedEl) && now >= rightRailMissAfter)
    );
    return isAdsManagerActive || isCrisisResponseActive || isShortcutsActive || isFeedMediaActive || isRightRailDynamicActive || isShareGroupActive || railsNeedTagging;
  }

  // Load initial settings and set up observers when running in extension environment
  if (typeof chrome !== 'undefined' && chrome.storage && typeof document !== 'undefined') {
    if (typeof window !== 'undefined') {
      window.addEventListener('popstate', checkUrlChange);
      if (window.navigation && window.navigation.addEventListener) {
        window.navigation.addEventListener('navigate', () => {
          setTimeout(checkUrlChange, 0);
        });
      }
    }

    chrome.storage.local.get('settings', (data) => {
      const baseDefaults = (typeof DEFAULT_SETTINGS !== 'undefined' ? DEFAULT_SETTINGS : {});
      currentSettings = { ...baseDefaults, ...(data?.settings || {}) };
      applyUiCleanClasses(currentSettings);
      scheduleHealthChecks();
    });

    // Observe for dynamic content loads (e.g. "See More" bookmark expansion)
    try {
      const observer = new MutationObserver(handleLifecycleMutations);
      observer.observe(document.documentElement, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ['role', 'data-pagelet', 'aria-modal']
      });
    } catch (e) {
      // Non-fatal
    }

    // Listen for realtime settings changes from Options page
    if (chrome.storage.onChanged && chrome.storage.onChanged.addListener) {
      chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.settings) {
        const baseDefaults = (typeof DEFAULT_SETTINGS !== 'undefined' ? DEFAULT_SETTINGS : {});
        currentSettings = { ...baseDefaults, ...(changes.settings.newValue || {}) };
        applyUiCleanClasses(currentSettings);
        if (currentSettings.enabled !== false) {
          scheduleHealthChecks();
        } else {
          clearHealthCheckTimers();
        }
        if (!currentSettings.hoverExpandLeftRail) {
          setRailExpanded(false);
        }
        if (!isRightRailActive()) {
          setRightRailExpanded(false);
        }
      }
    });
  }
}

  // Button-Targeted Hover Expand Manager (Zero-Pixel Guessing, Clean Flyout)

  const LEFT_RAIL_EXCLUDE_ANCESTORS = 'header, [role="banner"], [data-pagelet="Header"]';

  function getLeftRailContainer(node) {
    if (!node || !node.closest) return null;
    const rail = node.closest('.fb-layout-tweaks-left-rail, [data-pagelet="LeftRail"], div[role="navigation"]');
    if (!rail) return null;
    if (rail.closest && rail.closest(LEFT_RAIL_EXCLUDE_ANCESTORS)) return null;
    return rail;
  }

  function handleButtonHover(e) {
    const isDebug = typeof document !== 'undefined' && Boolean(document.documentElement?.dataset?.fbLtDebug);
    const t0 = isDebug ? performance.now() : 0;
    if (!currentSettings || currentSettings.enabled === false || !currentSettings.hoverExpandLeftRail) {
      if (isRailExpanded) setRailExpanded(false);
      return;
    }

    // Boundary fast-exit: when rail is collapsed and mouse is in feed (clientX > 72px)
    if (!isRailExpanded && typeof e.clientX === 'number' && e.clientX > 72) {
      if (expandTimer) {
        clearTimeout(expandTimer);
        expandTimer = null;
      }
      return;
    }

    const target = e.target;
    if (!target) return;

    // Check DOM hierarchy (excluding top header/banner landmarks)
    const railContainer = getLeftRailContainer(target);

    // Zero-reflow boundary check:
    // The left expanded drawer occupies [0, 340px] (320px expanded width + 20px grace buffer)
    // below the top navigation bar (56px). Pure numeric comparison avoids forced synchronous layout.
    let isInsideDrawerBounds = false;
    if (isRailExpanded && !railContainer) {
      if (typeof e.clientX === 'number' && typeof e.clientY === 'number') {
        if (e.clientX >= 0 && e.clientX <= 340 && e.clientY >= 50) {
          isInsideDrawerBounds = true;
        }
      }
    }

    const isHoverActive = Boolean(railContainer || isInsideDrawerBounds);

    if (isHoverActive) {
      if (collapseTimer) {
        clearTimeout(collapseTimer);
        collapseTimer = null;
      }
      if (!isRailExpanded && !expandTimer) {
        // Instant microtask response on direct item hover for zero perceived latency
        expandTimer = setTimeout(() => {
          setRailExpanded(true);
          expandTimer = null;
        }, 0);
      }
    } else {
      if (expandTimer) {
        clearTimeout(expandTimer);
        expandTimer = null;
      }
      if (isRailExpanded && !collapseTimer) {
        // Safe 280ms grace period so moving outside physical bounds won't flicker
        collapseTimer = setTimeout(() => {
          setRailExpanded(false);
          collapseTimer = null;
        }, 280);
      }
    }

    if (isDebug) {
      const dur = performance.now() - t0;
      if (dur >= 0) {
        try {
          document.dispatchEvent(new CustomEvent('__fb_lt_perf__', {
            detail: {
              type: 'hover',
              target: 'left',
              durationMs: dur,
              isHoverActive,
              isRailExpanded,
              isInsideDrawerBounds,
              timestamp: Date.now()
            }
          }));
        } catch (_) {}
      }
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('mouseover', handleButtonHover, { passive: true });
    document.addEventListener('mousemove', (e) => {
      // High-performance: only check on mousemove when rail is currently expanded or hovering near left edge
      if (isRailExpanded || (e.clientX <= 72 && currentSettings?.hoverExpandLeftRail)) {
        handleButtonHover(e);
      }
      if (isRightRailExpanded || (typeof window !== 'undefined' && e.clientX >= (window.innerWidth - 72) && isRightRailActive())) {
        handleRightRailHover(e);
      }
    }, { passive: true });
  }

  // Right Rail Hover Expand Manager (mirrors left rail, anchored on complementary rail)

  function getRightRailContainer(node) {
    if (!node || !node.closest) return null;
    const rail = node.closest('.fb-layout-tweaks-right-rail, #right_rail_container, [data-pagelet="RightRail"], div[role="complementary"]');
    if (!rail) return null;
    if (rail.closest(RIGHT_RAIL_EXCLUDE_ANCESTORS)) return null;
    return rail;
  }

  function handleRightRailHover(e) {
    const isDebug = typeof document !== 'undefined' && Boolean(document.documentElement?.dataset?.fbLtDebug);
    const t0 = isDebug ? performance.now() : 0;
    if (!isRightRailActive()) {
      if (isRightRailExpanded) setRightRailExpanded(false);
      return;
    }

    // Boundary fast-exit: when right rail is collapsed and mouse is well outside right edge
    const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 0;
    if (!isRightRailExpanded && typeof e.clientX === 'number' && screenWidth > 0 && e.clientX < (screenWidth - 72)) {
      if (rightExpandTimer) {
        clearTimeout(rightExpandTimer);
        rightExpandTimer = null;
      }
      return;
    }

    const target = e.target;
    if (!target || !target.closest) return;

    const rail = getRightRailContainer(target);
    if (!rail) {
      if (rightExpandTimer) {
        clearTimeout(rightExpandTimer);
        rightExpandTimer = null;
      }
      if (isRightRailExpanded && !rightCollapseTimer) {
        rightCollapseTimer = setTimeout(() => {
          setRightRailExpanded(false);
          rightCollapseTimer = null;
        }, 280);
      }
      return;
    }

    // Mouse is over the right rail container (guaranteed truthy after early return above)
    if (rightCollapseTimer) {
      clearTimeout(rightCollapseTimer);
      rightCollapseTimer = null;
    }
    if (!isRightRailExpanded && !rightExpandTimer) {
      // Instant microtask response on direct hover for zero perceived latency
      rightExpandTimer = setTimeout(() => {
        setRightRailExpanded(true);
        rightExpandTimer = null;
      }, 0);
    }

    if (isDebug) {
      const dur = performance.now() - t0;
      if (dur >= 0) {
        try {
          document.dispatchEvent(new CustomEvent('__fb_lt_perf__', {
            detail: {
              type: 'hover',
              target: 'right',
              durationMs: dur,
              isOverRail: true,
              isRightRailExpanded,
              timestamp: Date.now()
            }
          }));
        } catch (_) {}
      }
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('mouseover', handleRightRailHover, { passive: true });
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      getUiCleanClassName,
      normalizeRightRailMode,
      deriveLayoutClasses,
      isAdsManagerHidden,
      isSidebarScopeActive,
      isWideLayoutPage,
      isLeftSidebarActive,
      isLeftRailTaggingNeeded,
      isRightRailTaggingNeeded,
      scanLeftRailDynamicItems,
      scanRightRailDynamicItems,
      tagShareGroupPanel,
      resetLeftRailLabelScanCache,
      resetRightRailScanCache,
      SCAN_MIN_INTERVAL_MS,
      LABEL_SCAN_COOLDOWN_MS,
      RAIL_MISS_COOLDOWN_MS,
      RIGHT_RAIL_SCAN_COOLDOWN_MS,
      HEALTH_RECOVERY_COOLDOWN_MS,
      isRightRailActive,
      isFeedPage: (typeof self !== 'undefined' && self.isFeedPage) || null,
      scanAndScaleFeedMedia,
      restoreFeedMedia,
      FEED_MEDIA_SCALE_FACTORS,
      FEED_MEDIA_PIXEL_LIMITS,
      LAYOUT_ANCHOR_SELECTORS,
      countLayoutAnchors,
      LEFT_ITEM_RULES,
      tagFeedStructure,
      addScanScope,
      tagRailElements,
      queueRegionMutations,
      handleLifecycleMutations,
      refreshRegionBindings,
      runThrottledScan,
      disconnectRegions,
      hasRelevantMutations,
      hasOpenDialog,
      needsDynamicScan,
      hasConnectedHomeFeed,
      isOverlayState,
      setIsFeedScopeActive: (val) => { isFeedScopeActive = Boolean(val); },
      setCurrentSettings: (val) => { currentSettings = val; },
      isSafeExclusiveContainer,
      verifyLayoutHealth,
      tripLayoutCircuitBreaker,
      CRITICAL_LAYOUT_SELECTORS
    };
  }
})();

