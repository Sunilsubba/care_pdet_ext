/**
 * Simulated SPA route switcher for previewing the encounter-only floating
 * round button without adding host permissions or connecting to TeleICU.
 */
(function initDemoPreview() {
  "use strict";

  const VIEWS = Object.freeze({
    "#/overview": {
      title: "Overview",
      description:
        "General workspace screen. The floating round button stays hidden here.",
      isEncounter: false,
    },
    "#/patients": {
      title: "Patients",
      description:
        "Patient directory placeholder (no real data). The floating round button stays hidden here.",
      isEncounter: false,
    },
    "#/encounter/demo-001": {
      title: "Encounter (synthetic demo)",
      description:
        "Simulated encounter route. Look at the bottom-right corner — the round emerald button pops up and opens the side panel workspace on click.",
      isEncounter: true,
    },
  });

  const tabs = Array.from(document.querySelectorAll(".preview-tab"));
  const titleEl = document.getElementById("section-title");
  const descEl = document.getElementById("section-description");
  const routeEl = document.getElementById("route-text");
  const pillEl = document.getElementById("button-state-pill");

  function renderRoute() {
    const hash = window.location.hash || "#/overview";
    const view = VIEWS[hash] || VIEWS["#/overview"];
    const activeRoute = VIEWS[hash] ? hash : "#/overview";

    titleEl.textContent = view.title;
    descEl.textContent = view.description;
    routeEl.textContent = activeRoute;

    pillEl.dataset.active = String(view.isEncounter);
    pillEl.textContent = view.isEncounter
      ? "Button visible"
      : "Button hidden";

    tabs.forEach((tab) => {
      if (tab.dataset.route === activeRoute) {
        tab.setAttribute("aria-current", "page");
      } else {
        tab.removeAttribute("aria-current");
      }
    });
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetRoute = tab.dataset.route;
      if (targetRoute && window.location.hash !== targetRoute) {
        window.location.hash = targetRoute;
      } else {
        renderRoute();
      }
    });
  });

  window.addEventListener("hashchange", renderRoute);
  if (!window.location.hash) {
    window.history.replaceState(null, "", "#/overview");
  }
  renderRoute();
})();
