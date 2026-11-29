"use strict";

// Relay Highlighter: background service worker for the Tab Workspace
// demo. Its only job is to make clicking the toolbar icon open the
// Side Panel. The panel itself (sidepanel/) talks to the Tabs and
// TabGroups APIs directly; this worker holds no state and reads no
// tab data.
//
// Initialization errors are caught and logged so a Side Panel problem
// can never affect the existing content scripts.

try {
  const result = chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  if (result && typeof result.catch === "function") {
    result.catch((error) => {
      console.error("[Tab Workspace] Failed to set side panel behavior:", error);
    });
  }
} catch (error) {
  console.error("[Tab Workspace] Side panel API unavailable:", error);
}
