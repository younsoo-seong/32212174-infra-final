const chevronSvg = () => {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.4");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const poly = document.createElementNS(ns, "polyline");
  poly.setAttribute("points", "6 9 12 15 18 9");
  svg.appendChild(poly);
  return svg;
};

let globalListenersBound = false;

function closeAllCustomSelects(exceptWrap = null) {
  document.querySelectorAll(".custom-select-wrap.open").forEach((wrap) => {
    if (wrap === exceptWrap) return;
    wrap.classList.remove("open");
    const btn = wrap.querySelector(".custom-select-btn");
    const menu = wrap.querySelector(".custom-select-menu");
    if (btn) btn.setAttribute("aria-expanded", "false");
    if (menu) {
      menu.classList.add("hidden");
      menu.style.position = "";
      menu.style.top = "";
      menu.style.left = "";
      menu.style.minWidth = "";
    }
  });
}

function bindGlobalSelectListeners() {
  if (globalListenersBound) return;
  globalListenersBound = true;

  document.addEventListener("click", (e) => {
    const inside = e.target.closest(".custom-select-wrap");
    if (!inside) closeAllCustomSelects();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllCustomSelects();
  });
  window.addEventListener("resize", () => closeAllCustomSelects());
}

export function getSelectedValues(selectEl) {
  if (!selectEl) return [];
  if (!selectEl.multiple) return selectEl.value ? [selectEl.value] : [];
  return Array.from(selectEl.selectedOptions).map((o) => o.value).filter(Boolean);
}

export function clearMultiSelect(selectEl) {
  if (!selectEl) return;
  for (const opt of selectEl.options) {
    opt.selected = false;
  }
  syncCustomSelect(selectEl);
}

function updateSelectButtonLabel(selectEl, labelEl) {
  if (!selectEl.multiple) {
    const chosen = selectEl.selectedOptions[0] || selectEl.options[0];
    labelEl.textContent = chosen ? chosen.textContent : "";
    return;
  }
  const selected = Array.from(selectEl.selectedOptions).filter((o) => o.value !== "");
  if (selected.length === 0) {
    labelEl.textContent = selectEl.dataset.placeholder || "전체 선택";
  } else if (selected.length === 1) {
    labelEl.textContent = selected[0].textContent;
  } else {
    labelEl.textContent = `${selected[0].textContent} 외 ${selected.length - 1}건`;
  }
}

function renderCustomSelectOptions(selectEl, wrap, labelEl, menuEl) {
  menuEl.replaceChildren();

  if (selectEl.multiple) {
    const selectedCount = getSelectedValues(selectEl).length;
    const header = document.createElement("div");
    header.className = "custom-select-multi-head";

    const countSpan = document.createElement("span");
    countSpan.textContent = selectedCount > 0 ? `${selectedCount}개 선택됨` : "전체 보기 중";

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "custom-select-clear-btn";
    clearBtn.textContent = "선택 해제";
    clearBtn.disabled = selectedCount === 0;
    clearBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      for (const opt of selectEl.options) opt.selected = false;
      syncCustomSelect(selectEl);
      selectEl.dispatchEvent(new Event("change", { bubbles: true }));
    });

    header.append(countSpan, clearBtn);
    menuEl.appendChild(header);
  }

  for (const opt of selectEl.options) {
    const item = document.createElement("button");
    item.type = "button";
    item.role = "option";
    const isSelected = opt.selected;
    item.setAttribute("aria-selected", String(isSelected));
    item.className = isSelected ? "custom-select-option selected" : "custom-select-option";

    const textSpan = document.createElement("span");
    textSpan.className = "custom-select-option-text";
    textSpan.textContent = opt.textContent;
    item.appendChild(textSpan);

    if (selectEl.multiple) {
      const box = document.createElement("span");
      box.className = isSelected ? "multi-check-box checked" : "multi-check-box";
      box.textContent = isSelected ? "✓" : "";
      item.appendChild(box);

      item.addEventListener("click", (e) => {
        e.stopPropagation();
        opt.selected = !opt.selected;
        syncCustomSelect(selectEl);
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      });
    } else {
      const check = document.createElement("span");
      check.className = "single-check-mark";
      check.textContent = isSelected ? "✓" : "";
      item.appendChild(check);

      item.addEventListener("click", (e) => {
        e.stopPropagation();
        const changed = selectEl.value !== opt.value;
        selectEl.value = opt.value;
        syncCustomSelect(selectEl);
        closeAllCustomSelects();
        if (changed) {
          selectEl.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
    }

    menuEl.appendChild(item);
  }

  updateSelectButtonLabel(selectEl, labelEl);
  wrap.classList.toggle("has-selection", selectEl.multiple && getSelectedValues(selectEl).length > 0);
}

export function syncCustomSelect(selectOrId) {
  const selectEl = typeof selectOrId === "string" ? document.getElementById(selectOrId) : selectOrId;
  if (!selectEl) return;
  const wrap = selectEl._customWrap;
  if (!wrap) return;
  const labelEl = wrap.querySelector(".custom-select-label");
  const menuEl = wrap.querySelector(".custom-select-menu");
  renderCustomSelectOptions(selectEl, wrap, labelEl, menuEl);
}

export function enhanceSelect(selectEl) {
  if (!selectEl) return null;
  if (selectEl._customWrap) {
    syncCustomSelect(selectEl);
    return selectEl._customWrap;
  }

  bindGlobalSelectListeners();

  const isXs = selectEl.classList.contains("role-select-xs");
  const wrap = document.createElement("div");
  wrap.className = isXs ? "custom-select-wrap custom-select-xs" : "custom-select-wrap";
  if (selectEl.multiple) wrap.classList.add("custom-select-multi");

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = isXs ? "custom-select-btn custom-select-btn-xs" : "custom-select-btn";
  btn.setAttribute("aria-haspopup", "listbox");
  btn.setAttribute("aria-expanded", "false");
  if (selectEl.getAttribute("aria-label")) {
    btn.setAttribute("aria-label", selectEl.getAttribute("aria-label"));
  }

  const labelEl = document.createElement("span");
  labelEl.className = "custom-select-label";
  btn.append(labelEl, chevronSvg());

  const menuEl = document.createElement("div");
  menuEl.className = "custom-select-menu hidden";
  menuEl.role = "listbox";
  if (selectEl.multiple) menuEl.setAttribute("aria-multiselectable", "true");

  selectEl.classList.add("native-select-hidden");
  selectEl.tabIndex = -1;
  selectEl.setAttribute("aria-hidden", "true");
  selectEl.parentNode.insertBefore(wrap, selectEl);
  wrap.append(selectEl, btn, menuEl);
  selectEl._customWrap = wrap;

  renderCustomSelectOptions(selectEl, wrap, labelEl, menuEl);

  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = menuEl.classList.contains("hidden");
    closeAllCustomSelects(willOpen ? wrap : null);
    if (!willOpen) {
      wrap.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
      menuEl.classList.add("hidden");
      return;
    }

    renderCustomSelectOptions(selectEl, wrap, labelEl, menuEl);
    wrap.classList.add("open");
    btn.setAttribute("aria-expanded", "true");
    menuEl.classList.remove("hidden");

    // Prevent clipping inside scrollable tables (e.g. .role-select-xs)
    if (wrap.closest(".table-wrap")) {
      const rect = btn.getBoundingClientRect();
      menuEl.style.position = "fixed";
      menuEl.style.top = `${Math.round(rect.bottom + 4)}px`;
      menuEl.style.left = `${Math.round(rect.left)}px`;
      menuEl.style.minWidth = `${Math.max(Math.round(rect.width), 120)}px`;
    } else {
      menuEl.style.position = "";
      menuEl.style.top = "";
      menuEl.style.left = "";
      menuEl.style.minWidth = "";
    }
  });

  selectEl.addEventListener("change", () => syncCustomSelect(selectEl));
  return wrap;
}

export function initCustomSelects(root = document) {
  root.querySelectorAll("select").forEach((sel) => enhanceSelect(sel));
}
