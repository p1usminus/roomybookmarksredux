const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
let cuiModule;
try {
  cuiModule = ChromeUtils.importESModule("moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs");
} catch(e) {
  cuiModule = ChromeUtils.importESModule("resource:///modules/CustomizableUI.sys.mjs");
}
const { CustomizableUI } = cuiModule;

const OVERLAY = "chrome://roomybookmarkstoolbar/content/overlay.js";
const OVERLAY_REINIT = "chrome://roomybookmarkstoolbar/content/overlayReinit.js";
const HIDE_WARNING_PREF = "extensions.roomybookmarkstoolbar.hide_warning";

let Globals = {};
let addonId;

function isBrowserWindow(win) {
  try {
    return win.location.origin + win.location.pathname == "chrome://browser/content/browser.xhtml";
  } catch (e) {
    return false;
  }
}

function loadOverlay(window) {
  if (window.roomybookmarkstoolbar) return; // already injected
  // Pre-restartless overlay still running here: rebind its button listeners instead of doubling.
  if (window.roomybookmarkstoolbarGlobals) {
    try { Services.scriptloader.loadSubScript(OVERLAY_REINIT, window); } catch (e) { console.log(e); }
    return;
  }
  window.roomybookmarkstoolbarGlobals = Globals;
  Services.scriptloader.loadSubScript(OVERLAY, window);
}

let documentObserver = {
  observe(document) {
    const window = document.ownerGlobal ?? document.documentGlobal;
    if (document.createXULElement && window && isBrowserWindow(window)) {
      loadOverlay(window);
    }
  }
};

function forEachBrowserWindow(fn) {
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    try {
      if (win.document.createXULElement && isBrowserWindow(win)) fn(win);
    } catch (e) { }
  }
}

function closeOwnDialogs() {
  const dialogs = [];
  for (const win of Services.wm.getEnumerator(null)) {
    try {
      const pathname = win.location.pathname;
      if (win.location.href.startsWith("chrome://roomybookmarkstoolbar/content/") &&
          (pathname.endsWith("/options.xhtml") || pathname.endsWith("/colorMenu.xhtml"))) {
        dialogs.push(win);
      }
    } catch (e) { }
  }
  for (const win of dialogs) { try { win.close(); } catch (e) { } }
}

// Stylesheets are per-process, not per window: registered by any window, unregistered only here.
function unregisterAllSheets() {
  const styleSheet = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService);
  for (const spec of Globals.registeredSheets ?? []) {
    const uri = Services.io.newURI(spec);
    if (styleSheet.sheetRegistered(uri, styleSheet.USER_SHEET)) styleSheet.unregisterSheet(uri, styleSheet.USER_SHEET);
  }
  Globals.registeredSheets = new Set();
  Globals.colorCSS = '';
  Globals.cssStr = null;
}

function updateSignedState(addon) {
  if (!addon) return;
  addon.__AddonInternal__.signedState = Services.prefs.getBoolPref(HIDE_WARNING_PREF)
    ? AddonManager.SIGNEDSTATE_NOT_REQUIRED
    : AddonManager.SIGNEDSTATE_MISSING;
}

// Re-open about:addons to see the change; no browser restart needed.
let hideWarningObserver = {
  observe() {
    AddonManager.getAddonByID(addonId).then(updateSignedState);
  }
};

// One-time move of bookmark colours from the old SQLite DB to a JSON file.
// The .sqlite.bak file is the flag: once the DB is moved aside, this is a no-op.
async function migrateColors() {
  if (typeof IOUtils === "undefined" || typeof PathUtils === "undefined") {
    Cu.importGlobalProperties(["IOUtils", "PathUtils"]);
  }

  const dbPath = PathUtils.join(PathUtils.profileDir, "roomybookmarkstoolbar.sqlite");
  const jsonPath = PathUtils.join(PathUtils.profileDir, "roomybookmarkstoolbar.json");
  if (!(await IOUtils.exists(dbPath))) {
    return;
  }

  const { FileUtils } = ChromeUtils.importESModule("resource://gre/modules/FileUtils.sys.mjs");
  const dbConn = Services.storage.openDatabase(new FileUtils.File(dbPath));
  try {
    // A previous run may have written the JSON but failed to move the DB aside.
    if (!(await IOUtils.exists(jsonPath))) {
      dbConn.executeSimpleSQL("create table if not exists colors (id TEXT NOT NULL PRIMARY KEY, textcolor TEXT, backgroundcolor TEXT)");
      const colors = {};
      await new Promise(resolve => {
        const statement = dbConn.createStatement("SELECT * FROM colors");
        statement.executeAsync({
          handleResult(aResultSet) {
            for (let row = aResultSet.getNextRow(); row; row = aResultSet.getNextRow()) {
              colors[row.getResultByName("id")] = {
                textcolor: row.getResultByName("textcolor") || "",
                backgroundcolor: row.getResultByName("backgroundcolor") || "",
              };
            }
          },
          handleCompletion() {
            statement.finalize();
            resolve();
          },
        });
      });
      if (Object.keys(colors).length) {
        await IOUtils.writeJSON(jsonPath, colors, { tmpPath: jsonPath + ".tmp" });
      }
    }
  } finally {
    try { dbConn.close(); } catch (e) { console.log(e); }
  }

  // Keep the old DB as a backup so downgrading still sees the colours.
  await IOUtils.move(dbPath, dbPath + ".bak");
}

// A DOMParser (and fetch) in this scope get a null principal, so they can't
// load chrome:// resources. String bundles always load with the system principal.
function getButtonLabel() {
  const fallback = 'Show bookmarks toolbar';
  try {
    const bundle = Services.strings.createBundle("chrome://roomybookmarkstoolbar/locale/overlay.properties");
    return bundle.GetStringFromName("roomybookmarkstoolbar.overlay.button.label") || fallback;
  } catch (e) {
    console.log(e);
    return fallback;
  }
}

// Required by the bootstrap loader; nothing to do on install/uninstall.
function install() {}
function uninstall() {}

async function startup(data, reason) {
  addonId = data.id;
  Globals = { registeredSheets: new Set(), colorCSS: '', cssStr: null };

  Services.scriptloader.loadSubScript("chrome://roomybookmarkstoolbar/content/prefs.js", {}, 'UTF-8');

  // Remove obsolete pref for SQLite DB
  if (Services.prefs.prefHasUserValue("extensions.roomybookmarkstoolbar.DBcreated")) {
    Services.prefs.clearUserPref("extensions.roomybookmarkstoolbar.DBcreated");
  }

  try { await migrateColors(); } catch (e) { console.log(e); }

  // String bundles are cached by chrome:// URL, so an upgraded locale file (or a
  // changed locale mapping) would otherwise keep serving the pre-upgrade strings.
  try { Services.strings.flushBundles(); } catch (e) { console.log(e); }

  const label = getButtonLabel();
  const existingWidget = CustomizableUI.getWidget('rbtlibbutton');
  // Widget is kept across an upgrade, so it may already exist. If its label is
  // stale (e.g. upgraded from a version with a hardcoded label), recreate it so
  // the localized label applies to existing and future windows.
  if (existingWidget?.provider == CustomizableUI.PROVIDER_API &&
      (existingWidget.label != label || existingWidget.tooltiptext != label)) {
    try { CustomizableUI.destroyWidget('rbtlibbutton'); } catch (e) { }
  }
  // getWidget() also returns a wrapper for never-seen ids (XUL provider), hence the provider check.
  if (CustomizableUI.getWidget('rbtlibbutton')?.provider != CustomizableUI.PROVIDER_API) {
    try {
      CustomizableUI.createWidget({
        id: 'rbtlibbutton',
        defaultArea: CustomizableUI.AREA_NAVBAR,
        label,
        tooltiptext: label,
        onCreated: function (toolbaritem) {
          toolbaritem.setAttribute('image', 'chrome://roomybookmarkstoolbar/skin/button32.png');
        }
      });
    } catch (error) { }
  }

  forEachBrowserWindow(loadOverlay);
  Services.obs.addObserver(documentObserver, "chrome-document-loaded");
  Services.prefs.addObserver(HIDE_WARNING_PREF, hideWarningObserver);

  AddonManager.getAddonByID(addonId).then(updateSignedState);
}

function shutdown(data, reason) {
  Services.obs.removeObserver(documentObserver, "chrome-document-loaded");
  Services.prefs.removeObserver(HIDE_WARNING_PREF, hideWarningObserver);

  // APP_SHUTDOWN is a Gecko bootstrap constant; guard in case the userChromeJS loader omits it.
  if (typeof APP_SHUTDOWN === "undefined" || reason !== APP_SHUTDOWN) {
    // Tear down every window first; the stylesheets they registered are shared.
    forEachBrowserWindow(win => win.roomybookmarkstoolbar?.teardown());
    unregisterAllSheets();
    closeOwnDialogs();
    Services.obs.notifyObservers(null, "startupcache-invalidate");
    try { Services.strings.flushBundles(); } catch (e) { console.log(e); }
  }

  // Widget kept on upgrade, destroyed on disable/uninstall
  if (reason === ADDON_DISABLE || reason === ADDON_UNINSTALL) {
    try { CustomizableUI.destroyWidget('rbtlibbutton'); } catch (e) { }
  }
}
