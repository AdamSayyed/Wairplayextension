/* ====================================
   WairPlay Extension — Popup Controller
   Handles UI rendering and message passing to Offscreen document.
   ==================================== */

(function () {
  "use strict";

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
      saveLog("PopLog", arguments);
    };

    console.error = function() {
      originalError.apply(console, arguments);
      saveLog("PopErr", arguments);
    };

    console.warn = function() {
      originalWarn.apply(console, arguments);
      saveLog("PopWarn", arguments);
    };
  })();

  window.onerror = function (message, source, lineno, colno, error) {
    var errInfo = message + " at " + source + ":" + lineno + ":" + colno;
    if (error && error.stack) {
      errInfo += "\nStack: " + error.stack;
    }
    console.error("[Popup Error Intercepted]", errInfo);
    logDebug("[Popup CRITICAL ERROR] " + errInfo);
    return false;
  };

  window.onunhandledrejection = function (event) {
    var reason = event.reason;
    var errInfo = "Unhandled Rejection: " + (reason ? (reason.message || reason) : "unknown");
    if (reason && reason.stack) {
      errInfo += "\nStack: " + reason.stack;
    }
    console.error("[Popup Rejection Intercepted]", errInfo);
    logDebug("[Popup CRITICAL REJECTION] " + errInfo);
  };

  // DOM Elements
  var myDeviceBadge = document.getElementById("myDeviceBadge");
  var myDeviceNameText = document.getElementById("myDeviceName");
  var myDeviceInput = document.getElementById("myDeviceInput");
  var statusBadge = document.getElementById("statusBadge");
  var statusText = document.getElementById("statusText");
  var offlineCard = document.getElementById("offlineCard");
  var discoveryCard = document.getElementById("discoveryCard");
  var deviceList = document.getElementById("deviceList");
  var emptyDevices = document.getElementById("emptyDevices");
  var transferCard = document.getElementById("transferCard");
  var txFileIcon = document.getElementById("txFileIcon");
  var txFileName = document.getElementById("txFileName");
  var txFileSize = document.getElementById("txFileSize");
  var txProgress = document.getElementById("txProgress");
  var txPercent = document.getElementById("txPercent");
  var btnCancel = document.getElementById("btnCancel");
  var historyList = document.getElementById("historyList");
  var emptyHistory = document.getElementById("emptyHistory");
  var fileInput = document.getElementById("fileInput");

  // Settings Panel DOM Elements
  var settingsBtn = document.getElementById("settingsBtn");
  var settingsPanel = document.getElementById("settingsPanel");
  var closeSettingsBtn = document.getElementById("closeSettingsBtn");
  var serverUrlInput = document.getElementById("serverUrlInput");
  var deviceNameInput = document.getElementById("deviceNameInput");
  var saveSettingsBtn = document.getElementById("saveSettingsBtn");

  // Selected files for sending
  var selectedFiles = null;
  var targetSocketId = null;
  var debugInterval = null;

  // Initialize
  init();

  function init() {
    // 1. Tell background script to verify/start offscreen document
    chrome.runtime.sendMessage({ type: "init-offscreen" }, function () {
      // 2. Query initial state from offscreen document
      queryState();
    });

    // 3. Setup message listener for live state updates from offscreen document
    chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
      if (message.type === "state-update") {
        renderState(message.state);
      }

      if (message.type === "request-file-buffers") {
        if (!selectedFiles || selectedFiles.length === 0) {
          sendResponse({ buffers: [], blobUrls: [] });
          return;
        }

        // Generate Blob URLs for the selected files to avoid large IPC transfers
        var urls = selectedFiles.map(function (file) {
          return URL.createObjectURL(file);
        });

        sendResponse({ blobUrls: urls });

        return true; // Keep channel open for async response
      }
    });

    setupRenameHandlers();
    setupFileInputHandler();
    setupDebugLoggerToggle();
    setupSettingsHandlers();
    checkWairPlayTabs();

    btnCancel.addEventListener("click", function () {
      chrome.runtime.sendMessage({ type: "cancel-transfer" });
    });
  }

  function queryState() {
    chrome.runtime.sendMessage({ type: "query-state" }, function (state) {
      if (chrome.runtime.lastError || !state) {
        // Offscreen document might still be loading, retry in 200ms
        setTimeout(queryState, 200);
      } else {
        renderState(state);
      }
    });
  }

  /* ====================================
     UI RENDERING
     ==================================== */

  function renderState(state) {
    // Check tabs safely
    try {
      checkWairPlayTabs();
    } catch (e) {
      console.error("Tab check failed:", e);
    }

    // Render My Device Name
    if (document.activeElement !== myDeviceInput) {
      myDeviceNameText.textContent = state.myDevice.name;
    }

    // Render Connection status
    setStatus(state.status, state.statusText);

    if (state.status === "error") {
      offlineCard.classList.remove("hidden");
      discoveryCard.classList.add("hidden");
      transferCard.classList.add("hidden");
    } else {
      offlineCard.classList.add("hidden");
      discoveryCard.classList.remove("hidden");

      // Render Active Transfer
      if (state.activeTransfer) {
        transferCard.classList.remove("hidden");
        txFileName.textContent = state.activeTransfer.name;
        txFileSize.textContent = formatSize(state.activeTransfer.size);
        txFileIcon.textContent = state.activeTransfer.direction === "send" ? "📤" : "📥";
        txProgress.style.width = state.activeTransfer.percent + "%";
        txPercent.textContent = state.activeTransfer.percent + "%";
      } else {
        transferCard.classList.add("hidden");
      }

      // Render Devices List
      renderDevices(state.nearbyDevices);
    }

    // Render History
    renderHistory(state.history);
  }

  function setStatus(type, text) {
    statusBadge.className = "status-badge status-badge--" + type;
    statusText.textContent = text;
  }

  function renderDevices(devices) {
    deviceList.innerHTML = "";

    if (!devices || devices.length === 0) {
      var empty = document.createElement("div");
      empty.className = "empty-devices";
      empty.innerHTML = "Scanning for other devices on the same public network...<br><br>Open <strong>WairPlay</strong> on another device.";
      deviceList.appendChild(empty);
      return;
    }

    devices.forEach(function (device) {
      var item = document.createElement("div");
      item.className = "device-item";
      item.innerHTML =
        '<div class="device-icon">' + getDeviceEmoji(device.deviceType) + '</div>' +
        '<div class="device-info">' +
          '<div class="device-name">' + escapeHtml(device.deviceName) + '</div>' +
          '<div class="device-action-hint">Click to send files</div>' +
        '</div>';

      item.addEventListener("click", function () {
        initiateSend(device.socketId);
      });

      deviceList.appendChild(item);
    });
  }

  function renderHistory(history) {
    historyList.innerHTML = "";

    if (!history || history.length === 0) {
      var empty = document.createElement("li");
      empty.className = "empty-history";
      empty.textContent = "No files transferred yet";
      historyList.appendChild(empty);
      return;
    }

    history.forEach(function (item) {
      var li = document.createElement("li");
      li.className = "history-item";
      li.innerHTML =
        '<span class="hi-icon">' + (item.direction === "send" ? "📤" : "📥") + '</span>' +
        '<span class="hi-name" title="' + escapeHtml(item.name) + '">' + escapeHtml(item.name) + '</span>' +
        '<span class="hi-size">' + formatSize(item.size) + '</span>';
      historyList.appendChild(li);
    });
  }

  /* ====================================
     RENAME HANDLERS
     ==================================== */

  function setupRenameHandlers() {
    myDeviceBadge.addEventListener("click", function () {
      if (myDeviceInput.style.display === "block") return;
      myDeviceNameText.style.display = "none";
      myDeviceInput.style.display = "block";
      myDeviceInput.value = myDeviceNameText.textContent;
      myDeviceInput.focus();
      myDeviceInput.select();
    });

    myDeviceInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        saveName();
      } else if (e.key === "Escape") {
        cancelRename();
      }
    });

    myDeviceInput.addEventListener("blur", saveName);
  }

  function saveName() {
    var newName = myDeviceInput.value.trim();
    if (newName.length > 0) {
      chrome.runtime.sendMessage({
        type: "rename-device",
        name: newName
      });
      myDeviceNameText.textContent = newName;
    }
    cancelRename();
  }

  function cancelRename() {
    myDeviceInput.style.display = "none";
    myDeviceNameText.style.display = "inline";
  }

  /* ====================================
     FILE PICKER & SEND HANDLERS
     ==================================== */

  function initiateSend(socketId) {
    targetSocketId = socketId;
    fileInput.value = "";
    fileInput.click();
  }

  function setupFileInputHandler() {
    fileInput.addEventListener("change", function () {
      if (!fileInput.files || fileInput.files.length === 0) return;
      if (!targetSocketId) return;

      selectedFiles = Array.from(fileInput.files);

      var fileMeta = selectedFiles.map(function (f) {
        return { name: f.name, size: f.size, type: f.type };
      });

      chrome.runtime.sendMessage({
        type: "send-files-request",
        targetSocketId: targetSocketId,
        files: fileMeta
      });
    });
  }

  /* ====================================
     HELPERS
     ==================================== */

  function getDeviceEmoji(type) {
    switch (type) {
      case "mobile":
      case "iphone":
      case "ipad":
      case "android-phone":
      case "android-tablet":
        return "📱";
      case "desktop":
      case "mac":
      case "windows":
      case "linux":
        return "💻";
      default:
        return "🖥️";
    }
  }

  function formatSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + " MB";
    return (bytes / 1073741824).toFixed(2) + " GB";
  }

  function checkWairPlayTabs() {
    try {
      if (!chrome.tabs || !chrome.tabs.query) return;
      chrome.tabs.query({}, function (tabs) {
        if (chrome.runtime.lastError || !tabs) return;
        var wairplayTabOpen = false;
        var currentServerUrl = serverUrlInput.value || "https://wairplay.onrender.com";
        
        var serverHost = "";
        try {
          serverHost = new URL(currentServerUrl).host;
        } catch (e) {}

        tabs.forEach(function (tab) {
          if (!tab.url) return;
          try {
            var tabUrl = new URL(tab.url);
            if (tabUrl.host === serverHost && !tab.url.startsWith("chrome-extension://")) {
              wairplayTabOpen = true;
            }
          } catch (e) {}
        });

        var tabBanner = document.getElementById("tabWarningBanner");
        if (tabBanner) {
          if (wairplayTabOpen) {
            tabBanner.classList.remove("hidden");
          } else {
            tabBanner.classList.add("hidden");
          }
        }
      });
    } catch (e) {
      console.error("Error in checkWairPlayTabs:", e);
    }
  }

  function setupSettingsHandlers() {
    // Load current server URL from storage
    chrome.storage.local.get("serverUrl", function (res) {
      if (res && res.serverUrl) {
        if (res.serverUrl === "http://localhost:3000") {
          serverUrlInput.value = "https://wairplay.onrender.com";
          chrome.storage.local.set({ serverUrl: "https://wairplay.onrender.com" });
        } else {
          serverUrlInput.value = res.serverUrl;
        }
      } else {
        serverUrlInput.value = "https://wairplay.onrender.com";
      }
    });

    // Toggle Settings Panel
    settingsBtn.addEventListener("click", function () {
      deviceNameInput.value = myDeviceNameText.textContent;
      settingsPanel.classList.toggle("hidden");
    });

    closeSettingsBtn.addEventListener("click", function () {
      settingsPanel.classList.add("hidden");
    });

    // Save Settings
    saveSettingsBtn.addEventListener("click", function () {
      var url = serverUrlInput.value.trim();
      var name = deviceNameInput.value.trim();
      
      // Update Server URL
      if (url) {
        chrome.storage.local.set({ serverUrl: url });
        chrome.runtime.sendMessage({ type: "update-server-url", url: url });
      }

      // Update Device Name
      if (name) {
        chrome.runtime.sendMessage({ type: "rename-device", name: name });
        myDeviceNameText.textContent = name;
      }

      settingsPanel.classList.add("hidden");
    });
  }

  function setupDebugLoggerToggle() {
    var footer = document.querySelector(".footer");
    footer.style.cursor = "pointer";
    footer.title = "Double-click to view debug logs";

    footer.addEventListener("dblclick", function () {
      var container = document.getElementById("debugLogsContainer");
      var isHidden = container.classList.toggle("hidden");

      if (!isHidden) {
        renderDebugLogs();
        debugInterval = setInterval(renderDebugLogs, 1000);
      } else {
        if (debugInterval) {
          clearInterval(debugInterval);
          debugInterval = null;
        }
      }
    });
  }

  function renderDebugLogs() {
    chrome.storage.local.get("debug_logs", function (res) {
      var list = document.getElementById("debugLogsList");
      if (res.debug_logs && res.debug_logs.length > 0) {
        list.textContent = res.debug_logs.join("\n");
        var container = document.getElementById("debugLogsContainer");
        container.scrollTop = container.scrollHeight;
      } else {
        list.textContent = "No logs recorded yet.";
      }
    });
  }

  function escapeHtml(str) {
    var div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  function logDebug(msg) {
    var timestamp = new Date().toISOString().substring(11, 19);
    var logLine = "[Popup " + timestamp + "] " + msg;
    console.log(logLine);
    chrome.storage.local.get("debug_logs", function (res) {
      var logs = res.debug_logs || [];
      logs.push(logLine);
      if (logs.length > 200) {
        logs.shift();
      }
      chrome.storage.local.set({ debug_logs: logs });
    });
  }

})();
