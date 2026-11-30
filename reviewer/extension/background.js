chrome.action.onClicked.addListener(tab => {
  // The toolbar gesture grants activeTab even when the panel is already open.
  chrome.sidePanel.open({windowId:tab.windowId}).then(() =>
    chrome.runtime.sendMessage({kind:'wsg:refresh-guide',windowId:tab.windowId})
  ).catch(() => {});
});
