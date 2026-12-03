"""Print the per-platform captions for a story as JSON.

Usage:
  python engine/captions.py stories/<slug>.json

Each platform rewards a different hashtag style:
  instagram: 8-10 niche tags (discovery through hashtag search and Explore)
  tiktok:    4-5 tags; the algorithm reads them as topic labels, more looks spammy
  youtube:   3 tags; YouTube shows the first three above the Shorts title
  facebook:  2-3 tags; more tags lower Facebook reach

The caption body is the story's "caption" without its last hashtag paragraph.
Story-specific tags come from "tags" in the story JSON, or else from the caption's
own hashtags that are not in the generic set below.
"""
import json
import re
import sys

GENERIC = {"kisahalkitab", "renunganharian", "kristenindonesia", "ayatalkitab", "imankristen", "biblestory",
           "renungankristen", "firmantuhan", "reelsindonesia", "kristentiktok", "fyp", "shorts",
           "dailydevotional", "christianreels", "bibleverse", "wordofgod", "faithinjesus", "christiantiktok",
           "christianfaith", "jesus"}

PLATFORM_TAGS = {
    "instagram": (3, ["#BibleStory", "#DailyDevotional", "#ChristianReels", "#BibleVerse",
                      "#WordOfGod", "#FaithInJesus", "#ChristianFaith"]),
    "tiktok": (1, ["#BibleStory", "#ChristianTikTok", "#Jesus", "#fyp"]),
    "youtube": (1, ["#Shorts", "#BibleStory"]),
    "facebook": (1, ["#BibleStory", "#DailyDevotional"]),
}


def split_caption(caption):
    paras = caption.strip().split("\n\n")
    if paras and all(w.startswith("#") for w in paras[-1].split()):
        return "\n\n".join(paras[:-1]), paras[-1].split()
    return caption.strip(), re.findall(r"#\w+", caption)


def captions(story):
    body, old_tags = split_caption(story["caption"])
    own = story.get("tags") or [t for t in old_tags if t[1:].lower() not in GENERIC]
    own = ["#" + t.lstrip("#") for t in own]
    out = {}
    for net, (n_own, generic) in PLATFORM_TAGS.items():
        tags = own[:n_own] + [t for t in generic if t.lower() not in {o.lower() for o in own[:n_own]}]
        out[net] = body + "\n\n" + " ".join(tags)
    return out


if __name__ == "__main__":
    print(json.dumps(captions(json.load(open(sys.argv[1], encoding="utf-8"))), ensure_ascii=False, indent=2))
