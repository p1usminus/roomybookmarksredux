(function () {
if (!document.getElementById('placesContext')) throw 'overlay.js not in place';
if (window.roomybookmarkstoolbar) return; // already running in this window
const Globals = window.roomybookmarkstoolbarGlobals;

// A DOMParser in this scope gets a null principal, so it can't load chrome://
// resources. String bundles always load with the system principal.
function getChangeColorLabel() {
	const fallback = 'Select colors';
	try {
		const bundle = Services.strings.createBundle("chrome://roomybookmarkstoolbar/locale/overlay.properties");
		return bundle.GetStringFromName("roomybookmarkstoolbar.overlay.rbtChangeColor.label") || fallback;
	} catch (e) {
		console.log(e);
		return fallback;
	}
}

// One AbortController per window; abort() removes every DOM/window listener added with its signal.
const abortController = new AbortController();
const signal = abortController.signal;

document.getElementById('rbtSeparator')?.remove(); // left over from a pre-restartless version
document.getElementById('rbtChangeColor')?.remove();
const separator = document.createXULElement('menuseparator');
separator.id = 'rbtSeparator';
const menuitem = document.createXULElement('menuitem');
menuitem.id = 'rbtChangeColor';
menuitem.setAttribute('label', getChangeColorLabel());
document.getElementById('placesContext_delete').after(separator, menuitem);
document.getElementById('rbtChangeColor').addEventListener('command', _ => { roomybookmarkstoolbar.openColorMenu() }, { signal });

// Restrict colour context menu entry to bookmark items on main toolbar only
document.getElementById('placesContext').addEventListener('popupshowing', event => {
  const separator = document.getElementById('rbtSeparator');
  const menuitem = document.getElementById('rbtChangeColor');
  
  if (separator && menuitem) {
    const triggerNode = event.target.triggerNode;
    let onToolbar = triggerNode?.parentNode?.id === "PlacesToolbarItems" && triggerNode.classList.contains("bookmark-item");
    
    separator.hidden = !onToolbar;
    menuitem.hidden = !onToolbar;
  }
}, { signal });

let toolbarVisible = true;

const progressListener = {
	QueryInterface: ChromeUtils.generateQI([Ci.nsIWebProgressListener]),
	
	onLocationChange: function (aWebProgress, aRequest, aLocationURI, aFlags) {
		if (roomybookmarkstoolbar.autohide) {
			// This is like a secondary autoHideBookmarksBar function, just for tab switching
			if (!(aFlags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT)) { roomybookmarkstoolbar.setVisibility(); }
		}
	}
};

const roomybookmarkstoolbar = {
	branch: null,				//Pref system
	colorCSS: null,				//CSS string for bookmarks color
	hovered: null,				//Autohide if mouse on browser panel- not hide
	popup: null,				//Autohide if popup open- not hide bookmrks bar
	autohide: null,				//Autohide enabled\disabled
	moveListener: null,			//If movement listener is in use
	hideBarTime: null,			//Auto-hide time
	timeOutHide: null,			//Timer for autohide
	PersonalToolbar: null,		//PersonalToolbar HTML id?
	lastY: null,				//Vertical distance from toolbar?
	cancelHideListener: null,	//Single mousemove listener used to cancel autohide
	registeredCss: [],			//Stylesheets loaded by registerCss, so unRegisterCss can't drift
	destroyed: false,			//Set by teardown; in-flight async work checks it
	timers: new Set(),			//Timer ids other than timeOutHide, so teardown can clear them
	mutationObserver: null,		//PlacesToolbar observer

	MPSEventHandler: function (e) {
		if (["customizationui-widget-panel", "placesContext"].includes(e.target.id)) {
			roomybookmarkstoolbar["on" + e.type]();
		}
	},

	register: function () {
		this.branch = Services.prefs.getBranch("extensions.roomybookmarkstoolbar.");
		this.branch.addObserver("", this, false);
	},

	// Removes everything this window's overlay added. Called on window unload and by bootstrap shutdown.
	teardown: function () {
		if (this.destroyed) return;
		this.destroyed = true;
		abortController.abort();
		try { this.branch?.removeObserver("", this); } catch (e) { }
		try { gBrowser.removeProgressListener(progressListener); } catch (e) { }
		this.mutationObserver?.disconnect();
		clearTimeout(this.timeOutHide);
		for (const id of this.timers) clearTimeout(id);
		this.timers.clear();

		document.getElementById('rbtSeparator')?.remove();
		document.getElementById('rbtChangeColor')?.remove();
		const PlacesToolbar = document.getElementById('PlacesToolbar');
		PlacesToolbar?.style.removeProperty('min-height');
		PlacesToolbar?.style.removeProperty('max-height');
		if (this.PersonalToolbar) {
			this.PersonalToolbar.style.removeProperty('--rbt-anim-time');
			this.PersonalToolbar.style.removeProperty('max-height');
			if (this.autohide) this.hideBookmarksBar(false);
		}
		for (const node of document.querySelectorAll("#PlacesToolbar toolbarbutton.bookmark-item")) {
			node.removeAttribute('rbtid');
			node.removeAttribute('rbtdf');
		}
		delete window.roomybookmarkstoolbar;
		delete window.roomybookmarkstoolbarGlobals;
	},

	observe: function (subject, topic, data) {
		if (topic == "nsPref:changed" && data != 'height') {	//'height' is multirow()'s own cache, not a user setting
			roomybookmarkstoolbar.optionsHandler();
		} else {
			return;
		}
	},

	styleService: function (type, object, unregister) {
		if (unregister !== true && this.destroyed) return;	//don't register after teardown
		const styleSheet = Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService);
		let styleURI;
		if (type == 'file') {
			styleURI = Services.io.newURI('chrome://roomybookmarkstoolbar/skin/css/' + object + '.css', null, null);
		}
		if (type == 'string') {
			styleURI = Services.io.newURI("data:text/css," + encodeURIComponent(object), null, null);
		}
		const sheets = Globals.registeredSheets ??= new Set();
		if (unregister === true) {
			if (styleSheet.sheetRegistered(styleURI, styleSheet.USER_SHEET)) { styleSheet.unregisterSheet(styleURI, styleSheet.USER_SHEET); }
			sheets.delete(styleURI.spec);
		} else {
			if (!styleSheet.sheetRegistered(styleURI, styleSheet.USER_SHEET)) { styleSheet.loadAndRegisterSheet(styleURI, styleSheet.USER_SHEET); }
			sheets.add(styleURI.spec);
		}
	},

	setVisibility: function () {
		roomybookmarkstoolbar.hideBookmarksBar(!toolbarVisible);
	},

	hideHandler: async function () {
		const hovered = roomybookmarkstoolbar.hovered;
		const popup = roomybookmarkstoolbar.popup;

		if (this.timeOutHide) {
			clearTimeout(this.timeOutHide);
		}
		this.timeOutHide = null;

		if (roomybookmarkstoolbar.autohide && !roomybookmarkstoolbar.PersonalToolbar.collapsed && !hovered && !popup) {
			toolbarVisible = false;
			this.timeOutHide = setTimeout(roomybookmarkstoolbar.setVisibility, roomybookmarkstoolbar.hideBarTime);
		} else {
			if (hovered) {
				toolbarVisible = true;
				roomybookmarkstoolbar.setVisibility();

				if (!roomybookmarkstoolbar.cancelHideListener) {
					roomybookmarkstoolbar.cancelHideListener = function cancelHide(e) {
						if(!document.getElementById("navigator-toolbox").contains(e.target)) {
							roomybookmarkstoolbar.hovered = false;
							roomybookmarkstoolbar.hideHandler();
							document.removeEventListener('mousemove', roomybookmarkstoolbar.cancelHideListener);
							roomybookmarkstoolbar.cancelHideListener = null;
						}
					};
					document.addEventListener('mousemove', roomybookmarkstoolbar.cancelHideListener, { signal });
				}
				if (typeof document.getElementById('PlacesToolbar')._placesView == 'undefined') {
					await PlacesToolbarHelper._resetView();
				}
				document.getElementById('PlacesToolbar')?._placesView?.updateNodesVisibility();
			}
		}
	},

	onMouseOver: function (e) {
		roomybookmarkstoolbar.lastY = null;

		if (roomybookmarkstoolbar.autohide) {
			if (roomybookmarkstoolbar.timeOutHide) {
				clearTimeout(roomybookmarkstoolbar.timeOutHide);
			}
			roomybookmarkstoolbar.timeOutHide = null;

			roomybookmarkstoolbar.hovered = true;
			roomybookmarkstoolbar.hideHandler();
		}

		roomybookmarkstoolbar.mouseMoveListenerhandler(false);
	},

	onMouseOutput: function (e) {
		if (roomybookmarkstoolbar.autohide) {
			roomybookmarkstoolbar.hovered = false;

			const toolbox = document.getElementById("navigator-toolbox");
			roomybookmarkstoolbar.mouseMoveListenerhandler(true);

			if (e.target == toolbox) roomybookmarkstoolbar.timeOutHide = setTimeout(() => roomybookmarkstoolbar.hideHandler(), 100);
		}
	},

	onMouseMove: function (e) {
		if (e.target == document.getElementById("PanelUI-menu-button")) return;

		if (roomybookmarkstoolbar.PersonalToolbar.collapsed || !roomybookmarkstoolbar.autohide) {
			roomybookmarkstoolbar.mouseMoveListenerhandler(false);
			roomybookmarkstoolbar.lastY = null;
			return;
		}

		if (roomybookmarkstoolbar.timeOutHide) {
			clearTimeout(roomybookmarkstoolbar.timeOutHide);
		}
		roomybookmarkstoolbar.timeOutHide = null;

		let toolbarTop = (roomybookmarkstoolbar.PersonalToolbar.offsetTop > 0 ? roomybookmarkstoolbar.PersonalToolbar.offsetTop : null) ?? Math.round(roomybookmarkstoolbar.PersonalToolbar.getBoundingClientRect().top);
		let y = Math.abs(e.clientY - toolbarTop);
		if (roomybookmarkstoolbar.lastY) {
			if (y > roomybookmarkstoolbar.lastY) {
				roomybookmarkstoolbar.lastY = null;
				roomybookmarkstoolbar.hideHandler();
				roomybookmarkstoolbar.mouseMoveListenerhandler(false);
			}
		}
		roomybookmarkstoolbar.lastY = y;
	},

	onpopupshown: function (e) {
		roomybookmarkstoolbar.popup = true;
		roomybookmarkstoolbar.hideHandler();
	},

	onpopuphidden: function (e) {
		roomybookmarkstoolbar.popup = false;
		roomybookmarkstoolbar.hideHandler();
	},

	onBeforeCustomise: function () {
		roomybookmarkstoolbar.styleService('file', 'multirowBar', true);
	},

	onAfterCustomise: function () {
		roomybookmarkstoolbar.styleService('file', 'multirowBar');
	},

	mouseMoveListenerhandler: function (on) {
		const toolbox = document.getElementById("navigator-toolbox");

		if (on && !roomybookmarkstoolbar.moveListener) {
			toolbox.addEventListener("mousemove", roomybookmarkstoolbar.onMouseMove, { signal });
			roomybookmarkstoolbar.moveListener = true;
		} else if (!on) {
			toolbox.removeEventListener("mousemove", roomybookmarkstoolbar.onMouseMove, false);
			roomybookmarkstoolbar.moveListener = false;
		}
	},

	eventListenerhandler: function (register, type) {
		const autoHideZoneAll = this.branch.getBoolPref('autoHideZoneAll');
		const autoHideZoneTab = this.branch.getBoolPref('autoHideZoneTab');
		const autoHideZoneNav = this.branch.getBoolPref('autoHideZoneNav');
		const autoHideZoneMenu = this.branch.getBoolPref('autoHideZoneMenu');
		const autoHideZoneButton = this.branch.getBoolPref('autoHideZoneButton');
		const autoHideZoneBackButton = this.branch.getBoolPref('autoHideZoneBackButton');
		const autoHideZoneMenuButton = this.branch.getBoolPref('autoHideZoneMenuButton');
		const toolbox = document.getElementById("navigator-toolbox");
		const toolbarmenubar = document.getElementById("toolbar-menubar");
		const TabsToolbar = document.getElementById("TabsToolbar");
		const navBar = document.getElementById("nav-bar");
		const rbtlibbutton = document.getElementById("rbtlibbutton");
		const backButton = document.getElementById("back-button");
		const menuButton = document.getElementById("PanelUI-menu-button");
		const mainPopupSet = document.getElementById("mainPopupSet");

		let E, H, P, T = type ? (E = "mouseenter", H = this.onMouseOver, P = "popupshown", void 0) :
			(E = "mouseleave", H = this.onMouseOutput, P = "popuphidden", toolbox)
		if (register) {
			(autoHideZoneAll ? [toolbox] : [this.PersonalToolbar, T,
				autoHideZoneNav	? navBar : void 0,		autoHideZoneMenu	? toolbarmenubar : void 0,	autoHideZoneBackButton ? backButton : void 0,
				autoHideZoneTab	? TabsToolbar : void 0,	autoHideZoneButton	? rbtlibbutton : void 0,	autoHideZoneMenuButton ? menuButton : void 0])
				.forEach(e => e?.addEventListener(E, H, { signal }));
			try { mainPopupSet.addEventListener(P, this.MPSEventHandler, { signal }); } catch (e) { }
		} else {
			roomybookmarkstoolbar.mouseMoveListenerhandler(false);
			[toolbox, this.PersonalToolbar, navBar, toolbarmenubar, TabsToolbar, rbtlibbutton, backButton, menuButton]
				.forEach(e => e?.removeEventListener(E, H, false));
			try { mainPopupSet.removeEventListener(P, this.MPSEventHandler, false); } catch (e) { }
		}
	},

	autoHideBookmarksBar: function () {
		const autoHideBar = this.branch.getBoolPref('autoHideBar');
		const BBonNewTab = this.branch.getBoolPref('BBonNewTab');

		if (this.PersonalToolbar) {
			if (autoHideBar && !BBonNewTab) {
				roomybookmarkstoolbar.autohide = true;
				roomybookmarkstoolbar.popup = false;
				const timer = setTimeout(() => { roomybookmarkstoolbar.timers.delete(timer); roomybookmarkstoolbar.hideHandler(); }, 1000);
				roomybookmarkstoolbar.timers.add(timer);
				toolbarVisible = false;
				roomybookmarkstoolbar.moveListener = false;
				roomybookmarkstoolbar.hideBarTime = this.branch.getIntPref('autoHideBarTime') * 1000 + 250;

				this.eventListenerhandler(false, true);
				this.eventListenerhandler(false, false);
				this.eventListenerhandler(true, true);
				this.eventListenerhandler(true, false);

			} else {
				this.eventListenerhandler(false, true);
				this.eventListenerhandler(false, false);
				roomybookmarkstoolbar.autohide = false;
				this.hideBookmarksBar(false);
			}
		}
	},

	multirow: function (change) {
		const PlacesToolbar = document.getElementById('PlacesToolbar');
		const multirowBar = this.branch.getBoolPref('multirowBar');
		let heightOrig = 0;

		if (multirowBar && this.PersonalToolbar) {
			this.styleService('file', 'multirowBar', true);
			this.styleService('file', 'multirowBar');

			const fixedHeight = this.branch.getBoolPref('fixedHeight');
			const heightFix = this.branch.getBoolPref('heightFix');
			const rows = this.branch.getIntPref('rows');

			// When bookmarks bar collapsed- height = 0px. Make it visible in 800 ms.
			if (this.PersonalToolbar.collapsed) {
				const timer = setTimeout(() => { roomybookmarkstoolbar.timers.delete(timer); roomybookmarkstoolbar.hideBookmarksBar(); }, 800);
				roomybookmarkstoolbar.timers.add(timer);
			}

			const bookmarkItem = document.querySelectorAll("#PlacesToolbar toolbarbutton.bookmark-item"); // get snapshot of bookmark items, some objects outside #PlacesToolbar have the same class name
			if (heightFix && bookmarkItem.length > 0) {
				let computedStyle = document.defaultView.getComputedStyle(bookmarkItem[0]);
				let marginTop = parseFloat(computedStyle.marginTop) || 0;
				let marginBottom = parseFloat(computedStyle.marginBottom) || 0;
				for (let i = 0; i < bookmarkItem.length; i = i + 3) {
					heightOrig = Math.max(heightOrig, bookmarkItem[i].getBoundingClientRect().height + marginTop + marginBottom);
				}
			} else {
				for (let i = 0; i < bookmarkItem.length; i = i + 3) {
					heightOrig = Math.max(heightOrig, bookmarkItem[i].getBoundingClientRect().height);
				}
			}

			const iconSize = this.branch.getIntPref('iconSize');
			heightOrig += iconSize >= 18 ? 3 : 2;

			if (heightOrig < iconSize && this.PersonalToolbar) {
				heightOrig = Math.max(iconSize, this.branch.getIntPref('height'));
			}

			let height = heightOrig * rows;
			this.branch.setIntPref('height', heightOrig);  //cache for the iconSize fallback above; observe() ignores this pref

			PlacesToolbar.style.maxHeight = height + 'px';
			this.PersonalToolbar.style.maxHeight = height + 'px';
			let animTime = Math.max(0.2, height / 300).toFixed(2);
			this.PersonalToolbar.style.setProperty('--rbt-anim-time', animTime + 's');

			PlacesToolbar.style.minHeight = (fixedHeight ? height : heightOrig) + 'px';

			window.addEventListener("beforecustomization", roomybookmarkstoolbar.onBeforeCustomise, { signal });
			window.addEventListener("aftercustomization", roomybookmarkstoolbar.onAfterCustomise, { signal });
		}

		if (change && !multirowBar) {
			PlacesToolbar.style.removeProperty('min-height');
			PlacesToolbar.style.removeProperty('max-height');
			if (this.PersonalToolbar) {
				this.PersonalToolbar.style.removeProperty('--rbt-anim-time');
				this.PersonalToolbar.style.removeProperty('max-height');
			}
			this.styleService('file', 'multirowBar', true);
			this.branch.setBoolPref('fixedHeight', false);
			window.removeEventListener("beforecustomization", roomybookmarkstoolbar.onBeforeCustomise, false);
			window.removeEventListener("aftercustomization", roomybookmarkstoolbar.onAfterCustomise, false);
		}
	},

	userStyle: function () {
		const opacity = this.branch.getBoolPref('opacity');
		const iconSize = this.branch.getIntPref('iconSize');
		const userWidthEnabled = this.branch.getBoolPref('userWidthEnabled');
		const folderMargin = this.branch.getIntPref('folderMargin');
		const textSize = this.branch.getIntPref('textSize');

		if (opacity || iconSize != 16 || userWidthEnabled || folderMargin != 0 || textSize != 100) {
			const opacityTime = this.branch.getIntPref('opacityTime');
			const opacityTimeLong = this.branch.getIntPref('opacityTimeLong');
			const userWidth = Math.max(this.branch.getIntPref('userWidth'), iconSize);		//We cannot set 0px as width (bookmarks bar will collapse)

			if (Globals.cssStr) {
				this.styleService('string', Globals.cssStr, true)
			}

			Globals.cssStr = '@-moz-document url(chrome://browser/content/browser.xhtml) {';

			if (opacity) {
				Globals.cssStr += '#PersonalToolbar{opacity:0.4; transition: opacity ' + opacityTimeLong + 's linear ' + opacityTime + 's !important;} #navigator-toolbox > #PersonalToolbar:hover {opacity:1; transition:opacity !important}';
			}
			if (iconSize != 16) {
				// Firefox sizes the favicon via the inner .toolbarbutton-icon-image, so resize both it and its wrapper
				Globals.cssStr += '.bookmark-item > .toolbarbutton-icon{width:' + iconSize + 'px !important;height:' + iconSize + 'px !important}';
				Globals.cssStr += '.bookmark-item > .toolbarbutton-icon > .toolbarbutton-icon-image{width:' + iconSize + 'px !important;height:' + iconSize + 'px !important}';
			}
			if (userWidthEnabled) {
				Globals.cssStr += '.bookmark-item{max-width: ' + userWidth + 'px !important}';
			}
			if (folderMargin != 0) {
				Globals.cssStr += '#personal-bookmarks #PlacesToolbar toolbarbutton.bookmark-item{margin-top: ' + folderMargin + 'px !important;margin-bottom: ' + folderMargin + 'px !important}'
			}
			if (textSize != 100) {
				Globals.cssStr += '#PersonalToolbar .toolbarbutton-text{font-size: ' + textSize + '% !important}';
			}
			Globals.cssStr += '}';

			this.styleService('string', Globals.cssStr)
		} else {
			if (Globals.cssStr) {
				this.styleService('string', Globals.cssStr, true)
			}
		}
	},

	hideByDefault: function () {
		if (this.branch.getBoolPref('hideByDefault')) {
			this.PersonalToolbar.collapsed = true;
			Services.prefs.setCharPref("browser.toolbars.bookmarks.visibility", "never");
		} else {
			if (!this.branch.getBoolPref('autoHideBar') && !this.branch.getBoolPref('BBonNewTab')) {
				this.hideBookmarksBar(false);
				Services.prefs.setCharPref("browser.toolbars.bookmarks.visibility", "always");
			}
		}
	},

	BBonNewTab: function () {
		if (this.branch.getBoolPref('BBonNewTab')) {
			Services.prefs.setCharPref("browser.toolbars.bookmarks.visibility", "newtab");
		} else {
			if (!this.branch.getBoolPref('autoHideBar') && !this.branch.getBoolPref('hideByDefault')) {
				this.hideBookmarksBar(false);
				Services.prefs.setCharPref("browser.toolbars.bookmarks.visibility", "always");
			}
		}
	},

	hideBookmarksBar: function (arg = !this.PersonalToolbar.collapsed) {
		this.PersonalToolbar.collapsed = arg;
		toolbarVisible = !arg;
	},

	optionsHandler: function () {
		if (this.PersonalToolbar) {
			roomybookmarkstoolbar.userStyle();
			roomybookmarkstoolbar.unRegisterCss();
			roomybookmarkstoolbar.registerCss();
			roomybookmarkstoolbar.autoHideBookmarksBar();
			roomybookmarkstoolbar.multirow(true);
			roomybookmarkstoolbar.hideByDefault();
			roomybookmarkstoolbar.BBonNewTab();
		}
	},

	unRegisterCss: function () {
		for (const name of this.registeredCss) this.styleService('file', name, true);
		this.registeredCss = [];
	},

	registerCss: function () {
		const hideFoldersNames = this.branch.getBoolPref('hideFoldersNames');
		const hideNoFaviconNames = this.branch.getBoolPref('hideNoFaviconNames');
		const hideFolderIcons = this.branch.getBoolPref('hideFolderIcons');
		const hideDefaultIcons = this.branch.getBoolPref('hideDefaultIcons');
		const hideBookmarksName = this.branch.getBoolPref('hideBookmarksName');
		const hideBookmarksIcons = this.branch.getBoolPref('hideBookmarksIcons');
		const location = this.branch.getIntPref('location');
		const reg = name => { this.registeredCss.push(name); this.styleService('file', name); };

		reg('main');
		reg('fullscreen');

		if (hideFoldersNames) { reg('hideFoldersNames'); }
		if (hideNoFaviconNames) { reg('hideNoFaviconNames'); }
		if (hideFolderIcons && !hideFoldersNames) { reg('hideFolderIcons'); }
		if (hideDefaultIcons && !hideNoFaviconNames) { reg('hideNoFavicon'); }
		if (hideBookmarksName) { reg('base'); }
		if (hideBookmarksIcons && !hideBookmarksName) { reg('hideBookmarksIcons'); }

		if (this.branch.getBoolPref('mousehover')) { reg('mousehover'); }
		if (this.branch.getBoolPref('bookmarksAboveTab')) { reg('top'); }
		if (this.branch.getBoolPref('overPage')) { reg('overPage'); }

		reg('spacing-' + this.branch.getIntPref('spacing'));
		if (location != 0) { reg('location-' + location); }
	},

	startUpMainCheck: async function () {
		if (typeof PlacesToolbarHelper == 'undefined') return;
		await PlacesToolbarHelper.init(); // wait until bookmarks bar has loaded
		if (this.destroyed) return;
		try { gBrowser.addProgressListener(progressListener); } catch(e) { };
		const PersonalToolbar = document.getElementById('PersonalToolbar');
		if (PersonalToolbar) {

			this.PersonalToolbar = PersonalToolbar;
			this.userStyle();
			if (this.branch.getBoolPref('multirowBar')) {
				this.multirow();
			}
			if (this.branch.getBoolPref('autoHideBar')) {
				if (!this.PersonalToolbar.collapsed) {
					this.autoHideBookmarksBar();
				}
			}
			if (this.branch.getBoolPref('hideByDefault')) {
				this.hideByDefault();
			}
			if (this.branch.getBoolPref('BBonNewTab')) {
				this.BBonNewTab();
			}

			if (!Globals.colorCSS) this.setColor();

			//favicon 
			let defaultFavicon = null;
			try { defaultFavicon = (await fetchIconForSpec(PlacesUtils.favicons.defaultFavicon.spec))?.data; } catch (e) { console.log(e); }
			if (this.destroyed) return;
			for (const node of document.querySelectorAll("#PlacesToolbar toolbarbutton.bookmark-item")) {
				if (node.image && await isDefaultFavicon(node.image, defaultFavicon)) node.setAttribute('rbtdf', '');
			}

			//After customisation colors are wiped
			const PlacesToolbar = document.getElementById('PlacesToolbar');
			PlacesToolbar.addEventListener("contextmenu", (event) => { if (event.target.classList.contains("bookmark-item") && event.target._placesNode) roomybookmarkstoolbar.id = event.target._placesNode; }, { signal });

			for (const node of document.querySelectorAll("#PlacesToolbar toolbarbutton.bookmark-item")) {
				node._placesNode ? node.setAttribute('rbtid', node._placesNode.bookmarkGuid) : '';
			}

			const config = { childList: true, subtree: true, attributes: true, attributeFilter: ["image"] };
			const callback = async function (mutationList) {
				for (const mutation of mutationList) {
					for (const node of mutation.addedNodes) {
						if (node.classList?.contains("bookmark-item") && node.tagName == "toolbarbutton") {
							node._placesNode ? node.setAttribute('rbtid', node._placesNode.bookmarkGuid) : '';
							if (node.image && await isDefaultFavicon(node.image, defaultFavicon)) node.setAttribute('rbtdf', '');
						}
					}
					if (mutation.type === 'attributes') { //firefox update favicon by remove then re-set 'image'
						if (mutation.target.image && await isDefaultFavicon(mutation.target.image, defaultFavicon)) mutation.target.setAttribute('rbtdf', '');
						else if (mutation.target.hasAttribute('rbtdf')) mutation.target.removeAttribute('rbtdf');
					}
				}
			};
			this.mutationObserver = new MutationObserver(callback);
			this.mutationObserver.observe(PlacesToolbar, config);
		}

		async function isDefaultFavicon(spec, defaultFavicon) {
			if (!defaultFavicon) return false;
			try {
				return (await fetchIconForSpec(spec))?.data == defaultFavicon;
			} catch (e) {
				return false;
			}
		}

		function fetchIconForSpec(spec) { //took from mozilla's test file
			return new Promise((resolve, reject) => {
				NetUtil.asyncFetch(
					{
						uri: Services.io.newURI(spec),
						loadUsingSystemPrincipal: true,
						contentPolicyType: Ci.nsIContentPolicy.TYPE_INTERNAL_IMAGE_FAVICON,
					},
					(input, status, request) => {
						if (!Components.isSuccessCode(status)) {
							reject(new Error("unable to load icon"));
							return;
						}

						try {
							let data = NetUtil.readInputStreamToString(input, input.available());
							let contentType = request.QueryInterface(Ci.nsIChannel).contentType;
							input.close();
							resolve({ data, contentType });
						} catch (ex) {
							reject(ex);
						}
					}
				);
			});
		}
	},

	async setColor() {
		if (Globals.colorCSS) {
			this.styleService('string', Globals.colorCSS, true);
			Globals.colorCSS = '';
		}

		const colorsPath = PathUtils.join(PathUtils.profileDir, "roomybookmarkstoolbar.json");
		if (!(await IOUtils.exists(colorsPath))) return;

		let colors;
		try { colors = await IOUtils.readJSON(colorsPath); } catch (e) { console.log(e); return; }

		let colorCSS = '';
		let removed = false;
		for (const [id, color] of Object.entries(colors)) {
			const css = await setColor(id, color.textcolor, color.backgroundcolor);
			if (css === null) {
				//Bookmark no longer exists - drop its colours
				delete colors[id];
				removed = true;
			} else {
				colorCSS += css;
			}
		}
		if (removed) {
			if (Object.keys(colors).length) await IOUtils.writeJSON(colorsPath, colors, { tmpPath: colorsPath + ".tmp" });
			else await IOUtils.remove(colorsPath, { ignoreAbsent: true });
		}

		if (!colorCSS) return;
		Globals.colorCSS = '@-moz-document url(chrome://browser/content/browser.xhtml) {' + '\n' + colorCSS + '}';
		this.styleService('string', Globals.colorCSS);

		async function setColor(id, texColor, bacColor) {
			const hex = /^#[a-f0-9]{6}$/i;
			if (texColor && !hex.test(texColor)) texColor = '';
			if (bacColor && !hex.test(bacColor)) bacColor = '';
			const bookmark = await PlacesUtils.bookmarks.fetch(id).catch(() => null);
			if (!bookmark) return null;
			if (bookmark.parentGuid != "toolbar_____") return '';
			let colorCSS = '';
			colorCSS += '#personal-bookmarks toolbarbutton.bookmark-item[rbtid="' + id + '"] {' + '\n';
			if (texColor) colorCSS += ' color: ' + texColor + '!important;' + '\n';
			if (bacColor) colorCSS += ' background-color:' + bacColor + '!important;' + '\n';
			colorCSS += ' border-radius: 6px;' + '\n' + '}' + '\n';
			return colorCSS;
		}
	},

	openColorMenu: function () {
		if (!roomybookmarkstoolbar.id) return;
		const isBookmark = PlacesUtils.nodeIsBookmark(roomybookmarkstoolbar.id);
		const isFolder = (PlacesUtils.nodeIsFolder ?? PlacesUtils.nodeIsFolderOrShortcut)(roomybookmarkstoolbar.id);
		
		const elementURL = isBookmark ? roomybookmarkstoolbar.id.uri : (isFolder ? 'Folder' : null);
		const bookmarkData = { inn: { id: roomybookmarkstoolbar.id.bookmarkGuid, url: elementURL, title: roomybookmarkstoolbar.id.title }, out: null };
		openDialog("chrome://roomybookmarkstoolbar/content/colorMenu.xhtml", "dlg", "chrome, dialog, modal, centerscreen", bookmarkData).focus();
		this.setColor();	//After dialog close - set colors
	},
}

window.roomybookmarkstoolbar = roomybookmarkstoolbar;

const init = function () {
	roomybookmarkstoolbar.startUpMainCheck();
	roomybookmarkstoolbar.register();
	roomybookmarkstoolbar.registerCss();
};

// browser.xhtml is already loaded when the addon is enabled/upgraded in a running window
window.addEventListener("unload", () => roomybookmarkstoolbar.teardown(), { signal });
if (document.readyState === "complete") init();
else window.addEventListener("load", init, { once: true, signal });

})();
