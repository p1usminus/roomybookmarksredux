const roomybookmarkstoolbarColor = {
	branch: null,
	onLoad: function() {
		document.getElementById("title").value = window.arguments[0].inn.title;
		document.getElementById("url").value = window.arguments[0].inn.url

		const rbtdatas = {id:window.arguments[0].inn.id,}
		this.db(rbtdatas, 'getData',  function (data) {
			if(data[0]) {
				document.getElementById("colorText").value = data[0];
				document.getElementById("colorTextButton").value = data[0];
			}
			if(data[1]) {
				document.getElementById("colorBac").value = data[1];
				document.getElementById("colorBacButton").value = data[1];
			}
		});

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

	onOk: function() {
		const rbtdata = {id:window.arguments[0].inn.id, textcolor:document.getElementById("colorText").value, backgroundcolor:document.getElementById("colorBac").value};
		if (rbtdata.textcolor && rbtdata.textcolor[0] != '#') { rbtdata.textcolor = '#' + rbtdata.textcolor; }
		if (rbtdata.backgroundcolor && rbtdata.backgroundcolor[0] != '#') { rbtdata.backgroundcolor = '#' + rbtdata.backgroundcolor; }
		if (!this.validateColor(rbtdata.textcolor) || !this.validateColor(rbtdata.backgroundcolor)) {
			Services.prompt.alert(window, 'Roomy Bookmarks Toolbar', 'Please enter a valid HEX color');
			return;
		}
		if ((!rbtdata.textcolor && !rbtdata.backgroundcolor) || (rbtdata.textcolor == '' && rbtdata.backgroundcolor == '')) {
			this.db(rbtdata, 'clearColor', function () {window.close();});
			return;
		}
		this.db(rbtdata, 'saveData',  function () {window.close();});
	},

	deleteDB: function() {
		if (Services.prompt.confirm(window, 'Roomy Bookmarks Toolbar', 'Do you want to delete all changes?')) {
			this.db('', 'deleteDB');
		}
	},

	db: function(data, DBevent, callback) {
		const { FileUtils } = ChromeUtils.importESModule("resource://gre/modules/FileUtils.sys.mjs");

		const file = new FileUtils.File(PathUtils.join(PathUtils.profileDir, "roomybookmarkstoolbar.sqlite"));
		const dbConn = Services.storage.openDatabase(file);
		dbConn.executeSimpleSQL("create table if not exists colors (id TEXT NOT NULL PRIMARY KEY, textcolor TEXT, backgroundcolor TEXT)");

		if (DBevent == 'saveData') {
			const list = [];
			const statement = dbConn.createStatement("SELECT * FROM colors");
			statement.executeAsync({
				handleResult: function(aResultSet) {
							for (let row = aResultSet.getNextRow(); row; row = aResultSet.getNextRow()) {
							if (row.getResultByName("id") == data.id) {
								list.push(row.getResultByName("id"))
							}
						}
				},
				handleCompletion: function(aReason) {
					statement.finalize();
					if (list[0]) {
						const statement = dbConn.createStatement("UPDATE colors set textcolor = :textcolor, backgroundcolor = :backgroundcolor where id = :id");
						statement.params.id = data.id;
						statement.params.textcolor = data.textcolor;
						statement.params.backgroundcolor = data.backgroundcolor;
						statement.executeAsync({
							handleCompletion: function(aReason) {
								statement.finalize();
								if (aReason === Ci.mozIStorageStatementCallback.REASON_FINISHED) {
									Services.prefs.setBoolPref("extensions.roomybookmarkstoolbar.DBcreated", true);
								}
								try { dbConn.asyncClose(); } catch(e) {}
								callback();
							}   
						});
					} else {
						const statement = dbConn.createStatement("INSERT INTO colors VALUES(:id, :textcolor, :backgroundcolor)");
						statement.params.id = data.id;
						statement.params.textcolor = data.textcolor;
						statement.params.backgroundcolor = data.backgroundcolor;
						statement.executeAsync({
							handleCompletion: function(aReason) {
								statement.finalize();
								if (aReason === Ci.mozIStorageStatementCallback.REASON_FINISHED) {
									Services.prefs.setBoolPref("extensions.roomybookmarkstoolbar.DBcreated", true);
								}
								try { dbConn.asyncClose(); } catch(e) {}
								callback();
							}   
						});
					}
				}   
			});
		}

		if (DBevent == 'getData') {
			const list = [];
			const statement = dbConn.createStatement("SELECT * FROM colors");
			statement.executeAsync({
				handleResult: function(aResultSet) {
					const newHistoryString = "";
						for (let row = aResultSet.getNextRow(); row; row = aResultSet.getNextRow()) {
							if (row.getResultByName("id") == data.id) {
								list.push(row.getResultByName("textcolor"))
								list.push(row.getResultByName("backgroundcolor"))
								callback(list)
							}
						}
				},
				handleCompletion: function(aReason) {
					statement.finalize();
					dbConn.asyncClose();
				}   
			});
		}

		if (DBevent == 'clearColor') {
			const statement = dbConn.createStatement("DELETE FROM colors WHERE id = :id");
			statement.params.id = data.id;
			statement.executeAsync({
				handleCompletion: function(aReason) {
					statement.finalize();
					try { dbConn.asyncClose(); } catch(e) {}
					callback();
				}
			});
		}

		if (DBevent == 'deleteDB') {	
				Services.prefs.setBoolPref("extensions.roomybookmarkstoolbar.DBcreated", false);

				const statement = dbConn.createStatement("DELETE FROM colors");
				statement.executeAsync({
					handleCompletion: function(aReason) {
						statement.finalize();
						dbConn.asyncClose();
						window.close();
					}}
				);

			}
	},
};

window.addEventListener('load', _ => {
	roomybookmarkstoolbarColor.onLoad();

	document.getElementById('saveButton').addEventListener('click', () => { roomybookmarkstoolbarColor.onOk(); });
	document.getElementById('clearButton').addEventListener('click', () => { roomybookmarkstoolbarColor.clearColor(); });
	document.getElementById('deleteAllButton').addEventListener('click', () => { roomybookmarkstoolbarColor.deleteDB(); });

	document.getElementById('colorText').addEventListener('input', (e) => { roomybookmarkstoolbarColor.colorChanged(e, 'text'); });
	document.getElementById('colorTextButton').addEventListener('input', (e) => { roomybookmarkstoolbarColor.colorChanged(e, 'text'); });
	document.getElementById('colorBac').addEventListener('input', (e) => { roomybookmarkstoolbarColor.colorChanged(e, 'background'); });
	document.getElementById('colorBacButton').addEventListener('input', (e) => { roomybookmarkstoolbarColor.colorChanged(e, 'background'); });
}, { once: true });