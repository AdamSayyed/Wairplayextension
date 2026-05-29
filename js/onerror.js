/* ====================================
   WairPlay Extension — Offscreen Error Interceptor
   ==================================== */

window.onerror = function (message, source, lineno, colno, error) {
  var errInfo = message + " at " + source + ":" + lineno + ":" + colno;
  if (error && error.stack) {
    errInfo += "\nStack: " + error.stack;
  }
  console.error("[Offscreen Error Intercepted]", errInfo);
  chrome.runtime.sendMessage({
    type: "write-log",
    log: "[Offscreen CRITICAL ERROR] " + errInfo
  }).catch(function () {});
  return false;
};

window.onunhandledrejection = function (event) {
  var reason = event.reason;
  var errInfo = "Unhandled Rejection: " + (reason ? (reason.message || reason) : "unknown");
  if (reason && reason.stack) {
    errInfo += "\nStack: " + reason.stack;
  }
  console.error("[Offscreen Rejection Intercepted]", errInfo);
  chrome.runtime.sendMessage({
    type: "write-log",
    log: "[Offscreen CRITICAL REJECTION] " + errInfo
  }).catch(function () {});
};
