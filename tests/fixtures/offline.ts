import { createLens } from "../../src/lens";
import { mixed, quiet, fixture } from "./articles";

const button = document.getElementById("toggle") as HTMLButtonElement;
const lens = createLens({
  detect: async (text) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    return fixture(text);
  },
  onState: (state) => {
    button.firstElementChild!.textContent =
      state === "on"
        ? "◉  Hide highlights"
        : state === "scanning"
          ? "◌  Cancel check"
          : "◉  Scan this article";
  },
});
button.onclick = () => void lens.toggle();
const examples = { mixed, quiet };
for (const kind of ["mixed", "quiet"] as const) {
  document.getElementById(kind)!.onclick = () => {
    lens.hide();
    document.getElementById("article-title")!.textContent =
      kind === "mixed"
        ? "A Saturday at the repair café"
        : "The longer way around";
    document.getElementById("prose")!.replaceChildren(
      ...examples[kind].map((text) => {
        const p = document.createElement("p");
        p.textContent = text;
        return p;
      }),
    );
  };
}
