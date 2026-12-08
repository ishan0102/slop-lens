# Slop Lens

A Chrome extension that highlights AI-generated writing with Pangram. Click once to scan as you scroll, click a highlight for details, and click again to turn it off.

https://github.com/user-attachments/assets/09720b1b-6e96-4da7-8359-05459bea91a0

## Setup

Requires Chrome, Bun, Python 3 on macOS or Linux, and your own Pangram API key.

```sh
bun install
bun run build
bun run install:local
```

In `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `extension/`. Pin Slop Lens and copy its extension ID.

```sh
cp relay/config.example.json relay/config.local.json
```

Edit the local config:

- Set `extensionId` to the ID from Chrome, `mode` to `live`, and `model` to a model available to your key, such as `pangram-4.1`.
- Set `unitCostCents` to an upper bound for a 1,000-word scan, verify `pricePer100WordsCents`, and choose your spending and request limits. Money values are in cents.
- Review Pangram's retention, billing, and terms, set the corresponding `*Reviewed` fields to `true`, then set `enabled` to `true`.

```sh
python3 relay/server.py --config relay/config.local.json
```

Enter your API key at the hidden prompt and keep the relay running. It stays on localhost, keeps the key out of the extension, and enforces your limits. Local config, credentials, and spending state are ignored by Git.

## Use

Click the toolbar on an article, feed, email, or GitHub discussion. New visible text is checked as you scroll; unchanged text reuses its result. Click a highlight for passage details. Click the X or toolbar to stop.

While enabled, extracted reading text is sent to Pangram, including private text on the page you choose. Passages under 50 words stay unchecked. PDFs aren't supported.

## Development

Built with TypeScript, WXT, and a standard-library Python relay. `bun run dev` watches changes without opening Chrome. After rebuilding, run `bun run install:local` and reload the extension.

```sh
bun run test:core
bun run test:relay
bun run test:chrome
bun run test:github
bun run test:ui
```

Browser tests use an isolated headless Chrome profile and synthetic data. They don't use API credits.
