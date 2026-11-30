# Web Step Guide — Chrome reviewer build

Use this build to prepare for Free Muni for Seniors on the official SFMTA page. It uses Firebase AI Logic for an optional explanation of the checked step. The cloud path uses reCAPTCHA App Check. A written question in **Help me choose** stays on the device.

## Install and open the guide

1. Extract the ZIP. In desktop Chrome, open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select the extracted `web-step-guide` folder that contains `manifest.json`. If you ran `npm run build:review` from source, select `dist-review/extension`.
2. Open the [official Free Muni for Seniors page](https://www.sfmta.com/fares/free-muni-seniors-ages-65). Select **Web Step Guide (Reviewer App Check Pilot)** from Chrome's Extensions menu.
3. Select **Get help**. For this example, imagine you own a regular Clipper card and want to apply online. Choose **Online** and **No** for having a registered Senior Clipper card. If you want to try the optional written question, follow the next paragraph before choosing **Show my next step**.

With the English on-device model ready and the choices visible, open **Help me choose**. Enter “I have a blue Clipper card and want to apply online. Is it the right card?” and select **Suggest a choice**. If prompted to clarify, select **Review online card choices**. The guide selects **I’m not sure** and waits for your answer. For the fictional applicant who only has a regular card, select **No**. You can change any suggestion yourself. [Clipper card registration](https://www.clippercard.com/register.html)

Select **Show my next step**. To request an explanation, use **AI connection test** while this step is open. Select **Show me where** to highlight the official instruction and link, then **Check this step** to see the preparation card. Stop on the public information page. **Change choices** returns you to the card question.

The guide follows your Chrome font-size preference. You can navigate the panel with `Tab` and `Shift+Tab`, select a choice with `Space`, and activate a button with `Enter`.

## Verify the response source

1. In a compatible profile with an English model ready, choose **On this device only** in **AI connection test** and select **Get an AI explanation** while the step is open. Look for **Response source: ON_DEVICE**. To prepare a model, select **Prepare on-device AI** and wait for readiness. Chrome may download model files. For the contest’s Gemini Nano 4 configuration, enable **Gemma 4 for Built-in AI** at `chrome://flags/#gemma4-for-built-in-ai` in a compatible profile and relaunch if prompted. The tested Chrome 158 profile used that setting. [Contest FAQ](https://firebasehybridaihackathon.devpost.com/details/faqs) · [Chrome Prompt API requirements](https://developer.chrome.com/docs/ai/prompt-api)
2. To test fallback, open a fresh Chrome profile without a ready English model. In that profile, repeat the unpacked installation, open the official page and extension, and select **Get help** → **Online** → **No** → **Show my next step**.
3. Expand **AI connection test**. Choose **On this device when available** under **Where to run**, read and check **Allow sending the reviewed step to Firebase**, then select **Get an AI explanation**. Look for **Response source: IN_CLOUD**. To test a direct cloud request, select **Cloud only** and request the explanation again. The hosted path uses App Check and requires no reviewer sign-in or debug token.
4. Choose **Show me where** and **Check this step** to finish the guide. Use **Change choices** to try the paper route. The fixed guide also works if AI is unavailable.
