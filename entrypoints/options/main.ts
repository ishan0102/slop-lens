import { isRecord } from "../../src/protocol";
fetch("http://127.0.0.1:18765/connect", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: "{}",
  credentials: "omit",
  redirect: "error",
  referrerPolicy: "no-referrer",
})
  .then(async (r) => {
    const v: unknown = await r.json();
    if (
      !isRecord(v) ||
      typeof v.dailyLimitCents !== "number" ||
      typeof v.totalLimitCents !== "number"
    )
      throw Error("Invalid helper response.");
    if (!r.ok)
      throw Error(
        typeof v.error === "string" ? v.error : "Local helper is offline.",
      );
    document.getElementById("status")!.textContent =
      `Pangram · $${(v.dailyLimitCents / 100).toFixed(2)}/day · $${(v.totalLimitCents / 100).toFixed(2)} total`;
  })
  .catch(() => {
    document.getElementById("status")!.textContent = "Local helper is offline.";
  });
