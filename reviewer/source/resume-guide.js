  async function resumeFromQuestion() {
    const entry = sessionStorage.getItem("wsg-guide-entry");
    sessionStorage.removeItem("wsg-guide-entry");
    if (!entry) return;
    const previous = JSON.parse(entry);
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    const age = Date.now() - previous.time;
    if (tab?.id === previous.id && tab.url === previous.url && age >= 0 && age < 8000) await startHelp();
  }
  void resumeFromQuestion().catch(() => {});
