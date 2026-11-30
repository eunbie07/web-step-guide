# Web Step Guide — Chrome reviewer build with on-device AI

This page covers the earlier guided build. For the public 0.2.1 question panel and the filmed cloud fallback, use the [current judge installation guide](judge-install-hosted.md).

Try the guide on the official Free Muni for Seniors instructions. A compatible desktop Chrome runs the model through Firebase AI Logic on the device. This package requires no account or Firebase credentials. It can reach the public SFMTA page through normal browser navigation. Its extension pages cannot make network connections.

## Install and prepare the model

1. Extract the ZIP. In desktop Chrome, enter `chrome://extensions`, turn on **Developer mode**, and select **Load unpacked**. Open the extracted `web-step-guide` folder that contains `manifest.json`. Disable any other Web Step Guide build in this profile to avoid duplicate guides.
2. Open the [official Free Muni for Seniors page](https://www.sfmta.com/fares/free-muni-seniors-ages-65), then open **Web Step Guide (On-device AI)** from Chrome’s Extensions menu. The suggested keyboard shortcut is `Alt+Shift+U` (`Option+Shift+U` on macOS). Check `chrome://extensions/shortcuts` for the assigned shortcut.
3. Expand **AI on this device** and select **Prepare on-device AI**. Continue when the panel says **On-device AI is ready**. Chrome may download the model. Compatibility and download requirements depend on the browser, device, and available disk space. If the model is unavailable, continue using the choices on screen. [Chrome Prompt API requirements](https://developer.chrome.com/docs/ai/prompt-api)

### Use the Chrome Gemma 4 model for contest review

In a dedicated Chrome profile, open `chrome://flags/#gemma4-for-built-in-ai`, set **Gemma 4 for Built-in AI** to **Enabled**, and relaunch if your Chrome version offers that setting. Prepare the model from the extension. Chrome 158 was verified with its Gemma 4 component, version `2026.11.3.1140`. Check the installed model in `chrome://on-device-internals`. The panel reports the Firebase response source, and Chrome manages the model version separately. [Chrome model management](https://developer.chrome.com/docs/ai/understand-built-in-model-management) · [Chromium flag source](https://chromium.googlesource.com/chromium/src.git/%2B/HEAD/chrome/browser/about_flags.cc) · [Contest FAQ on enabling Gemini Nano 4 in Chrome](https://firebasehybridaihackathon.devpost.com/details/faqs)

## Try a fictional application

1. Select **Get help**, expand **Help me choose**, and enter `I want to apply online, but I only have a regular Clipper card.` Select **Suggest a choice**. The panel clears the entry while the model works.
2. The suggested choice is **Online without a registered Senior Clipper card**. Review it and select **Use this choice** or use the visible choices to change it. Select **Show my next step**. If you want a short explanation, select **Explain this step**. The response source appears under **AI on this device**.
3. Select **Show me where** to outline the proof-of-age instruction and official online application link. Select **Check this step** to see the verified preparation card. Stop at the public information page. The task ends before the form or any personal information.
4. Use **Change choices** to try the paper route. Use `Tab` and `Shift+Tab` to move between controls, `Space` to select choices, and `Enter` to activate a button.

The download and runtime depend on Chrome’s built-in model. This package covers on-device AI and the fixed guide. To test App Check and consented cloud fallback, install the separate hosted reviewer ZIP and follow its included README. [Firebase AI Logic configuration](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options)
