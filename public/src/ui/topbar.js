// Yuqori panel: ofislar ro'yxati, branch, bugungi tokenlar, qo'ng'iroqcha (o'qilmaganlar), mehmon belgisi, "Ofis ochish".
import { fmtTok, el } from "../core/format.js";
import { selUnread } from "../core/store.js";

export function mount(bar, { store, actions }) {
  const nav = bar.querySelector("#offices");
  const branch = bar.querySelector("#branch");
  const tokTotal = bar.querySelector("#tok-total");
  const badge = bar.querySelector("#bell-n");

  // ofis tugmalari faqat ro'yxat yoki joriy ofis o'zgarganda qayta quriladi
  function renderOffices() {
    const { offices, office } = store.get();
    nav.textContent = "";
    for (const s of offices) {
      const b = el("button", office && office.sess === s ? "active" : "", s.slice(3));
      b.onclick = () => actions.switchOffice(s);
      nav.appendChild(b);
    }
  }
  function renderInfo() {
    const { office } = store.get();
    const txt = office && office.branch ? `⎇ ${office.branch}` : "";
    if (branch.textContent !== txt) branch.textContent = txt;
    const sum = office ? office.agents.reduce((n, a) => n + ((a.tokens && a.tokens.today) || 0), 0) : null;
    if (sum === null) tokTotal.textContent = "";
    else {
      const v = fmtTok(sum);
      const b = tokTotal.querySelector("b");
      if (!b) { tokTotal.textContent = ""; tokTotal.append("bugun ", el("b", null, v), " token"); }
      else if (b.textContent !== v) b.textContent = v;
    }
  }
  function renderBadge() {
    const unread = selUnread(store.get());
    badge.textContent = unread > 99 ? "99+" : unread || "";
    badge.hidden = !unread;
  }

  store.subscribe((s) => [s.offices, s.office ? s.office.sess : null], renderOffices);
  store.subscribe((s) => s.office, renderInfo);
  store.subscribe((s) => [s.notifs, s.readIds], renderBadge);
  renderOffices();
  renderInfo();
  renderBadge();

  bar.querySelector("#btn-bell").onclick = (ev) => {
    ev.stopPropagation();
    actions.setUi({ notifOpen: !store.get().ui.notifOpen });
  };
  bar.querySelector("#btn-open").onclick = () => actions.setUi({ modal: "open-office" });
}
