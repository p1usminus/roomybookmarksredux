const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
let cuiModule;
try {
  cuiModule = ChromeUtils.importESModule("moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs");
} catch(e) {
  cuiModule = ChromeUtils.importESModule("resource:///modules/CustomizableUI.sys.mjs");
}
const { CustomizableUI } = cuiModule;

let Globals = {};
let restartNotification;

let documentObserver = {
  observe(document) {
    const window = document.ownerGlobal ?? document.documentGlobal;
    if (document.createXULElement && window) {
      if (window.location.origin + window.location.pathname == "chrome://browser/content/browser.xhtml") {
        window.roomybookmarkstoolbarGlobals = Globals;
        Services.scriptloader.loadSubScript("chrome://roomybookmarkstoolbar/content/overlay.js", window);
      }
    }
  }
};

/**
 * restartApplication: Restarts the application, keeping it in
 * safe mode if it is already in safe mode.
 */
function restartApplication() {
  const cancelQuit = Cc["@mozilla.org/supports-PRBool;1"].createInstance(
    Ci.nsISupportsPRBool
  );
  Services.obs.notifyObservers(
    cancelQuit,
    "quit-application-requested",
    "restart"
  );
  if (cancelQuit.data) {
    // The quit request has been canceled.
    return false;
  }
  // if already in safe mode restart in safe mode
  if (Services.appinfo.inSafeMode) {
    Services.startup.restartInSafeMode(
      Ci.nsIAppStartup.eAttemptQuit | Ci.nsIAppStartup.eRestart
    );
    return undefined;
  }
  Services.startup.quit(
    Ci.nsIAppStartup.eAttemptQuit | Ci.nsIAppStartup.eRestart
  );
  return undefined;
}

function showRestartNotifcation(verb, window) {
  if (!window?.PopupNotifications) {
    return;
  }
  restartNotification?.dismiss();
  restartNotification = window.PopupNotifications.show(
    window.gBrowser.selectedBrowser,
    'addon-install-restart',
    'Roomy Bookmarks Toolbar has been ' + verb + ', but a restart is required to ' + ((verb == 'upgraded' || verb == 'installed') || verb == 're-enabled' ? 'enable' : 'remove') + ' add-on functionality.',
    'addons-notification-icon',
    {
      label: 'Restart Now',
      accessKey: 'R',
      callback() {
        restartApplication();
      }
    },
    [{
      label: 'Not Now',
      accessKey: 'N',
      callback: () => { },
    }],
    {
      popupIconURL: 'chrome://roomybookmarkstoolbar/skin/addon-install-restart.svg',
      persistent: false,
      hideClose: true,
      timeout: Date.now() + 30000,
      removeOnDismissal: true
    }
  );
}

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

function install(data, reason) {
  if (reason === ADDON_INSTALL) {
    Services.prefs.setBoolPref("extensions.roomybookmarkstoolbar.hide_warning", true);
  }
  
  const window = Services.wm.getMostRecentWindow('navigator:browser');
  showRestartNotifcation("installed", window);
  return;
}

function uninstall() { }

async function startup(data, reason) {
  Services.scriptloader.loadSubScript("chrome://roomybookmarkstoolbar/content/prefs.js", {}, 'UTF-8');

  // Remove obsolete pref for SQLite DB
  if (Services.prefs.prefHasUserValue("extensions.roomybookmarkstoolbar.DBcreated")) {
    Services.prefs.clearUserPref("extensions.roomybookmarkstoolbar.DBcreated");
  }

  try { await migrateColors(); } catch (e) { console.log(e); }

  try {
    CustomizableUI.createWidget({
      id: 'rbtlibbutton',
      defaultArea: CustomizableUI.AREA_NAVBAR,
      label: 'Show bookmarks toolbar',
      tooltiptext: 'Show bookmarks toolbar',
      onCreated: function (toolbaritem) {
        toolbaritem.setAttribute('image', 'chrome://roomybookmarkstoolbar/skin/button32.png');
      }
    });
  } catch (error) { }

  const window = Services.wm.getMostRecentWindow('navigator:browser');

  if (reason === ADDON_UPGRADE || reason === ADDON_DOWNGRADE) {
    showRestartNotifcation("upgraded", window);
    return;
  } else if (reason === ADDON_ENABLE) {
    showRestartNotifcation("re-enabled", window);
    return;
  }

  if (reason === ADDON_INSTALL) {
    const enumerator = Services.wm.getEnumerator(null);
    while (enumerator.hasMoreElements()) {
      let win = enumerator.getNext();

      (async function (win) {
        if (win.document.createXULElement) {
          if (win.location.origin + win.location.pathname == "chrome://browser/content/browser.xhtml") {
            (win.document.ownerGlobal ?? win.document.documentGlobal).roomybookmarkstoolbarGlobals = Globals;
            Services.scriptloader.loadSubScript("chrome://roomybookmarkstoolbar/content/overlay.js", win.document.defaultView);
          }
        }
      })(win);
    }
  }

  Services.obs.addObserver(documentObserver, "chrome-document-loaded");

  const addon = await AddonManager.getAddonByID(data.id);

  AddonManager.getAddonByID(data.id).then(addon => {
    Services.prefs.getBoolPref("extensions.roomybookmarkstoolbar.hide_warning") ?
        addon.__AddonInternal__.signedState = AddonManager.SIGNEDSTATE_NOT_REQUIRED
        : addon.__AddonInternal__.signedState = AddonManager.SIGNEDSTATE_MISSING;
    }
  );
}

function shutdown(data, reason) {
  Services.obs.removeObserver(documentObserver, "chrome-document-loaded");
  CustomizableUI.destroyWidget('rbtlibbutton');

  const window = Services.wm.getMostRecentWindow('navigator:browser');
  if (reason === ADDON_DISABLE) {
    showRestartNotifcation("disabled", window);
  } else if (reason === ADDON_UNINSTALL) {
    showRestartNotifcation("uninstalled", window);
  }
}
