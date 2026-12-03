# Daily Bible-story reel: how to run it

This is the full procedure for one daily run. Every day the run creates **one new** English Bible-story reel in the silhouette style, then schedules it in Metricool for Facebook, Instagram, TikTok and YouTube Shorts. It publishes **automatically, with no human review**, as the owner asked.

Tools needed: the ElevenLabs connector (`creative_*`), the Metricool connector, Bash with ffmpeg and Python (Pillow and numpy), and git push access to this repo.

---

## 0. Prepare

```bash
cd /home/user/bible-story-reels && git pull --ff-only origin main
TODAY=$(TZ=Asia/Jakarta date +%F)
```

- Read `posted.json`. **Do not repeat** a story that is already in it, in either language (entries before 2026-12-04 are Indonesian slugs of the same stories, e.g. `yunus-dan-ikan-besar` = Jonah).
- If `posted.json` already has an entry for `$TODAY`, stop: today is done.

## 1. Choose a story and write the script

- **Take the first title in `queue.json`** and remove it from the queue in the same commit. The *new* first title is tomorrow's story; tease it in the closing scene. If the queue has fewer than 5 titles left, append new ones that are not in `posted.json`. (Otherwise) pick a well-known Bible story that is not in `posted.json`. Vary it: alternate Old and New Testament, and mix stories, parables and miracles. Ideas: Nuh & bahtera, Abraham & Ishak, Yusuf dijual saudaranya, Musa & semak menyala, Laut Teberau terbelah, Tembok Yerikho, Gideon & 300 orang, Simson, Rut & Naomi, Samuel dipanggil Tuhan, Elia & nabi Baal, Daniel di gua singa, Sadrakh Mesakh Abednego, Yunus & ikan besar, Ester, Kelahiran Yesus, Yesus meredakan badai, Yesus memberi makan 5000 orang, Petrus berjalan di atas air, Zakheus, Anak yang hilang, Orang Samaria yang baik hati, Lazarus dibangkitkan, Perjamuan terakhir, Penyaliban, Kebangkitan, Saulus bertobat, and so on.
- Language: **English** (the owner switched every platform to English on 2026-12-03). Stay faithful to the Bible text; quote verses in the wording of the **World English Bible (WEB)**, which is public domain. Do not quote NIV/ESV/NLT word for word. Do not add details that are not in the Bible.
- Length: **12–14 scenes**, total narration **160–180 words** (the English voice runs about 0.4 s per word; 173 words gave an 81 s video) (keep the final video UNDER 90 seconds, because Facebook Reels may reject longer videos).
- Structure. The owner wants every video to have **a strong hook** and **real understanding for the viewer**:
  1. **HOOK, scene 1 (3–5 s, no title yet).** One or two short sentences that stop the scroll. Use one of these patterns, and vary them from day to day:
     - a shocking contrast ("The whole world laughed at him. He kept building anyway.")
     - a direct question to the viewer ("Ever felt like your prayers go unanswered?")
     - a surprising fact ("The wisest king who ever lived… ended up worshipping idols.")
     - "what would you do" ("Stop praying, or be thrown to the lions. What would you choose?")
     Put the hook ON SCREEN as big text: a `headline` with style `hook` (and `hook_accent` for the key word), `headline_y` about 420. Its `subtitle` can be a short line. Never start with "Once upon a time" or with the title.
  2. **TITLE, scene 2.** The title card (`big`, `small`, `accent`, `ref`) on the first story beat.
  3. **The story**, scene by scene, as short narrative sentences that build tension.
  4. **The climax.**
  5. **UNDERSTANDING, 2–3 scenes.** This is what the viewer takes home. Each scene gets a `headline` that starts with a `label` (orange, e.g. "THE CONTEXT", "THE MEANING", "FOR YOUR LIFE") and continues with a `point` (one short line):
     - **Context or meaning:** explain something the viewer may not know, for example why it mattered then, what a word means, or the cultural background. Keep it accurate to the Bible; do not invent history.
     - **The lesson:** the one truth of this story, said plainly.
     - **Application:** one concrete thing to do today ("Today, try…"), something practical, not preachy.
  6. **The closing scene:** the key verse (`statement` plus `ref`), then a specific question to the viewer plus "Tell us in the comments."
  7. **Follow teaser, the last line of the closing narration.** Example: "Tomorrow: Peter walks on water. Follow so you don't miss it." Use the next title in `queue.json`. Followers are the main monetization requirement, so never skip this.
  - Speak directly to the viewer with "you". Keep every sentence short enough to read in one breath.
- The cover pill reads "BIBLE STORY" by default.
- Write it to `stories/<slug>.json` using the format below. **Copy `stories/woman-who-touched-jesus-cloak.json` as the model** (the older stories are the Indonesian versions).

### Story JSON format

```jsonc
{
  "slug": "noah-and-the-ark",           // lowercase-with-dashes, unique
  "title": "Noah and the Ark",
  "reference": "Genesis 6–9",
  "scenes": [
    {
      "text": "Narration spoken for this scene (1–2 sentences).",
      "subtitle": "(optional) on-screen text if it should differ from text",
      "bg": "dusk|night|dawn|desert|sea|storm|golden",
      "terrain": "mountains|valley|plain|desert|sea|hill",
      "camera": "push|pull|pan_left|pan_right|static",   // optional
      "sun_x": 0.5, "stars": false, "rays": false, "clouds": false, "rainbow": false, "parted": false,  // optional (parted = Red Sea walls of water)
      "headline": [ {"text": "NOAH", "style": "big"}, {"text": "and the", "style": "small"},
                    {"text": "ARK", "style": "accent"}, {"text": "GENESIS 6–9", "style": "ref"} ],
      "elements": [ {"type": "person", "x": 0.3, "size": 1.0, "pose": "stand", "props": ["staff"], "facing": 1} ]
    }
  ],
  "caption": "Hook line, 1–2 lines of the lesson, the verse, the question, the series line, then a hashtag paragraph",
  "tags": ["#StoryTag1", "#StoryTag2", "#StoryTag3"],   // story-specific; captions.py adds the generic ones per platform
  "youtube_title": "Max 90 chars, ends with #shorts",
  "youtube_tags": ["...", "..."]
}
```

- **`headline` styles:**
  - `hook` and `hook_accent` for scene 1.
  - `big`, `accent` (orange), `small` and `ref` for the title card.
  - `label` (an orange section tag) plus `point` for the understanding scenes.
  - `statement` plus `ref` for the closing verse.
  - Use headlines only on the hook, title, understanding and closing scenes.
- **Element types:**
  - `person` and `giant` take `pose`, `props` and `facing`.
  - `fallen_giant`, `lying` (a sleeping or lying person), `sheep`, `tent`, `palm`, `tree`, `boat`, `ark`, `cross`, `tomb` (`"open": false` for sealed), `city`, `tower`, `fire` (coloured), `bush`, `well`, `manger` and `lion` stand on the ground.
  - `fish`, `dove`, `star` and `stone` float; give them `"y"` from 0 to 1.
- **Poses:** `stand`, `arms_up`, `praise`, `pray`, `point`, `sling`, `kneel`.
- **Props:** `staff`, `spear`, `sword`, `shield`, `crown`, `sling`, `tablets`, `basket`, `child`, `beard`.
- **Layout:**
  - `x` runs from 0 to 1 across the frame, and `size` 1.0 is about 300 px tall. Keep figures within x 0.12–0.88.
  - Use `dy` (pixels) to raise an element, e.g. `-250` to put a figure on top of a `hill`.
  - Keep the first scene's figures low or small, so the title card at the top stays readable.
- Use varied backgrounds and cameras across scenes, and make the visuals match the text.

## 2. Narration (ElevenLabs)

- Create one flow: `creative_create_flow` with the name `Reel <slug>`.
- For **each scene**, call `creative_generate_speech`:
  - `voice_id` = `z6zqEwo6ZfPIjLgH6K2P` (Michael – Warm, Deep & Expressive, American English)
  - `model_id` = `eleven_v4`
  - `generations_count` = 1
  - the shared `flow_id`
  - `prompt` = that scene's line from `python3 engine/tts_text.py stories/<slug>.json`, **not** the raw `text`. This applies the owner's pronunciation rules: "Allah" is sent as "Alah" so the voice uses the Indonesian pronunciation, not the Arabic one. Subtitles and captions keep "Allah". To add a rule, edit `PRONUNCIATION` in that file.
- **What works now (Creator plan):** two combined calls, scenes 1–7 and 8–13, each scene's line separated by a blank line; both can run at the same time. The status response lists `words` with start/end times: cut each scene between the last word of one line and the first word of the next, checked against `ffmpeg -af silencedetect=n=-35dB:d=0.1`, with `ffmpeg -ss A -to B`. If the video comes out over 89 s, tighten the clips with `silenceremove=start_periods=1:start_threshold=-35dB:stop_periods=-1:stop_duration=0.3:stop_threshold=-35dB,atempo=1.05` and render again.
- **Run the scenes one at a time.** The free ElevenLabs plan allows only one generation at a time, and parallel calls fail with "Free generations are busy". Start a scene, poll `creative_get_flow_run_status` until it completes, download its file, and only then start the next scene.
- Keep a list of `scene number → session_id → content_url`, so no scene is generated twice.
- **If "busy" keeps coming back**, wait about 90 seconds. Then send **all the remaining scenes in one call**: their TTS lines joined with a blank line between them. Split the result with `python3 engine/split_audio.py combo.mp3 work/<slug> <scene numbers…> --story stories/<slug>.json`, and check that the printed cut times look sensible.
- Never re-run a scene that actually started: that charges again. If a scene **did not start** (for example "busy"), start that one scene again once.
- Download each `content_url` in scene order:

```bash
mkdir -p work/<slug>
curl -sS -o work/<slug>/01.mp3 "<content_url of scene 1>"   # 02.mp3, 03.mp3, ...
```

`work/` is git-ignored.

## 3. Render and check

```bash
python3 engine/render.py stories/<slug>.json --audio-dir work/<slug> --out videos/$TODAY-<slug>.mp4
ffmpeg -v error -y -i videos/$TODAY-<slug>.mp4 -vf "fps=1/3,scale=270:-1,tile=6x5" -frames:v 1 work/<slug>/sheet.jpg
```

Then make the feed cover. Its text stays inside the centre 3:4 area that the Instagram and TikTok grids show:

```bash
python3 engine/cover.py stories/<slug>.json --out covers/$TODAY-<slug>.jpg
```

**US-style packaging (cover and titles).** The audience is American. Curiosity beats description: never put the plain story name on the cover or in the titles.

- **Cover title** (`cover_title`): two short lines, at most 3 words each, white then orange. Use a number, a contrast or a stake, e.g. `["12 YEARS.","white"],["ONE TOUCH.","accent"]`, `["850 PROPHETS.","white"],["ONE MAN.","accent"]`, `["THROWN IN","white"],["THE FIRE.","accent"]`.
- **Cover hook** (`cover_hook`): one twist line of 3–6 words that opens a loop, e.g. "…and Jesus felt it.", "Then God answered with fire."
- **`post_title`**: the TikTok and Facebook title, under 60 characters, written as a mini story with a cliffhanger: "She Touched Jesus in a Crowd… and He Felt It". Use Title Case.
- **`youtube_title`**: the same idea plus at most one emoji and `#shorts`, e.g. "She Touched Jesus in a Crowd… and He Felt It 😳 #shorts". Keep the first 40 characters strong, because that is what shows in the feed.
- **Caption first line:** the same hook in conversational American English, ending with one emoji.
- Use `post_title` for `tiktokData.title` and `facebookData.title`.
- **Inside the video, too:** scene 2's title card uses the cover title (`big` = line 1, `small` = a 2–3 word bridge, `accent` = line 2, then `ref`), never the plain story name. The scene 1 hook card must use different words from the title card (a contrast works: "Doctors gave up…" / "Jesus didn't."). Keep each hook line short enough to fit on one line (about 18 characters).

Story keys for the cover:

- `cover_scene`: the scene index of the most striking picture, e.g. the climax.
- `cover_hook`: one short line of at most 6 words.
- `cover_bg`: optional, a brighter palette if the scene is dark.

Look at the cover too. The title must be readable, and the picture must not be mostly black.

Look at `work/<slug>/sheet.jpg` and check that:

- the figures are visible and not hidden behind the title or the subtitles,
- the text is readable,
- every scene matches its narration.

Fix the JSON and render again if needed. Re-rendering costs no credits.

## 4. Publish the file

```bash
python3 engine/log_post.py <slug> "$TODAY"     # adds the story to posted.json
# Keep the repo small: delete rendered videos older than 7 days. Metricool keeps its own copy.
find videos -name '*.mp4' -mtime +7 -delete; find covers -name '*.jpg' -mtime +7 -delete
git add -A && git commit -m "Reel $TODAY: <title>" && git push -u origin main
```

The public URL is `https://raw.githubusercontent.com/andriant38/bible-story-reels/main/videos/$TODAY-<slug>.mp4`.

## 5. Schedule in Metricool: four posts, one per platform

Each platform gets its **own post**, with its own hashtags and the same cover, because a Metricool post has only one caption.

- `blogId` = `8002634`.
- **Time:** the audience is in the **United States**, so post in the US evening. Default: **08:00 WIB on the target date** (= 8 PM New York / 5 PM Los Angeles the evening before; 9 PM New York during US daylight saving time). Call `getBestTimeToPostByNetwork` with `socialNetwork=instagram`, `timezone=America/New_York` for the US evening before the target date; if every value is 0 (no data yet), use 08:00 WIB; otherwise use the highest slot between 17:00 and 23:00 New York time, converted to WIB. Never schedule two reels on the same calendar day: check `posted.json` and `getScheduledPosts`.
- Captions: `python3 engine/captions.py stories/<slug>.json` prints `instagram`, `tiktok`, `youtube` and `facebook` texts:
  - Instagram gets 8–10 niche tags.
  - TikTok gets 4–5 tags.
  - YouTube gets 3 tags; the first three show above the title.
  - Facebook gets 2–3 tags.
- **First post: Instagram.** Call `createScheduledPost` with the raw video URL. The response's `media[0]` is Metricool's own copy (`https://static.metricool.com/...mp4`). Use that copy as `media` in the other three posts so the video uploads only once.
- Every post: `date` in `+07:00`, `publicationDate.timezone` = `Asia/Jakarta`, `autoPublish` true, `draft` false, `videoThumbnailUrl` = `https://raw.githubusercontent.com/andriant38/bible-story-reels/main/covers/$TODAY-<slug>.jpg`, and `firstCommentText` = "🙏 A new Bible story every day at 8 PM ET. Follow so you don't miss it! Tomorrow: <next title>". On YouTube, use "Subscribe" instead of "Follow".
- Per post, `providers` and network data:
  - instagram: `instagramData` = `{"type":"REEL","showReelOnFeed":true,"isAiGenerated":true}`
  - tiktok: `tiktokData` = `{"privacyOption":"PUBLIC_TO_EVERYONE","title":<post_title>,"isAigc":true}`
  - youtube: `youtubeData` = `{"title":<youtube_title>,"type":"short","privacy":"public","tags":<youtube_tags>,"category":"NONPROFITS_ACTIVISM","madeForKids":false,"isAiGeneratedContent":true}`
  - facebook: `facebookData` = `{"type":"REEL","title":<post_title>}`
- If Metricool rejects the media, wait 1 minute (raw.githubusercontent caches) and try once more. If it fails again, report it. Do not keep retrying.
- If one network's post is rejected because of `videoThumbnailUrl`, create that one post again without the cover and report it.

## 6. Report

End with a short message **in Indonesian** (the owner reads Indonesian; only the content is English): the story title, the scheduled time (WIB), the Metricool `plannerUrl` of each of the 4 posts, and the credits used. If any step failed, say exactly which one.

## Growth rules (owner's goal: monetize all 4 accounts)

- **Originality** matters for YouTube Partner Program, Facebook and TikTok Creator Rewards, because templated or "repetitive" AI content can be rejected:
  - Every video must have its own script, its own understanding scenes and varied visuals: different `bg`, `terrain`, cameras and elements from the previous 3 videos.
  - Never reuse a hook pattern two days in a row.
- **Retention:** the hook must land in the first 2 seconds, and no scene may run longer than about 9 seconds.
- **Length:** 61–89 seconds. Over 60 seconds counts for TikTok Creator Rewards; under 90 seconds keeps it safe for Facebook Reels.
- **Series identity:** every caption ends with the same line before the hashtags: "📖 A Bible story every day. Follow for the next one." The hashtag paragraph in `caption` is replaced per platform by `captions.py`; put 3 story-specific tags in `tags`.
