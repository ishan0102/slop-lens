import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/core";
import * as F from "./fixtures/articles";
test("passage details preserve 4.1 labels, original text and model probabilities", () => {
  const r = C.validateWindows(
    F.mixed.join("\n\n"),
    F.fixture(F.mixed.join("\n\n")),
  );
  assert.deepEqual(
    r.windows.map((w) => w.label),
    ["Human", "AI-Generated", "Human", "AI-Assisted", "AI-Generated", "Human"],
  );
  assert.deepEqual(r.windows[3].probabilities, [0.12, 0.76, 0.12]);
  assert.equal(r.windows[2].text, F.mixed[2]);
  const text = "An exact 🦊 passage.";
  const w = {
    text,
    start_index: 0,
    end_index: text.length,
    label: "AI-Generated",
    confidence: "High",
  };
  assert.equal(
    C.validateWindows(text, { text, windows: [w] }).windows[0].probabilities,
    null,
  );
  assert.equal(
    C.validateWindows(text, {
      text,
      windows: [{ ...w, class_probabilities: [1, 1, 1] }],
    }).windows[0].strong,
    false,
  );
});
test("mixed fixture only marks strong generated windows; assisted remains unmarked", () => {
  const text = F.mixed.join("\n\n");
  const r = C.validateWindows(text, F.fixture(text));
  assert.equal(r.spans.length, 2);
  assert.equal(r.uncertain, 4);
  assert.equal(text.slice(r.spans[1].start, r.spans[1].end), F.mixed[4]);
});
test("quiet fixture makes no authorship claim", () =>
  assert.equal(
    C.validateWindows(F.quiet.join("\n\n"), F.fixture(F.quiet.join("\n\n")))
      .spans.length,
    0,
  ));
test("fixture refuses unrecognized real content", () =>
  assert.throws(() => F.fixture("unrecognized article")));
for (const units of ["utf16", "codepoint"])
  for (const inclusive of [false])
    test("exact Unicode mapping " + units + " " + inclusive, () => {
      const text =
        "Before 🛠️ café e\u0301 — “a”.\n\nRepeat 🦊 café. Repeat 🦊 café.";
      const window = "Repeat 🦊 café.";
      const start = text.lastIndexOf(window),
        end = start + window.length;
      const a = units === "utf16" ? start : [...text.slice(0, start)].length,
        b = units === "utf16" ? end : [...text.slice(0, end)].length;
      assert.deepEqual(
        C.validateWindows(text, {
          text,
          windows: [
            {
              text: window,
              label: "AI-Generated",
              confidence: "High",
              start_index: a,
              end_index: b - Number(inclusive),
            },
          ],
        }).spans,
        [{ start, end, strong: true }],
      );
    });
test("mismatched, overlapping, and changed responses abstain", () => {
  const text = "abcd",
    w = {
      text: "abcd",
      start_index: 0,
      end_index: 4,
      label: "AI-Generated",
      confidence: "High",
    };
  assert.throws(() => C.validateWindows(text, { text: "ab cd", windows: [w] }));
  assert.throws(() =>
    C.validateWindows(text, { text, windows: [{ ...w, end_index: 90 }] }),
  );
  assert.throws(() => C.validateWindows(text, { text, windows: [w, w] }));
});
test("reading URL policy supports email/private/local pages but rejects internal schemes and embedded credentials", () => {
  for (const u of [
    "chrome://extensions/",
    "about:blank",
    "file:///tmp/page.html",
    "https://user:pw@example.org/a",
  ])
    assert.equal(C.scanURL(u), null, u);
  for (const u of [
    "https://mail.google.com/mail/u/0/#inbox/thread",
    "http://localhost:3001/world",
    "https://example.org/account/a",
    "https://foo.slack.com/a",
  ])
    assert.equal(C.scanURL(u), u);
  assert.equal(
    C.scanURL("https://example.org/article?utm_source=test#section"),
    "https://example.org/article#section",
  );
});
test("4.1 probability policy is explicit and takes precedence over old confidence", () => {
  assert.equal(
    C.strongWindow({
      label: "AI-Generated",
      class_probabilities: [0.01, 0.02, 0.97],
    }),
    true,
  );
  for (const p of [[0.1, 0.2, 0.7], [0, 0, NaN], [1, 1, 1], [0.9, 0.1], null])
    assert.equal(
      C.strongWindow({
        label: "AI-Generated",
        class_probabilities: p,
        confidence: "High",
      }),
      false,
    );
  assert.equal(
    C.strongWindow({
      label: "AI-Assisted",
      class_probabilities: [0.01, 0.01, 0.98],
    }),
    false,
  );
  assert.equal(
    C.strongWindow({ label: "AI-Generated", ai_assistance_score: 0.99 }),
    false,
  );
});

test("inclusive ends are rejected under the current REST contract", () =>
  assert.throws(() =>
    C.validateWindows("abc", {
      text: "abc",
      windows: [
        {
          text: "abc",
          start_index: 0,
          end_index: 2,
          label: "AI-Generated",
          confidence: "High",
        },
      ],
    }),
  ));
test("returned whitespace normalization maps back only after exact offset validation", () => {
  const text = "Hello 🦊.\n\nThis   is\tlinked text.",
    returned = "Hello 🦊. This is linked text.",
    phrase = "This is linked text.";
  const start = [...returned.slice(0, returned.indexOf(phrase))].length;
  const result = C.validateWindows(text, {
    text: returned,
    windows: [
      {
        text: phrase,
        start_index: start,
        end_index: start + [...phrase].length,
        label: "AI-Generated",
        class_probabilities: [0.01, 0.02, 0.97],
      },
    ],
  });
  assert.equal(
    text.slice(result.spans[0].start, result.spans[0].end),
    "This   is\tlinked text.",
  );
  assert.equal(result.normalizedPresentation, true);
  assert.throws(() =>
    C.validateWindows(text, {
      text: returned,
      windows: [
        {
          text: phrase,
          start_index: start + 2,
          end_index: start + phrase.length,
          label: "AI-Generated",
          confidence: "High",
        },
      ],
    }),
  );
  assert.throws(() =>
    C.validateWindows(text, {
      text: returned.replace("linked", "changed"),
      windows: [],
    }),
  );
});

test("emoji presentation selectors can map back without rewriting the emoji", () => {
  const text = "Before 🛠️.\n\nAfter café.",
    returned = "Before 🛠.\nAfter café.";
  const result = C.validateWindows(text, {
    text: returned,
    windows: [
      {
        text: returned,
        start_index: 0,
        end_index: [...returned].length,
        label: "AI-Generated",
        class_probabilities: [0.01, 0.02, 0.97],
      },
    ],
  });
  assert.equal(text.slice(result.spans[0].start, result.spans[0].end), text);
  assert.throws(() =>
    C.validateWindows(text, {
      text: returned.replace("🛠", "🦊"),
      windows: [],
    }),
  );
});

test("Pangram word-joiner removal maps linked text and emoji to original offsets", () => {
  const text =
      "Before 🛠️.\n\nRead the linked\u2060 passage. Then another\u2060 linked passage.",
    returned =
      "Before 🛠.\nRead the linked passage. Then another linked passage.",
    phrase = "Read the linked passage. Then another linked passage.";
  const start = [...returned.slice(0, returned.indexOf(phrase))].length,
    w = {
      text: phrase,
      start_index: start,
      end_index: start + [...phrase].length,
      label: "AI-Generated",
      class_probabilities: [0.01, 0.02, 0.97],
    };
  const result = C.validateWindows(text, { text: returned, windows: [w] });
  assert.equal(
    text.slice(result.spans[0].start, result.spans[0].end),
    "Read the linked\u2060 passage. Then another\u2060 linked passage.",
  );
  assert.equal(result.normalizedPresentation, true);
  assert.throws(() =>
    C.validateWindows(text, {
      text: returned,
      windows: [{ ...w, start_index: start + 1 }],
    }),
  );
  assert.throws(() =>
    C.validateWindows(text, {
      text: returned.replace("linked", "changed"),
      windows: [],
    }),
  );
  assert.throws(() =>
    C.validateWindows(text, {
      text: returned.replace("🛠", "🦊"),
      windows: [],
    }),
  );
});
