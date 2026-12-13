# Where an SRT caption file can be used (2026-12-13)

In the launch build, captions leave Promptly only as an `.srt` file (burn-in is OFF). The in-app
Help FAQ ("What can I do with the SRT captions file?", B41) names only the places below, each backed
by the platform's own public documentation. Checked on 2026-12-13 from public help pages; menus
move, so re-check before quoting steps in support replies.

## Accept an uploaded SRT file

| Where | What the public docs say | Source |
| --- | --- | --- |
| YouTube | SubRip (`.srt`) is a supported caption format (basic SRT, plain UTF-8, no style markup). Upload in YouTube Studio › Subtitles. | [YouTube Help: Supported subtitle and closed caption files](https://support.google.com/youtube/answer/2734698) |
| Facebook | Videos accept an uploaded SRT file under Subtitles & Captions. The file name must end in a language code, e.g. `video.en_US.srt`, or Facebook rejects it. | [Illinois State University: Adding captions to Facebook videos](https://help.illinoisstate.edu/accessibility/website-and-digital/accessible-social-media/adding-captions-to-facebook-videos) (Facebook's own help pages need a login; the file-name rule is the error text Facebook shows) |
| LinkedIn | Closed captions can be added when sharing a video on desktop by attaching an SRT file. | [LinkedIn Help: Add closed captions to videos](https://www.linkedin.com/help/linkedin/answer/93997) |
| X | "Upload caption file (.srt)" under a video in a post; the help page notes this is on the web (x.com). | [X Help: How to upload caption (.srt) file to Posts](https://help.x.com/en/using-x/upload-caption-srt-file) |
| Vimeo | Supports SRT and WebVTT caption and subtitle files (UTF-8). | [Vimeo Help: How to add captions or subtitles to your video](https://help.vimeo.com/hc/en-us/articles/21956884955537-How-to-add-captions-or-subtitles-to-your-video) |

## Import an SRT file into a video editor

| Editor | What the public docs say | Source |
| --- | --- | --- |
| CapCut (desktop and web) | Captions › Import file accepts `.srt`. The CapCut help page says the mobile app does not import subtitle files. | [CapCut Help: How do I import subtitles?](https://www.capcut.com/help/how-to-import-subtitles) |
| Final Cut Pro (Mac) | Imports SRT (SubRip Text) captions. | [Apple: Final Cut Pro User Guide, SRT](https://support.apple.com/guide/final-cut-pro/aside/ver5fb39ec7b/mac) |

## Not claimed

- **TikTok and Instagram Reels:** no public help page was found that lets a creator attach an SRT
  file to an ordinary post in the app (TikTok's developer API has a subtitle endpoint for other
  workflows). The FAQ therefore does not name them. A creator who posts there can add captions
  with the platform's own caption tools or in a desktop editor before posting.
- **DaVinci Resolve and Premiere Pro** also import SRT according to third-party guides, but no
  official page was checked today, so the FAQ does not name them.

## Notes for support replies

- Facebook needs the language code in the file name (`take.en_US.srt`). Promptly's exported file
  name does not contain one, so a creator may need to rename the file first.
- Captions uploaded as a file are shown only when the viewer turns captions on (X says this
  explicitly). They are not drawn into the video.
