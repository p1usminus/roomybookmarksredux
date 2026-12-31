const roomybookmarkstoolbarColor = {
	branch: null,
	colorsPath: PathUtils.join(PathUtils.profileDir, "roomybookmarkstoolbar.json"),
	bundle: null,

	getString: function(key, fallback) {
		try { return this.bundle.GetStringFromName(key) || fallback; }
		catch (e) { console.log(e); return fallback; }
	},

	// Fills title/label/value/text from the data-l10n* attributes in colorMenu.xhtml.
	localiseText: function() {
		try { this.bundle = Services.strings.createBundle("chrome://roomybookmarkstoolbar/locale/colorMenu.properties"); }
		catch (e) { console.log(e); return; }	//no strings: leave the markup alone

		const localise = (key, apply) => {
			try { apply(this.bundle.GetStringFromName(key)); } catch (e) { console.log(key, e); }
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

	readColors: async function() {
		try { return await IOUtils.readJSON(this.colorsPath); } catch (e) { return {}; }
	},

	writeColors: async function(colors) {
		if (Object.keys(colors).length) await IOUtils.writeJSON(this.colorsPath, colors, { tmpPath: this.colorsPath + ".tmp" });
		else await IOUtils.remove(this.colorsPath, { ignoreAbsent: true });
	},

	onLoad: async function() {
		this.localiseText();	//before sizeToContent()
		window.requestAnimationFrame(() => { window.sizeToContent(); });

		document.getElementById("title").value = window.arguments[0].inn.title;
		document.getElementById("url").value = window.arguments[0].inn.url

		const color = (await this.readColors())[window.arguments[0].inn.id];
		if (color?.textcolor) {
			document.getElementById("colorText").value = color.textcolor;
			document.getElementById("colorTextButton").value = color.textcolor;
		}
		if (color?.backgroundcolor) {
			document.getElementById("colorBac").value = color.backgroundcolor;
			document.getElementById("colorBacButton").value = color.backgroundcolor;
		}
	},

	colorChanged: function(event, object) {
		if(event.target.type=="text") {
			if(this.validateColor(event.target.value)) {
				const hex = event.target.value && event.target.value[0] != '#' ? '#' + event.target.value : event.target.value;
				if(object == 'text') {
					document.getElementById("colorTextButton").value = hex;
				}
				if(object == 'background') {document.getElementById("colorBacButton").value = hex;}
			}
	}
		if(event.target.type=="color") {
			if(object == 'text') {document.getElementById("colorText").value = event.target.value;}
			if(object == 'background') {document.getElementById("colorBac").value = event.target.value;}
		}
	},

	validateColor: function(colorStr) {
		return colorStr.match(/^#?[a-f0-9]{6}$/i) !== null || colorStr == '';
	},

	clearColor: function() {
		document.getElementById("colorText").value = '';
		document.getElementById("colorBac").value = '';
	},

	onOk: async function() {
		const rbtdata = {id:window.arguments[0].inn.id, textcolor:document.getElementById("colorText").value, backgroundcolor:document.getElementById("colorBac").value};
		if (rbtdata.textcolor && rbtdata.textcolor[0] != '#') { rbtdata.textcolor = '#' + rbtdata.textcolor; }
		if (rbtdata.backgroundcolor && rbtdata.backgroundcolor[0] != '#') { rbtdata.backgroundcolor = '#' + rbtdata.backgroundcolor; }
		if (!this.validateColor(rbtdata.textcolor) || !this.validateColor(rbtdata.backgroundcolor)) {
			Services.prompt.alert(window, 'Roomy Bookmarks Toolbar', this.getString('roomybookmarkstoolbar.colorMenu.invalidHex.alert', 'Please enter a valid HEX color'));
			return;
		}
		const colors = await this.readColors();
		if (!rbtdata.textcolor && !rbtdata.backgroundcolor) {
			delete colors[rbtdata.id];
		} else {
			colors[rbtdata.id] = { textcolor: rbtdata.textcolor, backgroundcolor: rbtdata.backgroundcolor };
		}
		await this.writeColors(colors);
		window.close();
	},

	deleteAll: async function() {
		if (Services.prompt.confirm(window, 'Roomy Bookmarks Toolbar', this.getString('roomybookmarkstoolbar.colorMenu.deleteAll.confirm', 'Do you want to delete all changes?'))) {
			await this.writeColors({});
			window.close();
		}
	},
};

window.addEventListener('load', _ => {
	roomybookmarkstoolbarColor.onLoad();

	document.getElementById('saveButton').addEventListener('click', () => { roomybookmarkstoolbarColor.onOk(); });
	document.getElementById('clearButton').addEventListener('click', () => { roomybookmarkstoolbarColor.clearColor(); });
	document.getElementById('deleteAllButton').addEventListener('click', () => { roomybookmarkstoolbarColor.deleteAll(); });

	document.getElementById('colorText').addEventListener('input', (e) => { roomybookmarkstoolbarColor.colorChanged(e, 'text'); });
	document.getElementById('colorTextButton').addEventListener('input', (e) => { roomybookmarkstoolbarColor.colorChanged(e, 'text'); });
	document.getElementById('colorBac').addEventListener('input', (e) => { roomybookmarkstoolbarColor.colorChanged(e, 'background'); });
	document.getElementById('colorBacButton').addEventListener('input', (e) => { roomybookmarkstoolbarColor.colorChanged(e, 'background'); });
}, { once: true });