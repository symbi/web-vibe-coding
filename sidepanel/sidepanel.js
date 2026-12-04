"use strict";

// Tab Workspace side panel: shows the current window's tab groups as
// full color cards. Read-only except for activating the tab the user
// clicks. Tab titles and favicons are used only in this panel's memory:
// nothing about tabs is written to storage, logged, or sent anywhere.
//
// The "tabs" permission is optional. Without it the panel still shows
// groups, colors, counts and the active tab, using fallback labels
// ("标签页 N") instead of titles, and search is disabled.

(() => {
  const KNOWN_COLORS = new Set([
    "grey",
    "blue",
    "red",
    "yellow",
    "green",
    "pink",
    "purple",
    "cyan",
    "orange",
  ]);
  const UNGROUPED_KEY = "ungrouped";
  const REFRESH_DEBOUNCE_MS = 120;

  const state = {
    windowId: null,
    hasTabsPermission: false,
    searchText: "",
    collapsed: new Map(), // card key -> true when collapsed in this panel
    model: null, // { cards: [{key, group|null, tabs:[]}], totalTabs }
    loadError: false,
  };

  const els = {
    groups: document.getElementById("groups"),
    empty: document.getElementById("empty-state"),
    banner: document.getElementById("permission-banner"),
    permissionButton: document.getElementById("permission-button"),
    search: document.getElementById("search"),
    searchHint: document.getElementById("search-hint"),
  };

  // ---- Data loading ----

  async function resolveWindowId() {
    const active = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (active && active.length > 0 && typeof active[0].windowId === "number") {
      return active[0].windowId;
    }
    return null;
  }

  async function loadModel() {
    if (state.windowId === null) state.windowId = await resolveWindowId();
    if (state.windowId === null) return null;
    const windowId = state.windowId;
    const [tabs, groups] = await Promise.all([
      chrome.tabs.query({ windowId }),
      chrome.tabGroups.query({ windowId }),
    ]);
    const sortedTabs = [...tabs].sort((a, b) => a.index - b.index);
    const groupById = new Map(groups.map((g) => [g.id, g]));

    const cardsByKey = new Map();
    const ungroupedTabs = [];
    for (const tab of sortedTabs) {
      const group = tab.groupId !== -1 ? groupById.get(tab.groupId) : undefined;
      if (!group) {
        ungroupedTabs.push(tab);
        continue;
      }
      const key = `group-${group.id}`;
      if (!cardsByKey.has(key)) {
        cardsByKey.set(key, { key, group, tabs: [], firstIndex: tab.index });
      }
      cardsByKey.get(key).tabs.push(tab);
    }
    const cards = [...cardsByKey.values()].sort((a, b) => a.firstIndex - b.firstIndex);
    if (ungroupedTabs.length > 0) {
      cards.push({ key: UNGROUPED_KEY, group: null, tabs: ungroupedTabs, firstIndex: Infinity });
    }
    return { cards, totalTabs: sortedTabs.length };
  }

  async function refresh() {
    try {
      state.model = await loadModel();
      state.loadError = false;
    } catch (error) {
      // Keep the panel alive with an understandable message; the error
      // itself carries no tab data.
      console.error("[Tab Workspace] Failed to load tabs:", error);
      state.loadError = true;
    }
    render();
  }

  let refreshTimer = null;
  function scheduleRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      refresh();
    }, REFRESH_DEBOUNCE_MS);
  }

  // ---- Permission handling ----

  async function refreshPermission() {
    try {
      state.hasTabsPermission = await chrome.permissions.contains({
        permissions: ["tabs"],
      });
    } catch {
      state.hasTabsPermission = false;
    }
    els.banner.hidden = state.hasTabsPermission;
    els.search.disabled = !state.hasTabsPermission;
    els.searchHint.hidden = state.hasTabsPermission;
  }

  async function requestPermission() {
    // This must be called from the button's click handler so Chrome
    // treats it as a user gesture.
    let granted = false;
    try {
      granted = await chrome.permissions.request({ permissions: ["tabs"] });
    } catch (error) {
      console.error("[Tab Workspace] Permission request failed:", error);
      granted = false;
    }
    state.hasTabsPermission = granted;
    await refreshPermission();
    if (granted) await refresh();
  }

  // ---- Rendering (textContent and properties only, never innerHTML) ----

  function tabDisplayTitle(tab) {
    if (state.hasTabsPermission && typeof tab.title === "string" && tab.title.trim()) {
      return tab.title;
    }
    return `标签页 ${tab.index + 1}`;
  }

  function visibleTabs(card) {
    if (!state.searchText) return card.tabs;
    return card.tabs.filter((tab) =>
      tabDisplayTitle(tab).toLowerCase().includes(state.searchText)
    );
  }

  function buildTabRow(tab) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = tab.active ? "tab-row active" : "tab-row";
    const title = tabDisplayTitle(tab);
    row.title = title;
    if (tab.active) row.setAttribute("aria-current", "true");
    row.addEventListener("click", () => activateTab(tab.id));

    if (state.hasTabsPermission && tab.favIconUrl) {
      const img = document.createElement("img");
      img.className = "favicon";
      img.alt = "";
      img.addEventListener("error", () => img.remove());
      img.src = tab.favIconUrl;
      row.appendChild(img);
    } else {
      const placeholder = document.createElement("span");
      placeholder.className = "favicon favicon-placeholder";
      placeholder.setAttribute("aria-hidden", "true");
      row.appendChild(placeholder);
    }

    const label = document.createElement("span");
    label.className = "tab-title";
    label.textContent = title;
    row.appendChild(label);

    if (tab.active) {
      const pill = document.createElement("span");
      pill.className = "active-pill";
      pill.textContent = "当前";
      row.appendChild(pill);
    }
    return row;
  }

  function buildCard(card, tabsToShow) {
    const section = document.createElement("section");
    section.className = "group-card";
    const searching = Boolean(state.searchText);
    const collapsed = !searching && state.collapsed.get(card.key) === true;

    let name;
    if (card.group) {
      const color = KNOWN_COLORS.has(card.group.color) ? card.group.color : "grey";
      section.dataset.color = color;
      name =
        typeof card.group.title === "string" && card.group.title.trim()
          ? card.group.title
          : "未命名分组";
    } else {
      section.classList.add("group-ungrouped");
      name = "Ungrouped";
    }

    const header = document.createElement("div");
    header.className = "group-header";

    const dot = document.createElement("span");
    dot.className = "group-dot";
    dot.setAttribute("aria-hidden", "true");
    header.appendChild(dot);

    const nameEl = document.createElement("span");
    nameEl.className = "group-name";
    nameEl.textContent = name;
    nameEl.title = name;
    header.appendChild(nameEl);

    const count = document.createElement("span");
    count.className = "group-count";
    count.textContent = `${card.tabs.length} 个标签页`;
    header.appendChild(count);

    const listId = `tab-list-${card.key}`;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "group-toggle";
    toggle.textContent = collapsed ? "展开" : "收起";
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.setAttribute("aria-controls", listId);
    toggle.addEventListener("click", () => {
      // Panel-local only: never touches the native group's state.
      state.collapsed.set(card.key, !collapsed);
      render();
    });
    header.appendChild(toggle);
    section.appendChild(header);

    if (!collapsed) {
      const list = document.createElement("div");
      list.className = "tab-list";
      list.id = listId;
      for (const tab of tabsToShow) list.appendChild(buildTabRow(tab));
      section.appendChild(list);
    }
    return section;
  }

  function render() {
    els.groups.replaceChildren();
    if (state.loadError) {
      els.empty.hidden = false;
      els.empty.textContent = "无法读取当前窗口的标签页，请稍后再试。";
      return;
    }
    if (!state.model || state.model.totalTabs === 0) {
      els.empty.hidden = false;
      els.empty.textContent = "这个窗口里还没有标签页。";
      return;
    }
    let shownTabs = 0;
    for (const card of state.model.cards) {
      const tabsToShow = visibleTabs(card);
      if (state.searchText && tabsToShow.length === 0) continue;
      shownTabs += tabsToShow.length;
      els.groups.appendChild(buildCard(card, tabsToShow));
    }
    if (state.searchText && shownTabs === 0) {
      els.empty.hidden = false;
      els.empty.textContent = "没有匹配的标签页。";
    } else {
      els.empty.hidden = true;
      els.empty.textContent = "";
    }
  }

  // ---- Actions ----

  async function activateTab(tabId) {
    try {
      await chrome.tabs.update(tabId, { active: true });
    } catch (error) {
      // The tab may have been closed between render and click.
      console.error("[Tab Workspace] Failed to activate tab:", error);
      scheduleRefresh();
    }
  }

  // ---- Wiring (listeners registered exactly once) ----

  els.permissionButton.addEventListener("click", requestPermission);
  els.search.addEventListener("input", () => {
    state.searchText = els.search.value.trim().toLowerCase();
    render();
  });

  const tabEvents = [
    chrome.tabs.onActivated,
    chrome.tabs.onCreated,
    chrome.tabs.onUpdated,
    chrome.tabs.onMoved,
    chrome.tabs.onRemoved,
    chrome.tabs.onAttached,
    chrome.tabs.onDetached,
  ];
  for (const event of tabEvents) {
    if (event && typeof event.addListener === "function") {
      event.addListener(scheduleRefresh);
    }
  }
  const groupEvents = [
    chrome.tabGroups.onCreated,
    chrome.tabGroups.onUpdated,
    chrome.tabGroups.onRemoved,
    chrome.tabGroups.onMoved,
  ];
  for (const event of groupEvents) {
    if (event && typeof event.addListener === "function") {
      event.addListener(scheduleRefresh);
    }
  }
  if (chrome.permissions.onAdded) {
    chrome.permissions.onAdded.addListener(async () => {
      await refreshPermission();
      await refresh();
    });
  }
  if (chrome.permissions.onRemoved) {
    chrome.permissions.onRemoved.addListener(async () => {
      await refreshPermission();
      await refresh();
    });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") scheduleRefresh();
  });

  // ---- Start ----

  (async () => {
    await refreshPermission();
    await refresh();
  })();
})();
