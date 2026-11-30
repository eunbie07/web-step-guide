# Web Step Guide

Ask a public-service page a question in your own words, then check the answer where it appears on the page. Web Step Guide runs in a desktop Chrome side panel. Its first search stays on the device.

**[Download the 0.2.2 reviewer ZIP](https://github.com/eunbie07/web-step-guide/releases/download/v0.2.2/web-step-guide-0.2.2.zip)** · [Install and reproduce the demo](docs/submission/judge-install-hosted.md) · [SHA-256](https://github.com/eunbie07/web-step-guide/releases/download/v0.2.2/web-step-guide-0.2.2.zip.sha256) · [Apache 2.0 license](LICENSE)

![Chrome displays the Firebase cloud answer alongside the highlighted SFMTA instruction for riders who do not have a registered Senior Clipper card.](docs/screenshots/04-highlight.jpg)

## Try the question from the demo

1. Extract the ZIP. In desktop Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the folder containing `manifest.json`.
2. Open the SFMTA page and select **Web Step Guide** from Chrome’s Extensions menu. Ask “I don't have a registered Senior Clipper card. What do I upload if I apply online?” Choose **Find an answer**. [SFMTA Free Muni for Seniors](https://www.sfmta.com/fares/free-muni-seniors-ages-65)
3. Choose **Review a Firebase request** to inspect the question and excerpts. **Allow once and ask** authorizes one device-first request. A model-ready profile can answer locally on the first search. With no ready native model, a matching sentence is labelled **Related passage** until a reviewed Firebase request returns an answer.
4. Choose **Show passage on page**. SFMTA’s instruction asks the rider to upload a copy or photo of a proof-of-age document. The demo ends at the highlighted instruction, before opening the application.

The panel also answers questions on other regular pages with readable text. Try asking if you can register one of IANA’s example domains. Free Muni and the San Francisco Public Library have additional step-by-step guides. [IANA Example Domains](https://www.iana.org/help/example-domains) · [Chrome screenshot gallery](docs/screenshots/README.md)

## How the answer reaches the page

- The extension reads a bounded selection of visible text in the active tab. It excludes form inputs, hidden text and embedded frames. Firebase AI Logic calls the Chrome model when it is ready. Otherwise, the extension searches for matching words on the device and labels a match **Related passage**. That step needs no model or cloud request.
- A reader can open a sharing preview with their question and up to four exact excerpts. After one-time consent, a hosted frame uses reCAPTCHA Enterprise App Check and calls Firebase AI Logic with `PREFER_ON_DEVICE`. The panel labels the returned path using the SDK’s inference source. [Firebase runtime](reviewer/source/host.mjs) · [On-device runtime](reviewer/source/local.mjs) · [Request and response format](reviewer/extension/ask/contract.mjs)
- The model selects a passage. Before highlighting, the extension checks that the selected text is still there in the active document. Switching tabs or navigating clears the result. [Panel controller](reviewer/extension/ask/panel.mjs) · [Page reader](reviewer/extension/ask/reader.js)

In two English Chrome profiles, the same 0.2.2 ZIP highlighted the proof-of-age instruction after an on-device Firebase response and after a consented cloud response. The cloud test sent no requests to the reviewer host, App Check or model endpoints before consent. One earlier App Check attempt returned HTTP 403. Independent use by older riders has yet to be observed. [Release evidence](docs/reviewer-verification.json)

## Build the reviewer release

Use Node.js 24.12 or newer, npm, and Python 3 for ZIP packaging. From the repository root:

```sh
npm ci
npm test
npm run package:reviewer
```

Load `dist/` in Chrome or use `output/web-step-guide-0.2.2.zip`. The release archive has SHA-256 `fd9e8e086c8fc2d8844f82f4af0c06453015cca43a74229ee1147badb1cc0a22`. To build the unpacked extension and hosted assets without creating a ZIP, use `npm run build`.

The reviewer build uses the existing Firebase Hosting service. Judges can run the extension without a Firebase account, payment method or personal API key. The hosted frame serves the v1 protocol. For a byte-for-byte rebuild of the deployed frame, build commit `4641d0d03057c25dabae697ee318b24d22855ab3` with its lockfile. Its `ask-v1.js` SHA-256 is `978e36bd3d15207b6b33877f877ec1d5523012ca4819b28ed7aec8cbf993eb3a`. The 0.2.2 build produces equivalent frame code with different minified variable names. Operators hosting their own copy must configure a Firebase web app and reCAPTCHA Enterprise site key. [Hosted frame source](https://github.com/eunbie07/web-step-guide/blob/4641d0d03057c25dabae697ee318b24d22855ab3/reviewer/source/host.mjs) · [Configuration example](review/firebase-config.example.js)

The project uses Apache 2.0. Third-party dependencies have their own notices. [Project license](LICENSE) · [Bundled notices](reviewer/extension/THIRD_PARTY_NOTICES.txt)
