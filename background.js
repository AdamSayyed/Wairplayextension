/* ====================================
   WairPlay Extension — Background Service Worker
   ==================================== */

(function() {
  var originalLog = console.log;
  var originalError = console.error;
  var originalWarn = console.warn;

  function saveLog(prefix, args) {
    var msg = Array.from(args).map(function(arg) {
      return typeof arg === 'object' ? JSON.stringify(arg) : arg;
    }).join(' ');
    
    var timestamp = new Date().toISOString().substring(11, 19);
    var logLine = "[" + prefix + " " + timestamp + "] " + msg;
    
    chrome.storage.local.get("debug_logs", function (res) {
      var logs = res.debug_logs || [];
      logs.push(logLine);
      if (logs.length > 200) {
        logs.shift();
      }
      chrome.storage.local.set({ debug_logs: logs });
    });
  }

  console.log = function() {
    originalLog.apply(console, arguments);
    saveLog("BgLog", arguments);
  };

  console.error = function() {
    originalError.apply(console, arguments);
    saveLog("BgErr", arguments);
  };

  console.warn = function() {
    originalWarn.apply(console, arguments);
    saveLog("BgWarn", arguments);
  };
})();

var OFFSCREEN_DOCUMENT_PATH = "offscreen.html";

// Keep track of active notifications to know which request they correspond to
var activeNotifications = {};

// Open the offscreen document
// Open the offscreen document
async function setupOffscreen() {
  try {
    var contexts = [];
    if (chrome.runtime.getContexts) {
      contexts = await chrome.runtime.getContexts({
        contextTypes: ["OFFSCREEN_DOCUMENT"]
      });
    }
    if (contexts.length > 0) {
      return;
    }
  } catch (e) {
    console.warn("[Background] getContexts failed or not supported:", e);
  }

  // Create offscreen document
  try {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_DOCUMENT_PATH,
      reasons: ["WEB_RTC", "BLOBS"],
      justification: "Running Socket.IO and WebRTC for persistent peer-to-peer file transfer"
    });
    console.log("[Background] Offscreen document created successfully");
  } catch (err) {
    if (err.message && err.message.includes("Only a single offscreen document may be created")) {
      console.log("[Background] Offscreen document already exists");
    } else {
      console.error("[Background] Failed to create offscreen document:", err);
    }
  }
}

// Open offscreen doc on startup and install
chrome.runtime.onStartup.addListener(function () {
  chrome.storage.local.set({ debug_logs: ["[BgLog] Extension started (onStartup)"] });
  setupOffscreen();
});
chrome.runtime.onInstalled.addListener(function () {
  chrome.storage.local.set({ debug_logs: ["[BgLog] Extension reloaded/installed (onInstalled)"] });
  setupOffscreen();
});

// Re-open offscreen document when popup or background needs it
chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (message.type === "init-offscreen") {
    setupOffscreen().finally(function () {
      sendResponse({ status: "ok" });
    });
    return true; // Keep channel open for async response
  }

  if (message.type === "storage-get") {
    chrome.storage.local.get(message.keys, function(res) {
      sendResponse(res || {});
    });
    return true;
  }

  if (message.type === "storage-set") {
    chrome.storage.local.set(message.data, function() {
      sendResponse({ status: "ok" });
    });
    return true;
  }

  if (message.type === "write-log") {
    console.error(message.log);
    chrome.storage.local.get("debug_logs", function(res) {
      var logs = res.debug_logs || [];
      logs.push(message.log);
      if (logs.length > 200) logs.shift();
      chrome.storage.local.set({ debug_logs: logs });
    });
    return false;
  }

  if (message.type === "show-request-notification") {
    var notificationId = "req-" + Date.now();
    activeNotifications[notificationId] = {
      senderId: message.senderId,
      senderName: message.senderName,
      files: message.files
    };

    var fileListText = message.files.map(function (f) {
      return f.name + " (" + formatSize(f.size) + ")";
    }).join(", ");

    chrome.notifications.create(notificationId, {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: "WairPlay P2P: Incoming Files",
      message: (message.senderName || "A device") + " wants to send: " + fileListText,
      buttons: [
        { title: "Accept" },
        { title: "Decline" }
      ],
      requireInteraction: true
    });
  }
});

// Handle notification button clicks (Accept / Decline)
chrome.notifications.onButtonClicked.addListener(function (notificationId, buttonIndex) {
  var req = activeNotifications[notificationId];
  if (!req) return;

  if (buttonIndex === 0) {
    // Accept
    console.log("[Background] User accepted transfer from:", req.senderName);
    chrome.runtime.sendMessage({
      type: "notification-response",
      action: "accept",
      senderId: req.senderId,
      files: req.files
    });
  } else {
    // Decline
    console.log("[Background] User declined transfer from:", req.senderName);
    chrome.runtime.sendMessage({
      type: "notification-response",
      action: "decline",
      senderId: req.senderId
    });
  }

  chrome.notifications.clear(notificationId);
  delete activeNotifications[notificationId];
});

// Format helper
function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + " MB";
  return (bytes / 1073741824).toFixed(2) + " GB";
}
