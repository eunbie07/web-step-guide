# Try Web Step Guide 0.2.2 in desktop Chrome

This exercise uses a fictional rider. It ends at the official instruction, before opening an application or sharing personal documents.

## Install

1. Download and extract the reviewer ZIP. [Download 0.2.2](https://github.com/eunbie07/web-step-guide/releases/download/v0.2.2/web-step-guide-0.2.2.zip) · [SHA-256](https://github.com/eunbie07/web-step-guide/releases/download/v0.2.2/web-step-guide-0.2.2.zip.sha256)
2. In a regular desktop Chrome profile, open `chrome://extensions`, turn on **Developer mode**, select **Load unpacked**, and choose the extracted `web-step-guide-0.2.2` folder that contains `manifest.json`. Check that Chrome lists **Web Step Guide 0.2.2**. The reviewer walkthrough uses Chrome in English.
3. Open the official page in the active tab. From Chrome’s **Extensions** menu select **Web Step Guide** to open **Ask this page**. [SFMTA Free Muni for Seniors](https://www.sfmta.com/fares/free-muni-seniors-ages-65)

## Ask and check the source

Enter this question and choose **Find an answer**.

> I don't have a registered Senior Clipper card. What do I upload if I apply online?

- **On a model-ready profile**, the heading **Answer from the text · Firebase on device** identifies a local Firebase answer. This path needs no cloud consent. To prepare an eligible Chrome installation, enable the **Gemma 4 for Built-in AI** flag, relaunch Chrome and complete the model download. A fresh profile may need time to become ready. [Event setup FAQ](https://firebasehybridaihackathon.devpost.com/details/faqs) · [Chrome hardware and storage requirements](https://developer.chrome.com/docs/ai/get-started#required_hardware)
- **On a profile without a ready model**, **Related passage** identifies a word match. Choose **Review a Firebase request** to inspect the question and up to four excerpts. Close it to keep the search local, or choose **Allow once and ask**. With cloud fallback, the result is headed **Answer from the text · Firebase cloud**. No account, payment method, personal API key or debug token is needed.

Choose **Show passage on page**. Check both the condition about the card and the document in the highlighted instruction. The expected source text is:

> If you do not have a registered Senior Clipper card, upload a copy or photo of a proof of age document.

## If your screen looks different

- If the panel cannot read the page, return to the SFMTA tab and open the extension from its toolbar action. Form fields, embedded frames and hidden text are outside the search.
- If the page changes, ask again. The extension checks that the quoted source still matches the active document.
- If the cloud request fails, the local result remains available. Free-tier quota and connectivity can affect that request.
- To try a different page, activate Web Step Guide from the toolbar on that tab and ask about its visible text.

The default keyboard shortcut is **Alt+Shift+U** (**Option+Shift+U** on macOS) when available. Press **Escape** to close the panel.
