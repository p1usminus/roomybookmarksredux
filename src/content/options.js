const roomybookmarkstoolbarOptions = {
	branch: null,
	showName: function() {
		document.getElementById('hideBookmarksIconsPerf').disabled = document.getElementById('hideBookmarksNamePerf').checked;
		document.getElementById('hideDefaultIconsPerf').disabled = document.getElementById('hideNoFaviconNamesPerf').checked || document.getElementById('hideBookmarksIconsPerf').checked;
		document.getElementById('hideFolderIconsPerf').disabled = document.getElementById('hideFoldersNamesPerf').checked;
		this.branch.setBoolPref('mousehover', document.getElementById('mousehoverPerf').checked);
		this.branch.setBoolPref('hideNoFaviconNames', document.getElementById('hideNoFaviconNamesPerf').checked);
	},

	location: function() {
		//If multirow is On, location don't work so:
		if (document.getElementById('multirowBarPerf').checked) {
			document.getElementById('locationPerf').disabled = true;
			this.branch.setIntPref('location', 0);	
		} else {
			document.getElementById('locationPerf').disabled = false;
		}
		document.getElementById('rowsPerf').disabled = !document.getElementById('multirowBarPerf').checked;
		document.getElementById('fixedHeightPerf').disabled = document.getElementById('rowsPerf').disabled;
		document.getElementById('heightFixPerf').disabled = !document.getElementById('multirowBarPerf').checked;
		//Reset fixed height (& incorrect height fix) boxes
		//if (document.getElementById('fixedHeightPerf').disabled) { document.getElementById('fixedHeightPerf').checked = false; }
		//if (document.getElementById('heightFixPerf').disabled) { document.getElementById('heightFixPerf').checked = false; }
	},

	autoHideBar: function() {
		if (document.getElementById('autoHideBarPerf').checked || document.getElementById('BBonNewTabPerf').checked) {
			document.getElementById('hideByDefaultPerf').checked = false;
			document.getElementById('hideByDefaultPerf').disabled = true;
			this.branch.setBoolPref('hideByDefault', false)
		} else {
			document.getElementById('hideByDefaultPerf').disabled = false;
		}
		
		if (document.getElementById('autoHideBarPerf').checked || document.getElementById('hideByDefaultPerf').checked) {
			document.getElementById('BBonNewTabPerf').checked = false;
			document.getElementById('BBonNewTabPerf').disabled = true;
			this.branch.setBoolPref('BBonNewTab', false)
		} else {
			document.getElementById('BBonNewTabPerf').disabled = false;
		}
		
		if (document.getElementById('hideByDefaultPerf').checked || document.getElementById('BBonNewTabPerf').checked) {
			document.getElementById('autoHideBarPerf').checked = false;
			document.getElementById('autoHideBarPerf').disabled = true;
			this.branch.setBoolPref('autoHideBar', false)
		} else {
			document.getElementById('autoHideBarPerf').disabled = false;
		}

		//If auto hide is Off, autoHideBarTime don't work so:
		document.getElementById('autoHideBarTimePerf').disabled = !document.getElementById('autoHideBarPerf').checked;
		document.getElementById('opacityTimePerf').disabled = !document.getElementById('opacityPerf').checked;
		document.getElementById('opacityTimeLongPerf').disabled = !document.getElementById('opacityPerf').checked;
		document.getElementById('autoHideZoneAllPerf').disabled = !document.getElementById('autoHideBarPerf').checked;
	},

	topOnPage: function() {
		document.getElementById('overPagePerf').disabled = document.getElementById('bookmarksAboveTabPerf').checked;
		document.getElementById('bookmarksAboveTabPerf').disabled = document.getElementById('overPagePerf').checked;
		if (document.getElementById('multirowBarPerf').checked) {
			document.getElementById('locationPerf').disabled = true;
			this.branch.setIntPref('location', 0);
		} else {
			document.getElementById('locationPerf').disabled = false;
		}
	},

	userWidth: function() {
		document.getElementById('userWidthPerf').disabled = !document.getElementById('userWidthEnabledPerf').checked;
	},

	autoHideZone: function() {
		const autoHideSuboptions = ['autoHideZoneTabPerf', 'autoHideZoneNavPerf', 'autoHideZoneMenuPerf', 'autoHideZoneButtonPerf', 'autoHideZoneBackButtonPerf', 'autoHideZoneMenuButtonPerf'];
		autoHideSuboptions.forEach(id => {
			document.getElementById(id).disabled = document.getElementById('autoHideZoneAllPerf').disabled
		});
		if(document.getElementById('autoHideZoneAllPerf').checked) {
			autoHideSuboptions.forEach(id => {
				document.getElementById(id).disabled = document.getElementById('autoHideZoneAllPerf').checked
			});
		}
	},

	resizeOptions: function() {
		window.requestAnimationFrame(() => {
			window.sizeToContent();
			// Linux dialog borders stay draggable unless locked to the content size
			if (!window.matchMedia('(-moz-platform: linux)').matches) return;
			const dialog = document.documentElement;
			const { width, height } = dialog.getBoundingClientRect();
			dialog.style.minWidth = dialog.style.maxWidth = width + 'px';
			dialog.style.minHeight = dialog.style.maxHeight = height + 'px';
		  });
	},

	// Fills title/label/value/text from the data-l10n* attributes in options.xhtml.
	localiseText: function() {
		let bundle;
		try { bundle = Services.strings.createBundle("chrome://roomybookmarkstoolbar/locale/options.properties"); }
		catch (e) { console.log(e); return; }	//no strings: leave the markup alone

		const localise = (key, apply) => {
			try { apply(bundle.GetStringFromName(key)); } catch (e) { console.log(key, e); }
		};
		for (const node of document.querySelectorAll('[data-l10n]')) {
			localise(node.getAttribute('data-l10n'), str => { node.textContent = str; });
		}
		for (const attr of ['title', 'label', 'value']) {
			for (const node of document.querySelectorAll('[data-l10n-' + attr + ']')) {
				localise(node.getAttribute('data-l10n-' + attr), str => {
					node.setAttribute(attr, str);
					if (attr == 'title') document.title = str;
				});
			}
		}
	},

	onLoad: function() {
		this.branch = Services.prefs.getBranch("extensions.roomybookmarkstoolbar.");
		this.localiseText();	//before sizeToContent() in resizeOptions()
		this.showName();
		this.location();
		this.autoHideBar();
		this.topOnPage();
		this.userWidth();
		this.autoHideZone();
		this.resizeOptions();
	},
};

window.addEventListener('load', () => {
	roomybookmarkstoolbarOptions.onLoad();

	const optionsMap = [
		{ id: 'multirowBarPerf', cmd: () => roomybookmarkstoolbarOptions.location() },
		{ id: 'fixedHeightPerf', cmd: () => roomybookmarkstoolbarOptions.location() },
		{ id: 'heightFixPerf', cmd: () => roomybookmarkstoolbarOptions.location() },
		{ id: 'autoHideBarPerf', cmd: () => { roomybookmarkstoolbarOptions.autoHideBar(); roomybookmarkstoolbarOptions.autoHideZone() }},
		{ id: 'autoHideZoneAllPerf', cmd: () => roomybookmarkstoolbarOptions.autoHideZone() },
		{ id: 'hideByDefaultPerf', cmd: () => roomybookmarkstoolbarOptions.autoHideBar() },
		{ id: 'BBonNewTabPerf', cmd: () => roomybookmarkstoolbarOptions.autoHideBar() },
		{ id: 'opacityPerf', cmd: () => roomybookmarkstoolbarOptions.autoHideBar() },
		{ id: 'bookmarksAboveTabPerf', cmd: () => roomybookmarkstoolbarOptions.topOnPage() },
		{ id: 'overPagePerf', cmd: () => roomybookmarkstoolbarOptions.topOnPage() },
		{ id: 'mousehoverPerf', cmd: () => roomybookmarkstoolbarOptions.showName() },
		{ id: 'hideBookmarksNamePerf', cmd: () => roomybookmarkstoolbarOptions.showName() },
		{ id: 'hideFoldersNamesPerf', cmd: () => roomybookmarkstoolbarOptions.showName() },
		{ id: 'hideNoFaviconNamesPerf', cmd: () => roomybookmarkstoolbarOptions.showName() },
		{ id: 'userWidthEnabledPerf', cmd: () => roomybookmarkstoolbarOptions.userWidth() },
		{ id: 'hideBookmarksIconsPerf', cmd: () => roomybookmarkstoolbarOptions.showName() },
		{ id: 'hideFolderIconsPerf', cmd: () => roomybookmarkstoolbarOptions.showName() },
		{ id: 'hideDefaultIconsPerf', cmd: () => roomybookmarkstoolbarOptions.showName() },
	];

	for (const option of optionsMap) {
		document.getElementById(option.id)?.addEventListener('command', option.cmd);
	}
}, { once: true });