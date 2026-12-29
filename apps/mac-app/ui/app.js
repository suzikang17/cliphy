/* global document, window, confirm */
// Draws whatever state the app sends. No decisions are made here.
const $ = (id) => document.getElementById(id);
const STEPS = ["checking", "pair", "ready"];

function draw(state) {
  const status = $("status");
  status.textContent = state.status;
  status.className = "muted " + (state.step === "ready" && !state.offline ? "ok" : "due");
  for (const step of STEPS) $(step).hidden = step !== state.step;

  const code = $("code");
  code.hidden = state.needsNewCode && !state.code;
  code.textContent = state.code ?? "Getting a code…";
  code.classList.toggle("waiting", !state.code);
  $("pair-error").textContent = state.step === "pair" && state.error ? state.error : "";
  $("new-code").hidden = !state.needsNewCode;

  $("account").textContent = state.step === "ready" ? (state.account ?? "") : "";
  $("disconnect").hidden = state.step !== "ready";
}

$("new-code").addEventListener("click", () => window.helper.newCode());
$("open-app").addEventListener("click", () => window.helper.openApp());
$("disconnect").addEventListener("click", () => {
  if (confirm("Disconnect this Mac?")) window.helper.disconnect();
});

window.helper.onState(draw);
window.helper.getState().then(draw);
