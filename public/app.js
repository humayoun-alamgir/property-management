// Small progressive enhancements. Every page works without JavaScript; this only adds
// live totals, confirmations and convenience buttons. (CSP forbids inline scripts.)
(function () {
  "use strict";

  const num = (v) => {
    const n = parseFloat(String(v || "").replace(/,/g, ""));
    return Number.isFinite(n) ? n : 0;
  };
  const fmt = (n) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Confirm before destructive submits.
  document.querySelectorAll("form[data-confirm]").forEach((form) => {
    form.addEventListener("submit", (e) => {
      if (e.submitter && e.submitter.hasAttribute("data-no-confirm")) return;
      if (!window.confirm(form.dataset.confirm)) e.preventDefault();
    });
  });

  // Back links (fall back to their href when there is no history).
  document.querySelectorAll("[data-back]").forEach((a) =>
    a.addEventListener("click", (e) => {
      if (window.history.length > 1) {
        e.preventDefault();
        window.history.back();
      }
    }),
  );

  // Print buttons.
  document.querySelectorAll("[data-print]").forEach((b) => b.addEventListener("click", () => window.print()));

  // Auto-submit selectors (e.g. tenant pickers).
  document.querySelectorAll("[data-autosubmit]").forEach((el) => {
    el.addEventListener("change", () => el.form && el.form.submit());
  });

  // ---------------------------------------------------------- bill entry
  const bill = document.querySelector("form[data-bill]");
  if (bill) {
    const val = (name) => num(bill.elements[name] && bill.elements[name].value);
    const setText = (sel, n) => {
      const el = bill.querySelector(sel);
      if (el) el.textContent = fmt(n);
    };
    const recalc = () => {
      let total = val("rent") + val("service") + val("gas") + val("vat");
      const waterUnits = Math.max(0, val("water_curr") - val("water_prev"));
      const water = Math.round(waterUnits * val("water_rate") * 100) / 100 + val("sewerage");
      setText("[data-out=water_units]", waterUnits);
      setText("[data-out=water_amount]", water);
      total += water;
      [1, 2].forEach((m) => {
        if (!bill.elements["elec_curr_" + m]) return;
        const units = Math.max(0, val("elec_curr_" + m) - val("elec_prev_" + m));
        const amt = Math.round(units * val("elec_rate_" + m) * 100) / 100;
        setText("[data-out=elec_units_" + m + "]", units);
        setText("[data-out=elec_amount_" + m + "]", amt);
        total += amt;
      });
      bill.querySelectorAll("input[name=extra_amount]").forEach((i) => (total += num(i.value)));
      const adv = val("adv_adjust");
      const prev = num(bill.dataset.previousDue);
      setText("[data-out=total]", total);
      setText("[data-out=net]", total - adv);
      setText("[data-out=payable]", prev + total - adv);
    };
    bill.addEventListener("input", recalc);
    recalc();
  }

  // ---------------------------------------------------------- journal entry
  const jv = document.querySelector("form[data-journal]");
  if (jv) {
    const body = jv.querySelector("tbody");
    const recalc = () => {
      let dr = 0;
      let cr = 0;
      jv.querySelectorAll("input[name=dr]").forEach((i) => (dr += num(i.value)));
      jv.querySelectorAll("input[name=cr]").forEach((i) => (cr += num(i.value)));
      jv.querySelector("[data-out=dr]").textContent = fmt(dr);
      jv.querySelector("[data-out=cr]").textContent = fmt(cr);
      const diff = jv.querySelector("[data-out=diff]");
      diff.textContent = Math.abs(dr - cr) < 0.005 ? "Balanced" : "Difference: " + fmt(dr - cr);
      diff.className = Math.abs(dr - cr) < 0.005 ? "badge" : "badge void";
    };
    jv.addEventListener("input", recalc);
    const add = jv.querySelector("[data-add-line]");
    if (add) {
      add.addEventListener("click", () => {
        const row = body.querySelector("tr").cloneNode(true);
        row.querySelectorAll("input").forEach((i) => (i.value = ""));
        row.querySelectorAll("select").forEach((s) => (s.selectedIndex = 0));
        body.appendChild(row);
      });
    }
    recalc();
  }
})();
