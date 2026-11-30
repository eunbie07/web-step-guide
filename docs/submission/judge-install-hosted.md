# Try Web Step Guide 0.2.1 in desktop Chrome

You will ask San Francisco’s Free Muni page a question, review what Firebase may receive, and check the answer against the original instruction. Stop when the passage is highlighted. The exercise uses a fictional rider and requires no personal information, application, login, payment method, or API key.

## 1. Install the reviewer build

1. Use a fresh, regular desktop Chrome profile. Chrome 141 or later can install the extension. The demo ran in Chrome 159.0.8154.33 with an English interface.
2. Download and unzip the reviewer archive. It contains a folder named `web-step-guide-0.2.1` with `manifest.json` inside. [Download the public ZIP](https://web-step-guide-cloud-test.web.app/downloads/web-step-guide-0.2.1.zip)
3. Open `chrome://extensions`. Turn on **Developer mode**, choose **Load unpacked**, and select that folder. Look for **Web Step Guide** version **0.2.1**.

If you already have a 0.2.1 preview, use the download above in the new profile. The archive used in the video has SHA-256 `d3f6dd86ab84e1f527d07b3e6b64868328614932917fa1674c53ecf056377c18`. [Published checksum](https://web-step-guide-cloud-test.web.app/downloads/web-step-guide-0.2.1.zip.sha256)

## 2. Reproduce the video

1. Open the official Free Muni page. With that tab active, open Chrome’s **Extensions** menu and select **Web Step Guide**. The side panel opens to **Ask this page**. [SFMTA Free Muni for Seniors](https://www.sfmta.com/fares/free-muni-seniors-ages-65)
2. Enter the question below under **Your question**. Choose **Find an answer** and wait for the first result. This search runs locally. A result labelled **Related passage** is a word match.

   > I don't have a registered Senior Clipper card. What do I upload if I apply online?

3. Choose **Review a Firebase request**. Read the question and the proposed excerpts. The video shows four. To keep the local result, close the preview without sending. To follow the demo, choose **Allow once and ask**. Consent applies only to this question and these excerpts for this request.
4. Check the heading above the returned passage. When the native model is unavailable and cloud fallback succeeds, it reads **Answer from the text · Firebase cloud**. On a model-ready profile, **Answer from the text · Firebase on device** is also a valid outcome for this request.
5. Choose **Show passage on page**. On the SFMTA page, the highlighted instruction should say:

   > If you do not have a registered Senior Clipper card, upload a copy or photo of a proof of age document.

   Check the condition about the card and the document to prepare. That completes the demo. [Original SFMTA instruction under the online option](https://www.sfmta.com/fares/free-muni-seniors-ages-65)

**Video landmarks.** At 0:20 the reader reviews the excerpts, at 0:26 they allow one request, at 0:34 the panel identifies Firebase cloud, and at 0:41 they select the passage. These are playback positions in the edited demo.

## 3. Try your own question

On another regular webpage, activate **Web Step Guide** from the toolbar again and ask a question about visible text. For a second reproducible example, open IANA’s page and ask “Can our organization register or transfer one of these example domains for our own use?” Choose **Show passage on page** and look for the sentence saying the domains are unavailable for registration or transfer. [IANA Example Domains](https://www.iana.org/help/example-domains)

## If your screen looks different

- **The panel cannot read the page.** Return to the SFMTA tab and open the extension from its toolbar action. Text inside forms, images and embedded frames is outside the search.
- **The page changed or the highlight disappeared.** Ask again on the active tab. The extension checks that the source still matches before showing it.
- **Firebase could not answer.** The local result remains available. Check the connection and retry the reviewed request once. Free-tier quota can affect the cloud path. A local result or **Firebase on device** does not confirm a cloud fallback.
- **No passage supports your question.** Try a shorter question with wording from the page. For the filmed case, use the question in step 2 on the English SFMTA page.

You can also open the panel using **Alt+Shift+U** (**Option+Shift+U** on macOS) if Chrome has assigned the default shortcut. Press **Escape** to close it.
