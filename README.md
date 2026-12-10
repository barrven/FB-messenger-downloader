# FB-Messenger Media Downloader (`messenger-media-downloader.js`)

This browser script downloads full-resolution photos and videos from a Facebook Messenger chat over a specified date range, naming each file by the date it was sent and the sender's name. Everything executes locally as JavaScript inside the Messenger page in Chrome—no data is sent to external servers, and files download directly from Facebook's servers to your computer.

---

## How the Script Works

The script runs in six sequential stages inside the active Messenger tab:

1. **Reading the media panel:** The script scrolls through the chat's **Media, files and links** panel a bit at a time, reading hidden accessibility labels on each thumbnail (e.g., *View photo sent on December 1, 2026, 7:17 PM* or relative timestamps like *Wednesday 10:44pm*) until it passes your target start date.
2. **Collecting full-size download links:** Because media panel thumbnails are small (~480px) previews, the script opens the newest item in the full-screen viewer and steps backward through the items using the **Previous** button, capturing the direct download URL for each full-resolution file.
3. **Matching viewer items to thumbnails:** Because the full-screen viewer can order same-minute items differently than the media panel—and includes animated GIFs that the media panel omits—the script matches items by internal file name rather than position:
* **Photos** share the exact file name of their panel thumbnail.
* **Videos** have distinct video file names, so the script matches them via their viewer preview image, which shares the thumbnail's file name.
* Unmatched items (such as GIFs) are skipped.


4. **Identifying senders:** Each media panel thumbnail links to its corresponding message ID. The script closes the viewer and scrolls back through the main chat history (handling narrow windows by clicking the panel's **Back** button if the chat pane is hidden) to match message IDs and read sender names from the avatars beside each message. Your own messages—labeled "You" by Messenger—use the `myName` setting.
5. **Generating file names:** Files are named by date and sender, with numbered suffixes for multiple items sent on the same day:
```text
2026-11-30_jane_doe.jpg
2026-11-30_jane_doe_2.jpg        ← second item sent that day
2026-11-08_john_smith.jpg        ← item you sent

```


6. **Saving directly to disk:** Standard web downloads cannot target specific subfolders, so the script uses Chrome's **File System Access API**. It injects a blue button onto the page (since Chrome requires a direct user click to open a folder picker), creates your target folder if it does not already exist (ignoring capitalization), and downloads files in parallel batches with up to three automatic retries per file.



---

## Setup and Usage

### One-Time Setup: Save as a Chrome Snippet

Saving the script as a DevTools Snippet stores it in Chrome so you do not have to paste the code every time:

1. Open `messenger.com` in Chrome and press **F12** to open DevTools.
2. Go to the **Sources** tab, open **Snippets** in the left pane (click `»` if hidden), and click **+ New snippet**.
3. Name it *Messenger media downloader*, paste the contents of `messenger-media-downloader.js`, and press **Ctrl+S** to save.



### Running a Download

1. Open the target chat on `messenger.com` in Chrome.
2. Click the chat info icon **(i)**, select **Media, files and links**, and stay on the **Media** tab (ensure the full-screen photo viewer is closed).
3. Press **F12**, navigate to **Sources → Snippets**, and open your snippet.
4. Update the `SETTINGS` block at the top of the script and press **Ctrl+S**.
5. Press **Ctrl+Enter** to run the script. A status overlay will appear at the top of the page while the script scrolls the media panel, steps through the viewer, and scans chat history. Keep the tab visible until the blue button appears.
6. Click the blue **Save … → choose a folder** button, select a destination (such as **Downloads**), click **Select Folder**, and click **Edit files** when Chrome prompts for permission.
7. Wait for the green **Done** status. If the button turns orange, some downloads failed—click it again to retry only the failed files.



(Alternatively, you can paste the script directly into the DevTools **Console** tab and press **Enter**. Chrome will prompt you to type `allow pasting` the first time you do this.)

### Running via Claude

If you use the Claude side panel in Chrome, you can open it on the Messenger tab, attach `messenger-media-downloader.js`, and ask Claude to run it with your preferred date range and folder name.

---

## Configuration Settings

| Setting | Description | Example |
| --- | --- | --- |
| `from` | First date to include (`YYYY-MM-DD`) | `'2027-01-01'` |
| `to` | Last date to include (`YYYY-MM-DD`) | `'2027-06-30'` |
| `folderName` | Subfolder created inside your chosen directory (if the chosen folder already shares this name, files save directly into it) | `'myChat 2027'` |
| `myName` | Name used in filenames for items you sent (leave as `''` to use your first name) | `'John Smith'` |
| `photos` / `videos` | Set either to `false` to exclude that media type | `videos: false` |
| `dryRun` | When `true`, scans and lists all matching files in the Console without downloading anything | `true` |
| `verbose` | When `true`, logs detailed step-by-step progress to the Console; `false` logs only results, warnings, and errors | `true` |
| `parallelDownloads` | Number of files downloaded simultaneously | `3`

 |

> **Tip:** For large chats, run the script with `dryRun: true` first to verify the file count and date range before downloading.
> 
> 

---

## Limitations and Notes

* **Keep the tab visible:** Chrome throttles background tabs, which significantly slows down scrolling and viewer navigation.
* **Download URLs expire:** Some Facebook CDN links expire within roughly 36 hours. Save your files promptly once the scan finishes, or re-run the script if too much time passes.
* **File system timestamps:** Your operating system sets each file's "Date modified" to the download time rather than the send date, which is why the send date is embedded in the filename.
* **Scope:** The script only captures items in the **Media** tab (photos and videos); it ignores the **Files** and **Links** tabs as well as GIFs and stickers.
* **Sender identification:** If two participants in a chat share the same first name, the script falls back to using only the first name. Any file whose original chat message cannot be located is labeled `unknown` and logged in the Console.
* **UI dependency:** The script relies on Messenger's English-language accessibility labels and DOM structure (as of December 2026). Future Messenger UI updates may require updating the script's selectors.



---

## Console Logs & Troubleshooting

With `verbose: true` (default), the script outputs collapsible log groups in the DevTools Console for all six stages, each prefixed with a timestamp and elapsed seconds (e.g., `[media 3:39:23 PM +15.6s]`). Warnings and errors always appear regardless of the `verbose` setting. To copy the full log to your clipboard for debugging, run:

```javascript
copy(__messengerMedia.logLines.join('\n'))

```

| Issue / Message | Resolution |
| --- | --- |
| *Stopped: A photo is open in the viewer* | Close the full-screen viewer (`X` at top left) and run the script again. |
| *Stopped: Open the chat's "Media, files and links" panel* | Open the chat info sidebar, switch to the **Media** tab, and re-run. |
| Low item count or slow scan | Ensure the Messenger tab stays in the foreground and check the Console for unreadable label warnings. |
| Many files named `unknown` | Widen the browser window so Messenger displays the chat and media panes simultaneously, then re-run. |
| *Folder not chosen* | Click the blue save button again and select a destination folder. |
| Chrome blocks folder ("contains system files") | Choose or create a standard subfolder (such as `Downloads\myChat`) rather than a root or system directory. |
| Orange button (partial download failure) | Click the button to retry failed files. If links have expired, re-run the script from the beginning. |
| Red errors or zero items found | Messenger's page layout may have changed; copy the Console log and update the script selectors.

 |
