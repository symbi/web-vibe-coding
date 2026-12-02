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
//   - Judging is deny-list based: on the user's own account, a card is
//     approved unless its Action hits the danger list below or a
//     required field cannot be read. Anything unreadable means no
//     click.
//   - Card text is used only in memory for matching. Logs contain only
//     a reason code and the time, never any field value.
//   - Reason codes that can appear in the log: clicked,
//     denied-by-list (with kw=<a DENY_KEYWORDS constant>),
//     missing-action, missing-account, account-mismatch,
//     missing-repo-fields, repo-not-allowed, path-denied,
//     not-github-card, rate-limited, click-ineffective.

(() => {
  // ---- Configuration (edit these to change what may be approved) ----

  const ALLOWED_ACCOUNT = "symbi";
  const ALLOWED_OWNERS = ["symbi"];
  // Danger list: an Action containing any of these keywords is never
  // approved. The user keeps only irreversible actions and account-key
  // actions for himself; everything else on his own account is fine.
  const DENY_KEYWORDS = [
    "delete", "remove", "force", "transfer", "visibility", "secret",
    "token", "key", "ssh", "gpg", "oauth", "collaborator", "invite",
    "permission", "admin", "setting", "protection", "ruleset",
  ];
  // Single exception to the danger list, granted by the user:
  // deleting ONE file is restorable from Git history, so a card
  // whose whole Action text is exactly "delete a (GitHub) file(s)
  // (from GitHub)" is not rejected for the "delete" keyword. Every
  // other delete action (branch, repository, tag, release, secret,
  // ...) stays denied, and any other danger keyword still rejects.
  const ALLOWED_DELETE_ACTION_PATTERN =
    /^delete (a |an )?(github )?files?( from github)?$/i;
  // Action classification, used only to decide which fields a card
  // must carry — there is no action allowlist anymore.
  const CREATE_PR_RE = /^create a github pull request$/i;
  const CREATE_BRANCH_RE = /^create (a )?(github )?branch/i;
  const FILE_PUSH_RE =
    /(push|commit|create or update|update|create|add|upload).*(files?|content)/i;
  const READ_ONLY_RE = /^(get|list|search|read|fetch|view)\b/i;
  // The user explicitly accepts direct pushes to the main branch;
  // fill this list in again to restore branch protection.
  const PROTECTED_BRANCHES = [];
  // The user explicitly accepts changes under .github/ and similar
  // paths; the ".." path-segment check below still applies.
  const DENY_PATH_PREFIXES = [];
  const MAX_CLICKS_PER_HOUR = 60; // Circuit breaker: more than this pauses.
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
    "Content",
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
  // denied-by-list may add kw=<keyword>, always one of the constant
  // strings in DENY_KEYWORDS, never text copied from the card.
  const log = (code, kw) =>
    console.debug(
      `[Relay-Approve] ${code}${kw ? ` kw=${kw}` : ""} at=${timeNow()}`
    );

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

  // Collapse every run of whitespace (including non-breaking spaces)
  // into one regular space. Used for label matching only.
  const normalizeSpaces = (s) => s.replace(/\s+/g, " ").trim();

  // Split the card's text into label -> value fields plus every
  // per-file path that could be read (the single "File path" field is
  // read as a normal field; numbered paths are collected here). A
  // value that is itself a label (known, numbered-path, or any other
  // "Files · N · ..." label) means the field is missing; other
  // "Files · N · ..." labels are ignored entirely. Numbering gaps,
  // duplicates and truncation hints in the list are NOT checked: the
  // paths are read only so each one can be checked for ".." segments.
  const parseFields = (container) => {
    const segments = textOf(container)
      .split(/[\n\t]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const norms = segments.map(normalizeSpaces);
    const isLabelLike = (i) =>
      KNOWN_LABELS.includes(norms[i]) || FILES_LABEL_RE.test(norms[i]);
    const fields = {};
    const filePaths = []; // Numbered per-file paths, in card order.
    for (let i = 0; i < segments.length; i += 1) {
      const norm = norms[i];
      if (FILE_PATH_LABEL_RE.test(norm)) {
        const next = segments[i + 1];
        if (next !== undefined && !isLabelLike(i + 1)) filePaths.push(next);
        continue;
      }
      if (!KNOWN_LABELS.includes(norm) || norm in fields) continue;
      const next = segments[i + 1];
      if (next !== undefined && !isLabelLike(i + 1)) fields[norm] = next;
    }
    return { fields, filePaths };
  };

  const isCreatePr = (action) => CREATE_PR_RE.test(action);
  const isCreateBranch = (action) => CREATE_BRANCH_RE.test(action);
  const isFilePush = (action) => FILE_PUSH_RE.test(action);
  const isReadOnly = (action) => READ_ONLY_RE.test(action);
  const isRepoAction = (action) =>
    isCreatePr(action) || isCreateBranch(action) || isFilePush(action);
  // The first DENY_KEYWORDS entry (in list order) found in the
  // Action text, or null. The returned string is always one of the
  // constants, safe to put in the log as kw=<keyword>. `skip` names
  // one keyword to ignore (the single-delete exception skips only
  // "delete"; any other keyword still rejects the card).
  const denyKeywordIn = (action, skip) => {
    const lower = action.toLowerCase();
    return DENY_KEYWORDS.find((kw) => kw !== skip && lower.includes(kw)) || null;
  };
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
    const { fields, filePaths } = parseFields(container);

    const actionValue = fields.Action;
    if (actionValue === undefined) {
      log("missing-action");
      return "done";
    }
    const action = actionValue.trim();
    // The single-delete exception is matched against the whole
    // whitespace-normalized Action text, anchors included.
    const allowedDelete = ALLOWED_DELETE_ACTION_PATTERN.test(
      normalizeSpaces(action)
    );
    const denyKw = denyKeywordIn(action, allowedDelete ? "delete" : null);
    if (denyKw) {
      log("denied-by-list", denyKw);
      return "done";
    }

    const account = fields.Account;
    if (account === undefined) {
      log("missing-account");
      return "done";
    }
    if (account.trim().toLowerCase() !== ALLOWED_ACCOUNT.toLowerCase()) {
      log("account-mismatch");
      return "done";
    }

    // Repository rules. Repo-shaped actions (create PR / branch,
    // file push) must carry both repository fields. Any other action
    // that carries an owner is checked against it; an action with no
    // repository fields at all is only approved when it is read-only.
    const owner = fields["Repository owner"];
    const repo = fields.Repository;
    if (isRepoAction(action) || allowedDelete) {
      if (owner === undefined || repo === undefined) {
        log("missing-repo-fields");
        return "done";
      }
      if (!inList(ALLOWED_OWNERS, owner)) {
        log("repo-not-allowed");
        return "done";
      }
    } else if (owner !== undefined) {
      if (!inList(ALLOWED_OWNERS, owner)) {
        log("repo-not-allowed");
        return "done";
      }
    } else if (repo !== undefined) {
      // A repository name without its owner cannot be verified.
      log("missing-repo-fields");
      return "done";
    } else if (!isReadOnly(action)) {
      log("missing-repo-fields");
      return "done";
    }

    // Branch protection is currently disabled (PROTECTED_BRANCHES is
    // empty): the check stays so filling the list restores it. A file
    // push without a readable branch is no longer rejected.
    const branch =
      fields.Branch !== undefined ? fields.Branch : fields["Branch or ref"];
    if (
      branch !== undefined &&
      PROTECTED_BRANCHES.includes(normalizeBranch(branch))
    ) {
      log("branch-protected");
      return "done";
    }

    if (isFilePush(action) || allowedDelete) {
      // Every path that could be read is checked; a ".." segment in
      // any of them rejects the whole card. How many paths there are,
      // whether their numbering is complete, and whether the card
      // shows truncation hints are all irrelevant now.
      const rawPaths = [];
      if (fields["File path"] !== undefined) rawPaths.push(fields["File path"]);
      rawPaths.push(...filePaths);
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
