# Web Step Guide — Chrome reviewer build

This page covers the earlier guided build. For the public 0.2.1 question panel and the filmed cloud fallback, use the [current judge installation guide](judge-install-hosted.md).

Try the Free Muni for Seniors guide on the official SFMTA website. The guide takes you to the instruction that applies to your choices and highlights both that instruction and the official link on the page.

## Install

1. Use desktop Chrome version 141 or later. Extract the ZIP.
2. Enter `chrome://extensions` in Chrome’s address bar and turn on **Developer mode**.
3. Select **Load unpacked** and open the extracted `web-step-guide` folder that contains `manifest.json`.
4. Open the official application instructions. [SFMTA Free Muni for Seniors](https://www.sfmta.com/fares/free-muni-seniors-ages-65)
5. Open **Web Step Guide** from Chrome’s Extensions menu. The suggested keyboard shortcut is `Alt+Shift+U` (`Option+Shift+U` on macOS). Chrome shows your assigned shortcut at `chrome://extensions/shortcuts`.

## Try the online route

1. Select **Get help**, choose **Online**, and answer **No** to the Senior Clipper card question. These are choices for an example applicant.
2. Select **Show my next step**, then **Show me where**. The page scrolls to the public instructions and highlights the text about proof of age and the official application link.
3. Select **Check this step**. The panel confirms what it found on the official page, then shows what to prepare and the label **Apply online now**. You can stop here without opening the form or supplying personal information.
4. To try another route, select **Change choices** and choose **By mail or drop-off**. Follow the same highlight and check steps to find the paper application.

Use `Tab` and `Shift+Tab` to move between controls, `Space` to select a choice, and `Enter` to activate a button. The guide reads the live SFMTA page, so an official page change can prevent it from confirming an instruction.

This reviewer build runs the fixed guide and A2UI steps without any account, Firebase configuration, or AI inference. The live SFMTA page requires internet access. See the source repository README for separate Firebase setup and verification.
