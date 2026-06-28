const permissionLayers = [
  {
    id: "os",
    title: "OS Level",
    summary: "Host-level boundaries for the agent runtime.",
    permissions: [
      ["os.process.spawn", "Spawn local processes", "Allow the agent to start approved command-line processes."],
      ["os.env.read", "Read environment metadata", "Expose non-secret runtime details such as OS, shell, and cwd."],
      ["os.clipboard.write", "Write clipboard", "Permit writing generated content to the operator clipboard."]
    ]
  },
  {
    id: "runtime",
    title: "Runtime / Sandbox",
    summary: "Execution limits inside the agent container or session.",
    permissions: [
      ["runtime.package.install", "Install packages", "Allow dependency installation during the session."],
      ["runtime.long_running", "Run long jobs", "Permit tasks that continue beyond a short request window."],
      ["runtime.exec.escalated", "Request elevated execution", "Allow the agent to ask for privileged execution approval."]
    ]
  },
  {
    id: "filesystem",
    title: "Filesystem",
    summary: "Read and write behavior for project files.",
    permissions: [
      ["fs.read.workspace", "Read workspace files", "Allow inspection of files under [WORKSPACE_ROOT]."],
      ["fs.write.workspace", "Write workspace files", "Allow edits in approved project directories."],
      ["fs.read.secrets", "Read secret files", "Allow access to credential-like local files."]
    ]
  },
  {
    id: "network",
    title: "Network",
    summary: "Outbound access from the agent or connected tools.",
    permissions: [
      ["network.fetch.docs", "Fetch documentation", "Allow outbound reads for official docs and references."],
      ["network.call.apis", "Call external APIs", "Allow requests to configured third-party APIs."],
      ["network.webhook.send", "Send webhooks", "Allow event delivery to [WEBHOOK_URL]."]
    ]
  },
  {
    id: "identity",
    title: "Secrets / Identity",
    summary: "Tokens, accounts, and delegated credentials.",
    permissions: [
      ["identity.oauth.use", "Use OAuth connection", "Allow actions through [OAUTH_PROVIDER]."],
      ["identity.secret.retrieve", "Retrieve app secrets", "Allow access to named secrets from [SECRET_STORE]."],
      ["identity.impersonate.user", "Act as user", "Allow delegated actions for [USER_ROLE]."]
    ]
  },
  {
    id: "tools",
    title: "Tools",
    summary: "External tools exposed to the agent.",
    permissions: [
      ["tool.github.pr", "Manage pull requests", "Allow PR creation, comments, and status checks."],
      ["tool.database.query", "Query database", "Allow read-only queries against [DATABASE_NAME]."],
      ["tool.browser.control", "Control browser", "Allow browser navigation and interaction."]
    ]
  },
  {
    id: "application",
    title: "Application",
    summary: "Product-level actions and data mutations.",
    permissions: [
      ["app.ticket.create", "Create tickets", "Allow creating tickets in [TICKET_SYSTEM]."],
      ["app.customer.email", "Send customer email", "Allow outbound email through [EMAIL_PROVIDER]."],
      ["app.billing.change", "Change billing settings", "Allow plan, invoice, and payment changes."]
    ]
  }
];

const agentDefaults = {
  "agent-research": new Set([
    "os.env.read",
    "runtime.long_running",
    "fs.read.workspace",
    "network.fetch.docs",
    "tool.browser.control"
  ]),
  "agent-ops": new Set([
    "os.env.read",
    "runtime.exec.escalated",
    "fs.read.workspace",
    "network.call.apis",
    "identity.oauth.use",
    "tool.database.query",
    "app.ticket.create"
  ]),
  "agent-code": new Set([
    "os.process.spawn",
    "os.env.read",
    "runtime.package.install",
    "runtime.long_running",
    "fs.read.workspace",
    "fs.write.workspace",
    "network.fetch.docs",
    "tool.github.pr",
    "tool.browser.control"
  ])
};

const state = {
  selectedAgent: "agent-research",
  version: 1,
  grants: {}
};

const stackEl = document.querySelector("#permissionStack");
const agentSelect = document.querySelector("#agentSelect");
const permissionSelect = document.querySelector("#permissionSelect");
const allowedCount = document.querySelector("#allowedCount");
const policyVersion = document.querySelector("#policyVersion");
const responseEl = document.querySelector("#mcpResponse");
const decisionPill = document.querySelector("#decisionPill");
const toast = document.querySelector("#toast");

function cloneDefaults() {
  state.grants = {};
  Object.entries(agentDefaults).forEach(([agentId, grants]) => {
    state.grants[agentId] = new Set(grants);
  });
}

function allPermissions() {
  return permissionLayers.flatMap((layer) =>
    layer.permissions.map(([id, label, description]) => ({ id, label, description, layer: layer.title }))
  );
}

function renderStack() {
  stackEl.innerHTML = "";

  permissionLayers.forEach((layer, index) => {
    const layerEl = document.createElement("article");
    layerEl.className = "layer";

    const rows = layer.permissions.map(([id, label, description]) => {
      const checked = state.grants[state.selectedAgent].has(id);
      return `
        <div class="permission-row">
          <div class="permission-copy">
            <strong>${label}</strong>
            <span>${description}</span>
          </div>
          <label class="switch">
            <input type="checkbox" data-permission="${id}" ${checked ? "checked" : ""} />
            <span class="switch-track" aria-hidden="true"></span>
            <span class="switch-label">${checked ? "Allow" : "Deny"}</span>
          </label>
        </div>
      `;
    }).join("");

    layerEl.innerHTML = `
      <header class="layer-header">
        <div class="layer-title">
          <span class="layer-index">${index + 1}</span>
          <span>${layer.title}</span>
        </div>
        <span class="layer-summary">${layer.summary}</span>
      </header>
      <div class="permission-list">${rows}</div>
    `;

    stackEl.appendChild(layerEl);
  });

  stackEl.querySelectorAll("input[type='checkbox']").forEach((input) => {
    input.addEventListener("change", (event) => {
      const permission = event.target.dataset.permission;
      const grants = state.grants[state.selectedAgent];

      if (event.target.checked) {
        grants.add(permission);
      } else {
        grants.delete(permission);
      }

      state.version += 1;
      renderStack();
      updateSummary();
      setInitialResponse();
    });
  });
}

function renderPermissionSelect() {
  permissionSelect.innerHTML = allPermissions().map((permission) => (
    `<option value="${permission.id}">${permission.label} · ${permission.layer}</option>`
  )).join("");
}

function updateSummary() {
  const count = state.grants[state.selectedAgent].size;
  allowedCount.textContent = `${count} allowed`;
  policyVersion.textContent = `Policy v${state.version}`;
}

function buildDecision() {
  const permission = permissionSelect.value;
  const permissionMeta = allPermissions().find((item) => item.id === permission);
  const allowed = state.grants[state.selectedAgent].has(permission);

  return {
    tool: "permission.check",
    output: {
      allowed,
      agentId: state.selectedAgent,
      permission,
      resource: document.querySelector("#resourceInput").value || "[RESOURCE_OR_URL]",
      action: document.querySelector("#actionInput").value || "[ACTION_NAME]",
      decisionId: `demo_decision_${Date.now()}`,
      policyVersion: state.version,
      reason: allowed
        ? `Allowed by ${permissionMeta.layer} grant for ${permissionMeta.label}.`
        : `Denied because no active grant exists for ${permissionMeta.label}.`
    }
  };
}

function runCheck() {
  const decision = buildDecision();
  responseEl.textContent = JSON.stringify(decision, null, 2);
  decisionPill.textContent = decision.output.allowed ? "allowed" : "denied";
  decisionPill.className = `decision-pill ${decision.output.allowed ? "allowed" : "denied"}`;
}

function setInitialResponse() {
  responseEl.textContent = JSON.stringify({
    tool: "permission.check",
    input: {
      agentId: state.selectedAgent,
      permission: permissionSelect.value || "[PERMISSION_ID]",
      resource: "[RESOURCE_OR_URL]",
      action: "[ACTION_NAME]"
    },
    output: {
      allowed: "[true_or_false]",
      policyVersion: state.version,
      reason: "[DECISION_REASON]"
    }
  }, null, 2);
  decisionPill.textContent = "pending";
  decisionPill.className = "decision-pill";
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 2200);
}

function exportPolicy() {
  const payload = {
    product: "[PRODUCT_NAME]",
    domain: "[YOUR_DOMAIN]",
    policyVersion: state.version,
    agents: Object.fromEntries(
      Object.entries(state.grants).map(([agentId, grants]) => [agentId, Array.from(grants).sort()])
    )
  };

  navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
  showToast("Policy JSON copied to clipboard.");
}

agentSelect.addEventListener("change", (event) => {
  state.selectedAgent = event.target.value;
  renderStack();
  updateSummary();
  setInitialResponse();
});

document.querySelector("#checkButton").addEventListener("click", runCheck);
document.querySelector("#exportButton").addEventListener("click", exportPolicy);
document.querySelector("#resetButton").addEventListener("click", () => {
  cloneDefaults();
  state.version = 1;
  renderStack();
  updateSummary();
  setInitialResponse();
  showToast("Demo state reset.");
});

cloneDefaults();
renderPermissionSelect();
renderStack();
updateSummary();
setInitialResponse();
