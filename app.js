const DATA = window.CHARACTER_TABLES;

const state = {
  selectedId: "c2v",
  search: "",
  inputs: {},
};

const $ = (id) => document.getElementById(id);
const fmt = (value) => {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number") {
    const rounded = Math.round(value);
    if (Math.abs(value - rounded) < 1e-8) return String(rounded);
    return String(Number(value.toFixed(4)));
  }
  return String(value);
};

function selectedTable() {
  return DATA.tables.find((table) => table.id === state.selectedId) || DATA.tables[0];
}

function parseNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function classAngle(label, token) {
  const normalized = String(label).replace(/\s/g, "");
  const match = normalized.match(new RegExp(`${token}(10|12|\\d)(\\d*)`));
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
      return `${fmt(count)}${part.label}`;
    })
    .join(" + ");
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

function renderGroups() {
  const query = state.search.trim().toLowerCase();
  const groups = DATA.tables.filter((table) => table.name.toLowerCase().includes(query));
  $("groupList").innerHTML = groups
    .map(
      (table) => `
        <button class="group-button ${table.id === state.selectedId ? "active" : ""}" data-id="${table.id}">
          ${table.name}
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
        ${table.classes.map((item) => `<th>${item.size ? `${item.size}` : ""}${item.label}</th>`).join("")}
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
      <p>${items.length ? items.map((item) => `<span class="pill">${item}</span>`).join("") : "此表未列出对应基函数"}</p>
      <p>${note}</p>
    </div>
  `;
  $("activitySummary").innerHTML =
    card("平动 / IR 候选", trans, "Γvib 中出现这些表示时，通常具有 IR 活性。") +
    card("转动", rot, "从 Γ3N 约化结果中扣除这些表示得到 Γvib。") +
    card("Raman 候选", raman, "Γvib 中出现这些二次函数表示时，具有 Raman 活性。");
}

function solverKey(table, index, kind) {
  return `${table.id}:${index}:${kind}`;
}

function renderSolver(table) {
  $("finiteNotice").textContent = table.finite
    ? ""
    : "这个点群含有连续/符号类，软件仍可查表，但数值约化计算只对有限且特征标为数值的点群启用。";
  const rows = table.classes
    .map((item, index) => {
      const fixed = state.inputs[solverKey(table, index, "fixed")] ?? "";
      const vector = state.inputs[solverKey(table, index, "vector")] ?? fmt(defaultVectorCharacter(item.label));
      const gamma = state.inputs[solverKey(table, index, "gamma")] ?? "";
      const computed = gamma === "" ? parseNumber(fixed) * parseNumber(vector) : parseNumber(gamma);
      return `
        <div class="solver-row">
          <div><strong>${item.size ? `${item.size}` : ""}${item.label}</strong></div>
          <input inputmode="decimal" data-kind="fixed" data-index="${index}" value="${fixed}" placeholder="0" aria-label="未移动原子数">
          <input inputmode="decimal" data-kind="vector" data-index="${index}" value="${vector}" aria-label="向量特征标">
          <input inputmode="decimal" data-kind="gamma" data-index="${index}" value="${gamma}" placeholder="${fmt(computed)}" aria-label="Γ3N 特征标">
        </div>
      `;
    })
    .join("");
  $("solverGrid").innerHTML = `
    <div class="solver-row header">
      <div>对称操作类</div><div>未移动原子</div><div>χ向量</div><div>Γ3N</div>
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
      state.inputs[solverKey(table, index, "vector")] ?? defaultVectorCharacter(item.label),
    );
    return fixed * vector;
  });
}

function renderResult(table) {
  if (!table.finite) {
    $("solverResult").innerHTML = `<div class="result-line"><strong>暂不支持数值约化</strong>请选择有限点群，例如 C2v、D3h、Oh。</div>`;
    return;
  }
  const gamma = currentGamma(table);
  const reduced = reduceRepresentation(table, gamma);
  const vib = subtractMotions(reduced);
  const ir = vib.filter((part) => part.count > 1e-8 && part.irrep.linear);
  const raman = vib.filter((part) => part.count > 1e-8 && part.irrep.quadratic);
  const gammaParts = gamma.map((value, index) => ({ label: table.classes[index].label, count: value }));

  $("solverResult").innerHTML = `
    <div class="result-line"><strong>Γ3N 特征标</strong>${gammaParts.map((p) => `${p.label}: ${fmt(p.count)}`).join("，")}</div>
    <div class="result-line"><strong>Γ3N 约化结果</strong>${expression(reduced)}</div>
    <div class="result-line"><strong>扣除平动和转动后 Γvib</strong>${expression(vib)}</div>
    <div class="result-line"><strong>IR 活性</strong>${ir.length ? expression(ir) : "无"}</div>
    <div class="result-line"><strong>Raman 活性</strong>${raman.length ? expression(raman) : "无"}</div>
  `;
}

function renderMethod() {
  $("methodSteps").innerHTML = DATA.workflow.map((step) => `<li>${step}</li>`).join("");
}

function renderAll() {
  const table = selectedTable();
  renderGroups();
  renderStats(table);
  renderTable(table);
  renderActivity(table);
  renderSolver(table);
  renderMethod();
  $("solverResult").innerHTML = "";
}

document.addEventListener("click", (event) => {
  const groupButton = event.target.closest(".group-button");
  if (groupButton) {
    state.selectedId = groupButton.dataset.id;
    renderAll();
  }

  const tab = event.target.closest(".tab");
  if (tab) {
    document.querySelectorAll(".tab").forEach((item) => item.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((item) => item.classList.remove("active"));
    tab.classList.add("active");
    $(`${tab.dataset.tab}Panel`).classList.add("active");
  }
});

$("groupSearch").addEventListener("input", (event) => {
  state.search = event.target.value;
  renderGroups();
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
