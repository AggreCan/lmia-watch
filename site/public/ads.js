/* The reader's choice about personalized ads, on pages that carry Google's
   ads (src/ads.ts). The layout loads this file before Google's ad script,
   which is async, so the choice is in place before the first ad request.

   The choice is kept in this browser's localStorage under "ads-personal"
   ("yes" or "no") and never leaves the browser. Without a saved choice,
   personalization is off when the browser sends Global Privacy Control or the
   page was rendered for a visitor in Quebec (data-ad-consent="ask" on the
   root element), and on otherwise. A changed choice applies from the next
   page: the ads on this one were already requested.

   The page supplies every string: the Quebec notice (#ad-consent) and the
   control on the privacy page (#ad-choices-control) are rendered hidden with
   both of their states, and this script only shows, hides and stores. */
(function () {
  "use strict";
  var KEY = "ads-personal";
  var root = document.documentElement;
  var askFirst = root.getAttribute("data-ad-consent") === "ask";
  var gpc = navigator.globalPrivacyControl === true;

  function saved() {
    try {
      var v = window.localStorage.getItem(KEY);
      return v === "yes" || v === "no" ? v : null;
    } catch (e) {
      return null;
    }
  }
  function save(v) {
    try { window.localStorage.setItem(KEY, v); } catch (e) {}
  }
  function personal(choice) {
    return choice ? choice === "yes" : !(gpc || askFirst);
  }

  var choice = saved();
  var queue = (window.adsbygoogle = window.adsbygoogle || []);
  if (!personal(choice)) queue.requestNonPersonalizedAds = 1;

  function show() {
    var on = personal(choice);
    var bar = document.getElementById("ad-consent");
    if (bar) bar.hidden = choice !== null;
    var control = document.getElementById("ad-choices-control");
    if (!control) return;
    control.hidden = false;
    var states = control.querySelectorAll("[data-ad-state]");
    for (var i = 0; i < states.length; i++) {
      states[i].hidden = states[i].getAttribute("data-ad-state") !== (on ? "on" : "off");
    }
    var buttons = control.querySelectorAll("[data-ad-choice]");
    for (var j = 0; j < buttons.length; j++) {
      buttons[j].disabled = buttons[j].getAttribute("data-ad-choice") === (on ? "yes" : "no");
    }
    var note = control.querySelector("[data-ad-gpc]");
    if (note) note.hidden = !(gpc && choice === null);
  }

  function ready() {
    // Ask Google to fill each ad unit on the page once (the layout's optional
    // unit). The unit is shown first: Google sizes an ad from its width.
    var units = document.querySelectorAll("ins.adsbygoogle:not([data-adsbygoogle-status])");
    for (var i = 0; i < units.length; i++) {
      if (units[i].parentNode && units[i].parentNode.classList) units[i].parentNode.classList.add("on");
      queue.push({});
    }
    show();
    document.addEventListener("click", function (event) {
      var target = event.target;
      var button = target && target.closest ? target.closest("[data-ad-choice]") : null;
      if (!button) return;
      var v = button.getAttribute("data-ad-choice");
      if (v !== "yes" && v !== "no") return;
      choice = v;
      save(v);
      show();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
  else ready();
})();
