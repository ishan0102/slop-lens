import type { DetectionResponse } from "../../src/types";
export const mixed = [
  "At seven on Saturday, the repair café was still a room full of folded chairs. Mara brought a kettle, I brought a bag of mismatched screws, and someone had left a note on the door: please do not throw away the toaster. Outside, rain collected in the dents of a blue cargo bike. Inside, we tried to find the light switch.",
  "Repair cafés offer a transformative opportunity to reimagine our relationship with everyday objects. By fostering a culture of collaboration and resourcefulness, these community spaces empower individuals to embrace sustainable practices. From restoring cherished appliances to sharing valuable expertise, each interaction contributes to a more resilient and interconnected future. The benefits extend beyond the objects themselves, creating a powerful sense of shared purpose.",
  "The toaster belonged to Jo, who had carried it over in a striped shopping bag. One spring had slipped out of its slot. It took eleven minutes to fix and another twenty to persuade the bread to come back out. Jo laughed, then wrote “temperamental but loved” on the repair ticket. Café, naïve, coöperate; even a tiny 🛠️ has a place in these notes.",
  "A volunteer suggested adding a checklist to the welcome table. I used a writing assistant to tidy a draft, then rewrote half of it after we watched three people ignore the instructions. The useful line was the one Mara added in pencil: show us what happens when you press the button. The checklist stayed short, and the pencil stayed beside it.",
  "Ultimately, the repair movement serves as a compelling reminder of the profound impact that small actions can have on our collective well-being. Through intentional engagement and a commitment to continuous learning, communities can unlock new possibilities for positive change. As we look toward the future, embracing these opportunities will be essential to building a more sustainable, inclusive, and vibrant world for generations to come.",
  "By noon we had repaired four lamps, one zip, and a radio that only seemed to work when held at an angle. Two things went home broken. We swept the floor, put the chairs away, and counted the screws. There were fewer than I had brought, which felt like a decent result. Next month, Jo said, she would bring bread.",
];
export const quiet = [
  "The path around the reservoir was closed where a willow had fallen across the fence. We left the bikes by the gate and walked the longer way, past the place where the reeds turn silver in the wind. A small sign promised that work would begin on Monday. It did not say which Monday, and nobody around us seemed particularly surprised.",
  "My notebook got wet before I wrote anything in it. I held it under my jacket and watched a dog decide whether the puddle was worth the trouble. His owner said he did this every morning. The dog took a careful step, changed his mind, and walked around. We followed him, since he appeared to have considered the problem more thoroughly.",
  "At the café near the bridge, the cups were warm and the windows fogged before we had taken our coats off. I drew the fallen tree from memory on the back of a receipt. It looked like a fork. We agreed to come back next week, if the weather held, and to take the same route even if the gate was open.",
];
export const fixture = (text: string): DetectionResponse => {
  const sets = [
    {
      name: "mixed",
      paras: mixed,
      labels: [
        "Human",
        "AI-Generated",
        "Human",
        "AI-Assisted",
        "AI-Generated",
        "Human",
      ],
    },
    { name: "quiet", paras: quiet, labels: ["Human", "Human", "Human"] },
  ];
  const found = sets.find((s) => s.paras.join("\n\n") === text);
  if (!found)
    throw Error("Only the bundled synthetic test articles are supported.");
  let offset = 0;
  return {
    text,
    version: "fixture-4.1",
    windows: found.paras.map((p, i) => {
      const start = offset;
      offset += p.length + 2;
      return {
        text: p,
        start_index: start,
        end_index: start + p.length,
        label: found.labels[i],
        class_probabilities:
          found.labels[i] === "AI-Generated"
            ? [0.01, 0.02, 0.97]
            : found.labels[i] === "AI-Assisted"
              ? [0.12, 0.76, 0.12]
              : [0.96, 0.03, 0.01],
      };
    }),
  };
};
