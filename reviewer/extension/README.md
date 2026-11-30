# Web Step Guide 0.2.1

Ask a question about the current tab, check the passage in its original context, and continue into a reviewed guide where one is available. This is the desktop Chrome reviewer build with consent-based Firebase question sharing. The existing 0.1.5 release has the same extension ID. Use a separate Chrome profile to try this version alongside it.

## Try the extension

1. Unzip `web-step-guide-0.2.1.zip`. Open `chrome://extensions` in desktop Chrome 141 or later. Enable **Developer mode**, select **Load unpacked**, and select the extracted folder containing `manifest.json`.
2. Open a regular web page and select the **Web Step Guide** toolbar action (default shortcut **Alt+Shift+U**, **Option+Shift+U** on Mac). Type a question in the side panel and choose **Find an answer**.
3. Select **Show passage on page** to go to the source. A change to the selected text, document, or active tab clears the result. Press **Escape** to close the questions panel. Labels follow the Chrome interface language (English or Korean). Quotes preserve the source language.
4. Try the [Free Muni for Seniors page](https://www.sfmta.com/fares/free-muni-seniors-ages-65). Ask “If I apply online without a registered Senior Clipper card, what do I need to upload as proof of age?” Check the original passage. Select **Continue with the Free Muni guide**, **Online**, **No**, **Show my next step**, **Show me where**, then **Check this step**. The guide checks the official instruction and application link and shows the preparation. You can return with **Ask this page**.
5. On the [SFPL locations page](https://sfpl.org/locations), choose **Find Main Library hours step by step**. Open the highlighted **Quick View** yourself. The guide reads Saturday hours from the opened Main Library dialog.

## How answers work

The questions panel checks a bounded selection of visible text on the active page. It omits forms, editable fields, hidden content and embedded frames. A local result can come from Firebase AI Logic if the Chrome language model is already available, the bundled English MobileBERT reading model, or word matching. The heading identifies the path that produced the quote. The word-matching path can return a related passage even when it does not directly answer the question. The panel checks the quote’s source before displaying it and checks it again before highlighting the paragraph. A match confirms where words appear. It does not establish that the answer is complete or that a benefit applicant is eligible.

## Try the automatic cloud fallback

Use a fresh desktop Chrome profile. On the Free Muni page, select the extension toolbar icon, then type your own question of up to 200 characters. For example, “Without a registered Senior Clipper card, what document do I need to upload when applying online?” Choose **Find an answer**. Your initial search runs locally.

Open **Review a Firebase request** to see your question and up to four exact excerpts. Only use public, non-sensitive questions and excerpts for this demo. Closing this preview before sending keeps the search local. Choose **Allow once and ask** to run one Firebase request. Firebase tries the native device model first and automatically uses the cloud if it is unavailable. The heading shows the source of the answer. Select **Show passage on page** to highlight the original paragraph. If Firebase cannot find a supporting excerpt, change your question and try again. Free-tier quota and network availability can affect individual requests. No reviewer login, payment method or developer token is required.

The guide for reviewed tasks uses a separate opt-in explanation. Model and runtime licenses are included in THIRD_PARTY_NOTICES.txt and ask/vendor/.
