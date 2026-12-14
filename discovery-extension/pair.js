const status = document.querySelector("[role=status]");
const input = document.querySelector("input");
chrome.storage.local.get(["paired"]).then(({paired}) => {
  status.textContent = paired ? "Key saved. Check browser status on the dashboard." : "No key saved yet.";
});
document.querySelector("form").onsubmit = async e => {
  e.preventDefault();
  const key = input.value.trim();
  input.value = "";
  try {
    const res = await fetch("http://127.0.0.1:47616/discovery/check", { headers:{Authorization:"Bearer "+key} });
    if (!res.ok) throw new Error();
    await chrome.storage.local.set({key,paired:true});
    status.textContent = "Connected. Use Start on the dashboard.";
    await chrome.runtime.sendMessage("connected");
  } catch {
    status.textContent = "Cannot connect. Check your key and the office controller.";
  }
};
