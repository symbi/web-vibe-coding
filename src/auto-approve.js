"use strict";

// Relay Highlighter, step 4: narrow-allowlist auto-approve for Muse's
// GitHub approval cards on muse.ai.
//
// This clicks the "Allow" button on a GitHub approval card so the user
// does not have to catch every card before it expires. Because that
// button is the user's own confirmation gate, this feature is built to
// fail closed:
//   - It is ON by default and never expires. Option+Shift+A pauses or
//     resumes it; the pause is remembered across pages and tabs.
//   - It clicks only when every parsed card field matches the narrow
//     allowlist below. Anything unreadable or unexpected means no click.
//   - Dangerous actions (merge, delete, force, settings, ...) are never
//     auto-approved, even if they would otherwise match.
//   - Card text is used only in memory for matching. Logs contain only
//     a reason code and the time, never any field value.

(() => {
  // ---- Configuration (edit these to change what may be approved) ----

  const ALLOWED_ACCOUNT = "symbi";
  const ALLOWED_OWNERS = ["symbi"];
  const ALLOWED_REPOS = ["remember", "web-vibe-coding"];
  // Matched case-insensitively against the card's trimmed Action text.
  const ALLOWED_ACTION_PATTERNS = [
    /^create a github pull request$/i, // Create a pull request.
    /^create (a )?(github )?branch/i, // Create a branch.
    /(push|commit|create or update|update|create).*file/i, // Push/update files.
    /^(get|list|search|read|fetch|view)\b/i, // Read-only actions.
  ];
  // Checked before the allowlist: a hit here is never approved.
  const DENY_ACTION_PATTERN =
    /(merge|delete|remove|close|force|reopen|transfer|archive|visibility|secret|token|key|collaborator|permission|setting|workflow|webhook|release|publish|fork|invite|admin)/i;
  const PROTECTED_BRANCHES = ["main", "master", "trunk", "default", "head"];
  // File pushes under these path prefixes are never approved: files
  // there can trigger automation that runs with repository secrets.
  const DENY_PATH_PREFIXES = [".github/"];
  const MAX_FILES_PER_PUSH = 50; // More files than this in one push: not approved.
  const MAX_CLICKS_PER_HOUR = 20; // Circuit breaker: more than this pauses.
  const MIN_CLICK_GAP_MS = 2000; // Minimum spacing between clicks.
  const SCAN_DEBOUNCE_MS = 300; // Wait this long after a DOM change to scan.
  const CLICK_VERIFY_MS = 3000; // After a click, check the button went away.

  const STORAGE_OFF_KEY = "relay.autoApproveOff"; // true = user paused; absent/false = on.
  const CARD_TITLE_PHRASE = "perform this action on your github account";
  const KNOWN_LABELS = [
    "Action",
    "Account",
    "Repository owner",
    "Repository",
    "Title",
    "Base",
    "Branch",
    "Branch or ref",
    "File path",
    "Commit",
    "Draft",
  ];

  // Run at most once per page.
  if (document.documentElement.dataset.relayAutoApproveInjected) return;
  document.documentElement.dataset.relayAutoApproveInjected = "1";

  // After the extension is reloaded or updated, an old content script's
  // context is invalidated; detect that and shut down quietly.
  const isContextValid = () => {
    try {
      return Boolean(chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  };

  const pad2 = (n) => String(n).padStart(2, "0");
  const timeNow = () => {
    const d = new Date();
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  };
  // Logs carry only a reason code and the time. Never field values.
  const log = (code) => console.debug(`[Relay-Approve] ${code} at=${timeNow()}`);

  // ---- Storage helpers (every call guarded; a failed read of the
  // pause flag resolves to undefined, which means "on", the default) ----

  const storageGet = (key) =>
    new Promise((resolve) => {
      try {
        chrome.storage.local.get(key, (items) => {
          if (chrome.runtime.lastError) {
            resolve(undefined);
            return;
          }
          resolve(items ? items[key] : undefined);
        });
      } catch {
        resolve(undefined);
      }
    });

  const storageSet = (entries) => {
    try {
      chrome.storage.local.set(entries, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      // A failed write just leaves the feature off; stay quiet.
    }
  };

  // ---- State ----

  let userOff = false; // User paused via Option+Shift+A (persisted).
  let paused = false; // Circuit breaker tripped: in-memory pause only.
  let stopped = false; // Context invalidated: fully shut down.
  let observer = null;
  let scanTimer = null;
  let lastClickAt = 0;
  let clickTimestamps = [];
  const processedCards = new WeakSet(); // Card containers already decided.
  const deferredCards = new WeakSet(); // Cards waiting out the click gap.
  const seenNonCards = new WeakSet(); // Allow buttons already logged as not-a-card.

  const isOn = () => !stopped && !paused && !userOff;

  // ---- Badge (Shadow DOM, never intercepts clicks) ----

  let badgeHost = null;
  let badgeLabel = null;

  const ensureBadge = () => {
    if (badgeHost) return;
    badgeHost = document.createElement("div");
    badgeHost.style.cssText =
      "position:fixed;left:12px;bottom:12px;z-index:2147483647;pointer-events:none;";
    const shadow = badgeHost.attachShadow({ mode: "open" });
    badgeLabel = document.createElement("div");
    badgeLabel.style.cssText =
      "pointer-events:none;font:12px/1.4 -apple-system,BlinkMacSystemFont,sans-serif;" +
      "color:#fff;background:rgba(20,20,20,0.88);border:1px solid #e5262b;" +
      "border-radius:6px;padding:4px 8px;";
    shadow.appendChild(badgeLabel);
    document.documentElement.appendChild(badgeHost);
  };

  const removeBadge = () => {
    if (badgeHost) {
      try {
        badgeHost.remove();
      } catch {
        // Already gone.
      }
      badgeHost = null;
      badgeLabel = null;
    }
  };

  const BADGE_STYLE_ON =
    "pointer-events:none;font:12px/1.4 -apple-system,BlinkMacSystemFont,sans-serif;" +
    "color:#fff;background:rgba(20,20,20,0.88);border:1px solid #e5262b;" +
    "border-radius:6px;padding:4px 8px;";
  const BADGE_STYLE_OFF =
    "pointer-events:none;font:12px/1.4 -apple-system,BlinkMacSystemFont,sans-serif;" +
    "color:#9aa0a6;background:rgba(20,20,20,0.55);border:1px solid #5f6368;" +
    "border-radius:6px;padding:4px 8px;";

  const updateBadge = () => {
    if (stopped) {
      removeBadge();
      return;
    }
    ensureBadge();
    if (paused) {
      badgeLabel.style.cssText = BADGE_STYLE_ON;
      badgeLabel.textContent = "Auto-approve paused (rate limit)";
      return;
    }
    if (userOff) {
      badgeLabel.style.cssText = BADGE_STYLE_OFF;
      badgeLabel.textContent = "Auto-approve OFF (Option+Shift+A to resume)";
      return;
    }
    badgeLabel.style.cssText = BADGE_STYLE_ON;
    badgeLabel.textContent = "Auto-approve ON";
  };

  // ---- Card scanning ----

  const textOf = (el) => {
    try {
      const t = el.innerText !== undefined ? el.innerText : el.textContent;
      return typeof t === "string" ? t : "";
    } catch {
      return "";
    }
  };

  const buttonText = (btn) => textOf(btn).trim().toLowerCase();

  // Walk up from the Allow button to find the approval-card container:
  // the first ancestor (at most 10 levels) whose text contains the
  // GitHub card title phrase. Returns null for other services' prompts.
  const findCardContainer = (btn) => {
    let node = btn;
    for (let depth = 0; depth < 10; depth += 1) {
      node = node.parentElement;
      if (!node) return null;
      if (textOf(node).toLowerCase().includes(CARD_TITLE_PHRASE)) return node;
    }
    return null;
  };

  // Multi-file push cards list one path per file under numbered
  // labels like "Files · 1 · File path" (the separator is some
  // punctuation character; the book does not pin down which one).
  const FILE_PATH_LABEL_RE =
    /^files\s*[^\w\s]\s*(\d+)\s*[^\w\s]\s*file path$/i;
  const FILES_LABEL_RE = /^files\s*[^\w\s]\s*\d+\s*[^\w\s]/i;
  // Signs that the card is not showing every file it will push.
  const TRUNCATION_RES = [/^\+?\s*\d+\s+more\b/i, /^showing\s+\d+\s+of\s+\d+/i];

  // Collapse every run of whitespace (including non-breaking spaces)
  // into one regular space. Used for label matching only.
  const normalizeSpaces = (s) => s.replace(/\s+/g, " ").trim();

  // Split the card's text into label -> value fields, the numbered
  // per-file paths, and a truncation flag. A value that is itself a
  // label (known, numbered-path, or any other "Files · N · ..." label)
  // means the field is missing; other "Files · N · ..." labels are
  // ignored entirely.
  const parseFields = (container) => {
    const segments = textOf(container)
      .split(/[\n\t]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const norms = segments.map(normalizeSpaces);
    const isLabelLike = (i) =>
      KNOWN_LABELS.includes(norms[i]) || FILES_LABEL_RE.test(norms[i]);
    const fields = {};
    const fileEntries = []; // [{ index, path }] in card order.
    let hasDuplicateIndex = false;
    let truncated = false;
    for (let i = 0; i < segments.length; i += 1) {
      const norm = norms[i];
      if (
        TRUNCATION_RES.some((re) => re.test(norm)) ||
        norm.toLowerCase().includes("truncated")
      ) {
        truncated = true;
      }
      const numbered = FILE_PATH_LABEL_RE.exec(norm);
      if (numbered) {
        const index = parseInt(numbered[1], 10);
        if (fileEntries.some((e) => e.index === index)) {
          hasDuplicateIndex = true;
          continue;
        }
        const next = segments[i + 1];
        fileEntries.push({
          index,
          path: next !== undefined && !isLabelLike(i + 1) ? next : undefined,
        });
        continue;
      }
      if (!KNOWN_LABELS.includes(norm) || norm in fields) continue;
      const next = segments[i + 1];
      if (next !== undefined && !isLabelLike(i + 1)) fields[norm] = next;
    }
    return { fields, fileEntries, hasDuplicateIndex, truncated };
  };

  const matchesAny = (patterns, text) => patterns.some((p) => p.test(text));
  const isCreatePr = (action) => ALLOWED_ACTION_PATTERNS[0].test(action);
  const isCreateBranch = (action) => ALLOWED_ACTION_PATTERNS[1].test(action);
  const isFilePush = (action) => ALLOWED_ACTION_PATTERNS[2].test(action);
  const isRepoAction = (action) =>
    isCreatePr(action) || isCreateBranch(action) || isFilePush(action);
  const inList = (list, value) =>
    list.some((item) => item.toLowerCase() === value.trim().toLowerCase());

  // Branch values are compared after normalization: trim, lowercase,
  // and drop a leading "refs/heads/" ("refs/heads/main" is still main,
  // and "HEAD" normalizes to the protected value "head").
  const normalizeBranch = (value) => {
    const branch = value.trim().toLowerCase();
    return branch.startsWith("refs/heads/")
      ? branch.slice("refs/heads/".length)
      : branch;
  };

  // File paths are compared after normalization: trim, lowercase,
  // backslashes become slashes, and leading "./" or "/" are dropped.
  const normalizePath = (value) => {
    let path = value.trim().toLowerCase().replace(/\\/g, "/");
    while (path.startsWith("/") || path.startsWith("./")) {
      path = path.startsWith("/") ? path.slice(1) : path.slice(2);
    }
    return path;
  };

  // The circuit breaker pauses only in memory: it never writes the
  // persisted user-pause flag, so a page refresh clears it.
  const tripCircuitBreaker = () => {
    paused = true;
    stopObserver();
    updateBadge();
    log("rate-limited");
  };

  // Judge one card. Returns "done" when the card is settled (clicked or
  // rejected) and "defer" when it must wait out the minimum click gap.
  const evaluateCard = (container, allowButton) => {
    const { fields, fileEntries, hasDuplicateIndex, truncated } =
      parseFields(container);

    const actionValue = fields.Action;
    if (actionValue === undefined) {
      log("field-missing");
      return "done";
    }
    const action = actionValue.trim();
    if (DENY_ACTION_PATTERN.test(action)) {
      log("denied-by-list");
      return "done";
    }
    if (!matchesAny(ALLOWED_ACTION_PATTERNS, action)) {
      log("action-not-allowed");
      return "done";
    }

    const account = fields.Account;
    if (account === undefined) {
      log("field-missing");
      return "done";
    }
    if (account.trim().toLowerCase() !== ALLOWED_ACCOUNT.toLowerCase()) {
      log("account-mismatch");
      return "done";
    }

    if (isRepoAction(action)) {
      const owner = fields["Repository owner"];
      const repo = fields.Repository;
      if (owner === undefined || repo === undefined) {
        log("field-missing");
        return "done";
      }
      if (!inList(ALLOWED_OWNERS, owner) || !inList(ALLOWED_REPOS, repo)) {
        log("repo-not-allowed");
        return "done";
      }
    }

    // Real cards label the branch "Branch or ref"; older ones used
    // "Branch". Either label is accepted, "Branch" wins if both appear.
    const branch =
      fields.Branch !== undefined ? fields.Branch : fields["Branch or ref"];
    if (branch !== undefined) {
      if (PROTECTED_BRANCHES.includes(normalizeBranch(branch))) {
        log("branch-protected");
        return "done";
      }
    } else if (isFilePush(action)) {
      // A file push without a readable target branch is not approved.
      log("field-missing");
      return "done";
    }

    if (isFilePush(action)) {
      // A file push must name every file it will push. A card that
      // shows signs of truncation, or whose numbered file entries do
      // not form a complete 1..N sequence, cannot be fully checked.
      if (truncated || hasDuplicateIndex) {
        log("field-missing");
        return "done";
      }
      const rawPaths = [];
      if (fields["File path"] !== undefined) rawPaths.push(fields["File path"]);
      if (fileEntries.length > 0) {
        const indices = fileEntries.map((e) => e.index).sort((a, b) => a - b);
        const complete = indices.every((value, i) => value === i + 1);
        if (!complete || fileEntries.some((e) => e.path === undefined)) {
          log("field-missing");
          return "done";
        }
        fileEntries
          .slice()
          .sort((a, b) => a.index - b.index)
          .forEach((e) => rawPaths.push(e.path));
      }
      if (rawPaths.length === 0) {
        log("field-missing");
        return "done";
      }
      if (rawPaths.length > MAX_FILES_PER_PUSH) {
        log("too-many-files");
        return "done";
      }
      // Every path must pass the path rules; one bad path rejects
      // the whole card (see DENY_PATH_PREFIXES and ".." segments).
      for (const rawPath of rawPaths) {
        const path = normalizePath(rawPath);
        if (
          DENY_PATH_PREFIXES.some((prefix) => path.startsWith(prefix)) ||
          path.split("/").includes("..")
        ) {
          log("path-denied");
          return "done";
        }
      }
    }

    const base = fields.Base;
    if (base !== undefined && base.trim() !== "main") {
      log("base-not-main");
      return "done";
    }

    // All checks passed. Enforce the click-rate limits before clicking.
    const now = Date.now();
    clickTimestamps = clickTimestamps.filter((t) => now - t < 60 * 60 * 1000);
    if (clickTimestamps.length >= MAX_CLICKS_PER_HOUR) {
      tripCircuitBreaker();
      return "done";
    }
    if (now - lastClickAt < MIN_CLICK_GAP_MS) {
      if (!deferredCards.has(container)) {
        deferredCards.add(container);
        setTimeout(() => scheduleScan(), MIN_CLICK_GAP_MS - (now - lastClickAt));
      }
      return "defer";
    }

    lastClickAt = now;
    clickTimestamps.push(now);
    try {
      allowButton.click();
    } catch {
      // A click that throws is treated like an ignored click below.
    }
    log("clicked");
    setTimeout(() => {
      if (stopped) return;
      let stillThere = false;
      try {
        stillThere = document.contains(allowButton);
      } catch {
        stillThere = false;
      }
      // The site may ignore scripted clicks; surface that, never retry.
      if (stillThere) log("click-ineffective");
    }, CLICK_VERIFY_MS);
    return "done";
  };

  const scan = () => {
    if (!isOn()) return;
    let buttons;
    try {
      buttons = document.querySelectorAll("button");
    } catch {
      return;
    }
    buttons.forEach((btn) => {
      if (!isOn()) return;
      if (buttonText(btn) !== "allow") return;
      const container = findCardContainer(btn);
      if (!container) {
        if (!seenNonCards.has(btn)) {
          seenNonCards.add(btn);
          log("not-github-card");
        }
        return;
      }
      if (processedCards.has(container)) return;
      let hasDeny = false;
      try {
        container.querySelectorAll("button").forEach((b) => {
          if (buttonText(b) === "deny") hasDeny = true;
        });
      } catch {
        hasDeny = false;
      }
      if (!hasDeny) {
        processedCards.add(container);
        log("not-github-card");
        return;
      }
      if (evaluateCard(container, btn) !== "defer") processedCards.add(container);
    });
  };

  const scheduleScan = () => {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scan();
    }, SCAN_DEBOUNCE_MS);
  };

  const startObserver = () => {
    if (observer || stopped) return;
    try {
      observer = new MutationObserver(() => scheduleScan());
      observer.observe(document.body, { childList: true, subtree: true });
    } catch {
      observer = null;
      return;
    }
    scheduleScan();
  };

  function stopObserver() {
    if (observer) {
      try {
        observer.disconnect();
      } catch {
        // Already disconnected.
      }
      observer = null;
    }
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
  }

  // ---- On/off control ----

  const applyState = () => {
    if (isOn()) {
      updateBadge();
      startObserver();
    } else {
      stopObserver();
      updateBadge();
    }
  };

  // Option+Shift+A now means pause / resume. Resuming from the
  // circuit breaker also clears the click history that tripped it.
  const toggle = () => {
    if (!isContextValid()) {
      shutdown();
      return;
    }
    if (paused) {
      paused = false;
      clickTimestamps = [];
    } else if (userOff) {
      userOff = false;
      storageSet({ [STORAGE_OFF_KEY]: false });
    } else {
      userOff = true;
      storageSet({ [STORAGE_OFF_KEY]: true });
    }
    applyState();
  };

  // Option+Shift+A toggles the feature. Capture phase, like content.js.
  document.addEventListener(
    "keydown",
    (event) => {
      if (!event || event.repeat) return;
      if (event.code !== "KeyA" || !event.altKey || !event.shiftKey) return;
      try {
        event.preventDefault();
      } catch {
        // Nothing depends on this succeeding.
      }
      toggle();
    },
    true
  );

  // Keep tabs in sync: another tab pausing or resuming updates this
  // page too. Only the persisted user-pause flag is synced; the
  // circuit breaker is per-page and in memory only.
  try {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (stopped || areaName !== "local" || !changes[STORAGE_OFF_KEY]) return;
      userOff = changes[STORAGE_OFF_KEY].newValue === true;
      applyState();
    });
  } catch {
    // Without sync this page still works from its own state.
  }

  function shutdown() {
    if (stopped) return;
    stopped = true;
    stopObserver();
    removeBadge();
    clearInterval(ticker);
  }

  // Once a second, check only that the extension context is still
  // alive; there is no expiry anymore.
  const ticker = setInterval(() => {
    if (!isContextValid()) shutdown();
  }, 1000);

  // Start ON right away; do not wait for storage. If a persisted user
  // pause is read afterwards, it is applied then. A failed or hanging
  // read therefore leaves the feature on, which is the default.
  applyState();
  storageGet(STORAGE_OFF_KEY).then((value) => {
    if (stopped) return;
    if (value === true) {
      userOff = true;
      applyState();
    }
  });
})();
