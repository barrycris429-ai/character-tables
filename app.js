const DATA = window.CHARACTER_TABLES;

const state = {
  selectedId: "c2v",
  search: "",
  finiteOnly: false,
  inputs: {},
};

const $ = (id) => document.getElementById(id);

function fmt(value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number") {
    const rounded = Math.round(value);
    if (Math.abs(value - rounded) < 1e-8) return String(rounded);
    return String(Number(value.toFixed(4)));
  }
  return String(value);
}

function selectedTable() {
  return DATA.tables.find((table) => table.id === state.selectedId) || DATA.tables[0];
}

function parseNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function classAngle(label, token) {
  const normalized = String(label).replace(/\s/g, "").replace(/\^/g, "");
  const match = normalized.match(new RegExp(`${token}(\\d+)(\\d*)`));
  if (!match) return null;
  const n = Number(match[1]);
  const exponent = match[2] ? Number(match[2]) : 1;
  if (!n) return null;
  return (2 * Math.PI * exponent) / n;
}

function defaultVectorCharacter(label) {
  const text = String(label);
  if (text === "E") return 3;
  if (text.includes("i")) return -3;
  if (text.includes("σ")) return 1;
  const cAngle = classAngle(text, "C");
  if (cAngle !== null) return 1 + 2 * Math.cos(cAngle);
  const sAngle = classAngle(text, "S");
  if (sAngle !== null) return -1 + 2 * Math.cos(sAngle);
  return 0;
}

function expression(parts) {
  const visible = parts.filter((part) => Math.abs(part.count) > 1e-8);
  if (!visible.length) return "0";
  return visible
    .map((part) => {
      const count = Math.round(part.count * 1000) / 1000;
      if (Math.abs(count - 1) < 1e-8) return part.label;
      if (Math.abs(count + 1) < 1e-8) return `-${part.label}`;
      return `${fmt(count)}${part.label}`;
    })
    .join(" + ")
    .replace(/\+ -/g, "- ");
}

function reduceRepresentation(table, gamma) {
  if (!table.finite) return [];
  const h = table.order;
  return table.irreps.map((irrep) => {
    const sum = irrep.characters.reduce((acc, character, index) => {
      return acc + table.classes[index].size * gamma[index] * character;
    }, 0);
    const raw = sum / h;
    const rounded = Math.round(raw);
    return {
      label: irrep.label,
      count: Math.abs(raw - rounded) < 1e-7 ? rounded : raw,
      irrep,
    };
  });
}

function subtractMotions(reduced) {
  return reduced.map((part) => {
    let count = part.count;
    if (part.irrep.linear) count -= 1;
    if (part.irrep.rotational) count -= 1;
    return { ...part, count };
  });
}

function solverKey(table, index, kind) {
  return `${table.id}:${index}:${kind}`;
}

function classText(item) {
  return `${item.size && item.size !== 1 ? item.size : ""}${item.label}`;
}

function filteredGroups() {
  const query = state.search.trim().toLowerCase();
  return DATA.tables.filter((table) => {
    const matches = table.name.toLowerCase().includes(query);
    return matches && (!state.finiteOnly || table.finite);
  });
}

function switchTab(name) {
  document.querySelectorAll(".tab").forEach((item) => item.classList.toggle("active", item.dataset.tab === name));
  document.querySelectorAll(".panel").forEach((item) => item.classList.remove("active"));
  $(`${name}Panel`).classList.add("active");
}

function renderGroups() {
  $("groupList").innerHTML = filteredGroups()
    .map(
      (table) => `
        <button class="group-button ${table.id === state.selectedId ? "active" : ""}" data-id="${table.id}" type="button">
          <span>${table.name}</span>
          <small>${table.finite ? `h=${table.order}` : "连续/符号表"}</small>
        </button>
      `,
    )
    .join("");
}

function renderStats(table) {
  $("groupTitle").textContent = table.name;
  $("quickStats").innerHTML = `
    <div class="stat"><b>${table.classes.length}</b><span>操作类</span></div>
    <div class="stat"><b>${table.irreps.length}</b><span>不可约表示</span></div>
    <div class="stat"><b>${table.order ?? "∞"}</b><span>群阶 h</span></div>
  `;
}

function renderTable(table) {
  const header = `
    <thead>
      <tr>
        <th>不可约表示</th>
        ${table.classes.map((item) => `<th>${classText(item)}</th>`).join("")}
        <th>基函数 / 坐标</th>
      </tr>
    </thead>
  `;
  const body = table.rows
    .map(
      (row) => `
        <tr>
          <td>${row.label ?? ""}</td>
          ${row.displayCharacters.map((value) => `<td>${fmt(value)}</td>`).join("")}
          <td class="basis-cell">${(row.basis || []).join("<br>")}</td>
        </tr>
      `,
    )
    .join("");
  $("characterTable").innerHTML = `${header}<tbody>${body}</tbody>`;
}

function renderActivity(table) {
  const trans = table.irreps.filter((irrep) => irrep.linear).map((irrep) => irrep.label);
  const rot = table.irreps.filter((irrep) => irrep.rotational).map((irrep) => irrep.label);
  const raman = table.irreps.filter((irrep) => irrep.quadratic).map((irrep) => irrep.label);
  const card = (title, items, note) => `
    <div class="activity-card">
      <h4>${title}</h4>
      <p class="pill-row">${items.length ? items.map((item) => `<span class="pill">${item}</span>`).join("") : "表中未列出"}</p>
      <p>${note}</p>
    </div>
  `;
  $("activitySummary").innerHTML =
    card("平动 / IR 候选", trans, "Γvib 中出现这些表示时，对应振动通常 IR active。") +
    card("转动", rot, "从 Γ3N 约化结果中扣除这些表示，得到 Γvib。") +
    card("Raman 候选", raman, "Γvib 中出现这些二次函数表示时，对应振动 Raman active。");
}

function renderSolver(table) {
  $("finiteNotice").textContent = table.finite
    ? ""
    : "这个点群含连续或符号操作。可以查表理解对称性，但普通有限群的 1/h 约化计算不直接适用。";
  const rows = table.classes
    .map((item, index) => {
      const fixed = state.inputs[solverKey(table, index, "fixed")] ?? "";
      const vector = state.inputs[solverKey(table, index, "vector")] ?? fmt(defaultVectorCharacter(item.rawLabel || item.label));
      const gamma = state.inputs[solverKey(table, index, "gamma")] ?? "";
      const computed = gamma === "" ? parseNumber(fixed) * parseNumber(vector) : parseNumber(gamma);
      return `
        <div class="solver-row">
          <div><strong>${classText(item)}</strong></div>
          <label><span>未移动原子</span><input inputmode="decimal" data-kind="fixed" data-index="${index}" value="${fixed}" placeholder="0"></label>
          <label><span>χ向量</span><input inputmode="decimal" data-kind="vector" data-index="${index}" value="${vector}"></label>
          <label><span>Γ3N</span><input inputmode="decimal" data-kind="gamma" data-index="${index}" value="${gamma}" placeholder="${fmt(computed)}"></label>
        </div>
      `;
    })
    .join("");
  $("solverGrid").innerHTML = `
    <div class="solver-row header">
      <div>操作类</div><div>未移动原子</div><div>χ向量</div><div>Γ3N</div>
    </div>
    ${rows}
  `;
}

function currentGamma(table) {
  return table.classes.map((item, index) => {
    const gammaValue = state.inputs[solverKey(table, index, "gamma")];
    if (gammaValue !== undefined && gammaValue !== "") return parseNumber(gammaValue);
    const fixed = parseNumber(state.inputs[solverKey(table, index, "fixed")]);
    const vector = parseNumber(
      state.inputs[solverKey(table, index, "vector")] ?? defaultVectorCharacter(item.rawLabel || item.label),
    );
    return fixed * vector;
  });
}

function renderResult(table) {
  if (!table.finite) {
    $("solverResult").innerHTML = `<div class="result-line"><strong>暂不做有限群约化</strong>请选择 C2v、C3v、D4h、Oh 等有限点群，或只把此表用于查基函数。</div>`;
    return;
  }
  const gamma = currentGamma(table);
  const reduced = reduceRepresentation(table, gamma);
  const vib = subtractMotions(reduced);
  const ir = vib.filter((part) => part.count > 1e-8 && part.irrep.linear);
  const raman = vib.filter((part) => part.count > 1e-8 && part.irrep.quadratic);
  const gammaParts = gamma.map((value, index) => ({ label: table.classes[index].label, count: value }));
  const nonInteger = reduced.some((part) => Math.abs(part.count - Math.round(part.count)) > 1e-7);

  $("solverResult").innerHTML = `
    ${nonInteger ? `<div class="result-warning">约化结果出现非整数，通常说明点群、未移动原子数或列顺序有误。</div>` : ""}
    <div class="result-line"><strong>Γ3N 特征标</strong>${gammaParts.map((p) => `${p.label}: ${fmt(p.count)}`).join("；")}</div>
    <div class="result-line"><strong>Γ3N 约化</strong>${expression(reduced)}</div>
    <div class="result-line"><strong>Γvib</strong>${expression(vib)}</div>
    <div class="result-line"><strong>IR active</strong>${ir.length ? expression(ir) : "无"}</div>
    <div class="result-line"><strong>Raman active</strong>${raman.length ? expression(raman) : "无"}</div>
  `;
}

function renderMethod() {
  $("methodSteps").innerHTML = DATA.workflow.map((step) => `<li>${step}</li>`).join("");
}

function renderGuide() {
  $("decisionGuide").innerHTML = DATA.decisionGuide
    .map((item) => `<article><h4>${item.title}</h4><p>${item.body}</p></article>`)
    .join("");
  $("pitfallList").innerHTML = DATA.pitfalls.map((item) => `<div class="pitfall">${item}</div>`).join("");
}

function loadExample(example) {
  const table = DATA.tables.find((item) => item.id === example.group);
  if (!table) return;
  state.selectedId = table.id;
  table.classes.forEach((_, index) => {
    state.inputs[solverKey(table, index, "fixed")] = example.fixed[index] ?? "";
    delete state.inputs[solverKey(table, index, "gamma")];
  });
  renderAll();
  switchTab("solver");
  renderResult(table);
}

function renderExamples() {
  $("exampleGrid").innerHTML = DATA.examples
    .map(
      (example, index) => `
        <article class="example-card">
          <h4>${example.title}</h4>
          <p>${example.note}</p>
          <button class="primary-button" type="button" data-example="${index}">载入这个例题</button>
        </article>
      `,
    )
    .join("");
}

function renderAll() {
  const table = selectedTable();
  renderGroups();
  renderStats(table);
  renderTable(table);
  renderActivity(table);
  renderSolver(table);
  renderMethod();
  renderGuide();
  renderExamples();
  $("solverResult").innerHTML = "";
}

document.addEventListener("click", (event) => {
  const groupButton = event.target.closest(".group-button");
  if (groupButton) {
    state.selectedId = groupButton.dataset.id;
    renderAll();
  }

  const tab = event.target.closest(".tab");
  if (tab) switchTab(tab.dataset.tab);

  const exampleButton = event.target.closest("[data-example]");
  if (exampleButton) loadExample(DATA.examples[Number(exampleButton.dataset.example)]);
});

$("groupSearch").addEventListener("input", (event) => {
  state.search = event.target.value;
  renderGroups();
});

$("finiteOnly").addEventListener("click", () => {
  state.finiteOnly = !state.finiteOnly;
  $("finiteOnly").setAttribute("aria-pressed", String(state.finiteOnly));
  renderGroups();
});

$("clearInputs").addEventListener("click", () => {
  state.inputs = {};
  renderAll();
});

$("solverGrid").addEventListener("input", (event) => {
  const input = event.target.closest("input");
  if (!input) return;
  const table = selectedTable();
  state.inputs[solverKey(table, input.dataset.index, input.dataset.kind)] = input.value;
});

$("resetSolver").addEventListener("click", () => {
  const table = selectedTable();
  Object.keys(state.inputs)
    .filter((key) => key.startsWith(`${table.id}:`))
    .forEach((key) => delete state.inputs[key]);
  renderSolver(table);
  $("solverResult").innerHTML = "";
});

$("solveButton").addEventListener("click", () => renderResult(selectedTable()));

renderAll();
