// Shared bits for the planner mockups: the left rail, the Projects panel and the week calendar.
const I = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  pri: '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/>',
  work: '<path d="M4 7h16v13H4z"/><path d="M9 7V4h6v3"/>',
  agents: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-4 4-6 7-6s6 2 7 6"/>',
  trading: '<path d="M4 19l5-6 4 3 7-9"/>',
  notes: '<circle cx="6" cy="7" r="2.2"/><circle cx="18" cy="6" r="2.2"/><circle cx="12" cy="17" r="2.2"/><path d="M8 8l3 7M16.5 7.8L13 15M8.2 7h7.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
};
const svg = (k, s) => `<svg viewBox="0 0 24 24"${s ? ` style="width:${s}px;height:${s}px"` : ""}>${I[k]}</svg>`;

function rail(on, notesLive) {
  const b = (k, title, later) => `<div class="rb${on === k ? " on" : ""}${later ? " later" : ""}" title="${title}">${svg(k)}</div>`;
  return b("home", "Home") + b("cal", "Calendar") + b("pri", "Priorities") + b("work", "Projects") +
    b("agents", "Agents, round 2", true) + b("trading", "Trading, round 3", true) + b("notes", "Notes, later", !notesLive) +
    `<div class="plus">${svg("plus")}</div>` + b("gear", "Settings");
}

function projectsPanel(on) {
  const r = (k, label, lead, n) => `<div class="row${on === k ? " on" : ""}"><span class="ic">${lead}</span>${label}${n ?? ""}</div>`;
  const dot = (c) => `<span class="dot" style="background:${c}"></span>`;
  const n = (x) => `<span class="n">${x}</span>`;
  return `<h2 class="disp">Projects</h2>
  <div class="sec">${svg("down")}Clients<span class="add">+</span></div>
  ${r("kash", "Kash Motors", svg("down", 13), n(14))}
  <div class="tree">
    ${r("kweb", "Website, office, booking", dot("var(--kash)"), n(14))}
    ${r("ksoc", "Social media", dot("#c98219"), '<span class="newtag">new</span>')}
  </div>
  <div class="sec">${svg("down")}Personal projects<span class="add">+</span></div>
  ${r("aw", "AdventureWorks", dot("var(--aw)"), n(27))}
  ${r("ms", "Merseyside crime", dot("var(--ms)"), n(26))}
  <div class="sec">${svg("down")}Tags</div>
  ${r("tp", "portfolio", '<span class="hash">#</span>', n(53))}
  ${r("ti", "interview", '<span class="hash">#</span>', n(3))}`;
}

document.querySelectorAll("nav.rail").forEach((n) => (n.innerHTML = rail(n.dataset.on, n.dataset.notes === "live")));
document.querySelectorAll("aside.side[data-panel=projects]").forEach((a) => (a.innerHTML = projectsPanel(a.dataset.on)));

// Week calendar: Mon 23 to Sun 29 Nov, Tuesday is today, now 16:35.
const body = document.getElementById("calbody");
if (body) {
  const days = [["Mon", 23], ["Tue", 24], ["Wed", 25], ["Thu", 26], ["Fri", 27], ["Sat", 28], ["Sun", 29]];
  const TODAY = 1, START = 7, END = 23, H = 44, NOW = 16 + 35 / 60;
  const C = { t: "#2f5bd8", p: "#2f8a57", tr: "#c98219", c: "#7a4fc9", h: "#c8442f" };
  const ev = {
    0: [[8, .17, "Morning check", C.p], [8.5, 1, "Job applications", C.c], [10, 1.5, "Nestor / Kash", C.t], [12.67, 1.5, "Gym A", C.h], [14.75, 1.5, "Travinyx: post, 6 contacts", C.t], [16.5, .75, "Trading: gold notes", C.tr], [19, .75, "Dinner", C.p], [20, .5, "Reading", C.h]],
    1: [[8, .17, "Morning check", C.p], [8.5, 1, "Job applications", C.c], [10, 1.5, "Nestor / Kash", C.t], [12.67, 1.67, "Padel", C.h], [14.75, 1.5, "Travinyx: post, 6 contacts, build", C.t], [16.5, .75, "Trading: gold notes, then 45 min", C.tr], [17.5, 1.25, "Gym C: chest and back", C.h], [19, .75, "Dinner", C.p], [20, .5, "Reading: 10 pages", C.h], [20.5, 2, "Free gap", null], [22.5, .25, "Night check", C.p]],
    2: [[8, .17, "Morning check", C.p], [9.83, 1.33, "Boxing", C.h], [11.5, 1, "Job applications", C.c], [13.75, 1.5, "Nestor / Kash", C.t], [15.5, .75, "Trading: gold notes", C.tr], [16.5, 1, "Brisk walk", C.h], [17.5, 1.5, "Travinyx: post, 6 contacts", C.t], [19, .75, "Dinner", C.p], [20, .5, "Reading", C.h]],
    3: [[8, .17, "Morning check", C.p], [8.5, 1, "Job applications", C.c], [10, 1.5, "Nestor / Kash", C.t], [12.67, 1.5, "Football", C.h], [14.75, 1.5, "Travinyx", C.t], [16.5, .75, "Trading", C.tr], [19, .75, "Dinner", C.p], [20, .5, "Reading", C.h]],
    4: [[8, .17, "Morning check", C.p], [8.5, 1, "Job applications", C.c], [10, 1.5, "Nestor / Kash", C.t], [14.75, 1.5, "Travinyx", C.t], [16.5, .75, "Trading", C.tr], [17.5, 1.25, "Gym D", C.h], [19, .75, "Dinner", C.p], [20, .5, "Reading", C.h]],
    5: [[9.5, .5, "Breakfast", C.p], [11, 1.5, "Skipping + walk", C.h], [13, .5, "Lunch", C.p], [15, 2, "AdventureWorks", C.c], [19, .75, "Dinner", C.p], [20, .5, "Reading", C.h]],
    6: [[9.5, .5, "Breakfast", C.p], [11, 1, "Skipping", C.h], [13, .5, "Lunch", C.p], [17, 1, "75 Hard week review", C.h], [19, .75, "Dinner", C.p], [20, .5, "Reading", C.h]],
  };
  document.getElementById("heads").innerHTML = "<div></div>" + days.map((d, i) => `<div class="${i === TODAY ? "today" : ""}"><span>${d[0]}</span><b>${d[1]}</b></div>`).join("");
  let hrs = '<div class="hours">';
  for (let h = START; h < END; h++) hrs += `<div>${String(h).padStart(2, "0")}:00</div>`;
  body.innerHTML = hrs + "</div>";
  days.forEach((d, i) => {
    const col = document.createElement("div");
    col.className = "ccol" + (i === TODAY ? " today" : "");
    if (i === TODAY) { const b = document.createElement("div"); b.className = "hourband"; b.style.top = (16 - START) * H + "px"; b.style.height = H + "px"; col.appendChild(b); }
    (ev[i] || []).forEach(([s, len, t, c]) => {
      const e = document.createElement("div");
      e.className = "ev" + (c ? "" : " gap");
      if (c) e.style.setProperty("--c", c);
      e.style.top = (s - START) * H + 1 + "px";
      e.style.height = Math.max(len * H - 2, 15) + "px";
      e.textContent = t;
      if (c && (i < TODAY || (i === TODAY && s + len <= NOW))) e.classList.add("past");
      if (c && i === TODAY && s <= NOW && s + len > NOW) e.classList.add("cur");
      col.appendChild(e);
    });
    body.appendChild(col);
  });
  const nl = document.createElement("div");
  nl.className = "nowline"; nl.style.top = (NOW - START) * H + "px"; nl.innerHTML = "<span>16:35</span>";
  body.appendChild(nl);
}
