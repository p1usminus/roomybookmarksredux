// Runs in a window still running a pre-restartless overlay (<= 1.10.0): its widget button was
// recreated on upgrade, so re-bind its listeners to the new node.
if (typeof roomybookmarkstoolbar == 'object') {
	roomybookmarkstoolbar.autoHideBookmarksBar?.();
}
