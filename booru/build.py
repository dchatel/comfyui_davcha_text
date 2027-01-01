"""Makes web/booru/*.txt from the tag lists of a1111-sd-webui-tagcomplete.

python build.py <folder with danbooru.csv and e621.csv>

Each line is: name, number of posts and aliases, separated by tabs.
"""

import csv
import re
import sys
from pathlib import Path

E621_INVALID = "6"
GENERAL = {"0", "8"}

# Sexualized minors
EXCLUDED = re.compile(r"(?<![a-z])(?:loli|lolis|lolicon|lolidom|lolibaba|shotas?|shotacon|shotadom|toddlercon|pedo|pedophil\w*|pedobear|cub_con|onii?-shota|onee-loli)(?![a-z])")
EXCLUDED_GENERAL = re.compile(
    r"(?<![a-z])(?:young(?!_adult)|underage|minors?_on|exposure_to_minor|child_(?:abuse|bride|grooming|porn)|cub)(?![a-z])"
    r"|(?:older|adult|child|baby|toddler|adolescent|teenager|feral)_on_(?:child|baby|toddler|younger|minor)"
    r"|(?:child|baby|toddler|minor)_(?:penetrat|rap|sex|on_)"
)
NAMES = {"aizawa_shota"}


def is_excluded(name, category):
    if name in NAMES:
        return False
    return bool(EXCLUDED.search(name) or category in GENERAL and EXCLUDED_GENERAL.search(name))


def readable(name):
    # Emoticons such as ^_^ keep their underscores
    return name if len(name) <= 3 or not re.search(r"[^\W_]{2}", name) else name.replace("_", " ").strip()


def build(source, target):
    lines = []
    with open(source, encoding="utf-8", newline="") as file:
        for name, category, count, aliases in csv.reader(file):
            if is_excluded(name, category) or source.stem == "e621" and category == E621_INVALID:
                continue
            aliases = dict.fromkeys(readable(a) for a in aliases.split(",") if a and not is_excluded(a, "0"))
            aliases.pop(readable(name), None)
            lines.append("\t".join([readable(name), count, ",".join(aliases)]))
    target.write_text("\n".join(lines), encoding="utf-8", newline="\n")
    print(target.name, len(lines))


if __name__ == "__main__":
    for site in ("danbooru", "e621"):
        build(Path(sys.argv[1]) / f"{site}.csv", Path(__file__).parent.parent / "web" / "booru" / f"{site}.txt")
