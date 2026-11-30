// Chrome opens the side panel in response to the user's extension toolbar click.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(error => {
  console.warn('Could not configure the side panel:', error.name);
});
