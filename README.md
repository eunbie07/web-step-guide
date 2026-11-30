# Web Step Guide

> Source release rehearsal draft. The included [LICENSE](LICENSE) contains the proposed Apache-2.0 text pending the project owner’s approval. Confirm the release and license before distributing this draft.

Web Step Guide is a Chrome extension that helps people prepare for Free Muni for Seniors. It shows one step at a time, highlights the matching instruction on the official site, and confirms the preparation and route against what the page currently shows. It also guides visitors to Saturday hours for the San Francisco Main Library.

## Build and install

Use Node.js 24.12 or newer and desktop Chrome 141 or newer. In the extracted source folder, run these commands.

```sh
npm ci
npm test
npm run build
```

In Chrome, enter `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select `dist/`. Open **Web Step Guide** from the Extensions menu. The suggested keyboard shortcut is `Alt+Shift+U` (`Option+Shift+U` on macOS). Chrome shows your assigned shortcut at `chrome://extensions/shortcuts`.

## Try Free Muni for Seniors

1. Open the official instructions and select **Get help** in the extension panel. [SFMTA Free Muni for Seniors](https://www.sfmta.com/fares/free-muni-seniors-ages-65)
2. For a fictional applicant, choose **Online** and **No** for the registered Senior Clipper card question.
3. Select **Show my next step**, then **Show me where**. Look for the highlighted proof-of-age instruction and official application link.
4. Select **Check this step** to confirm what to prepare. Stop at the public instructions. You can try another route with **Change choices**.

Use `Tab` and `Shift+Tab` to navigate controls, `Space` to choose an option, and `Enter` to activate a button. The extension checks the live page and can pause guidance if it cannot confirm the instruction. [Fixed build quick start](docs/submission/judge-install.md)

For a local practice run, start `npm run demo` and open the practice page. Try **Get help**, **Show me where**, and the highlighted **Show opening hours** button on the page. [Practice page](http://127.0.0.1:4173/practice.html)

## Build the reviewer packages

The packaging commands use `zip` and `unzip` and write both the archives and their SHA-256 checksums to `output/`.

```sh
npm run package:judge
npm run package:judge:local
npm run package:judge:hosted
```

The standard build runs the fixed guide and bundled A2UI step cards. The on-device reviewer build uses Firebase AI Logic with Chrome’s built-in English model on compatible devices. It can suggest a route from a brief fictional description or explain the current step before you select **Check this step**. The extension pages block network connections in that build. Chrome can load the public site and prepare its model separately. [On-device quick start](docs/submission/judge-install-local.md)

The hosted reviewer build adds a separate HTTPS frame for consented AI explanations through Firebase AI Logic and reCAPTCHA App Check. A reviewer can use the current Firebase Hosting endpoint by installing the ZIP. To build the unpacked extension and Hosting files locally, run `npm run build:review`. It writes the extension, the frame assets, and Firebase Hosting configuration to `dist-review/`. [Hosted reviewer quick start](docs/submission/judge-install-hosted.md)

The source includes the extension's public identity key and the HTTPS origin so every rebuild can open the same frame. The Hosting operator provides `dist-review/site/review-config.js` separately, based on the example below, with a domain-restricted Firebase browser key and reCAPTCHA web site key for the reviewer app. That runtime configuration is kept on the Hosting origin. Building the app runs locally. [Hosting configuration example](review/firebase-config.example.js) · [Firebase App Check setup](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)

## Test and configure Firebase

The unit tests cover task and evidence checks, the Firebase adapter, and the route suggestion. Run `npm run test:chrome` for the local practice flow in a native Chrome panel, `npm run test:chrome:muni` or `npm run test:chrome:sfpl` for a live public page, and `npm run test:chrome:firebase` or `npm run test:chrome:muni-question` for the respective synthetic integration checks. The native harness starts the practice server when needed, so stop any manually started practice server before running it.

The separate private development build includes settings to test cloud inference and automatic fallback. Set up a Firebase Web app with Firebase AI Logic and development App Check. Copy `firebase.example.json` to `firebase.local.json`, fill in the Web app configuration and supported cloud model, then run `GUIDE_FIREBASE_DEBUG=1 npm run build`. Load `dist-debug/` in a dedicated development profile. Follow Firebase’s debug provider guide to register a token privately for that profile. [Firebase AI Logic](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started) · [Development App Check](https://firebase.google.com/docs/app-check/web/debug-provider)

The native inference checks can report whether a response came from `ON_DEVICE` or `IN_CLOUD`. `--local` requires a ready English model, `--cloud` requires a working cloud configuration, and `--fallback` requires a profile where Chrome reports the local model unavailable. Running `--cloud` or `--fallback` allows the test to send reviewed task context to your configured Firebase project. [Live test runner](tests/firebase-live.mjs)

```sh
node tests/firebase-live.mjs --local
node tests/firebase-live.mjs --cloud
node tests/firebase-live.mjs --fallback
```
