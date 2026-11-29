chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.url || new URL(tab.url).origin !== "https://chat.zalo.me") {
    await chrome.tabs.create({ url: "https://chat.zalo.me/" });
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["members.js"]
    });
    await chrome.action.setBadgeText({ tabId: tab.id, text: "" });
  } catch {
    await chrome.action.setBadgeText({ tabId: tab.id, text: "!" });
    await chrome.action.setTitle({
      tabId: tab.id,
      title: "Tải lại tab Zalo Web rồi bấm tiện ích một lần nữa"
    });
  }
});
