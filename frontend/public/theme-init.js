/* SafePlate: apply the saved Light / Dark / System preference before first paint (no flash of the wrong
   theme). External file so a strict CSP (script-src 'self') allows it. The preference lives in localStorage
   ("safeplate-prefs"); it is a display setting only. The /fx lab sets its own theme, so it is skipped there. */
(function () {
  try {
    if (location.pathname.indexOf("/fx") === 0) return;
    var pref = JSON.parse(localStorage.getItem("safeplate-prefs") || "{}");
    var theme = pref.theme === "dark" || pref.theme === "light" ? pref.theme : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", theme);
    if (pref.reduceMotion) document.documentElement.setAttribute("data-rm", "1");
  } catch (e) {
    /* storage blocked: light default */
  }
})();
