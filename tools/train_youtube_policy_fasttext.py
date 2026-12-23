#!/usr/bin/env python3
"""Build, evaluate, and package a weakly supervised English/Hindi classifier.

Run from the repository root after installing fasttext-wheel:
    python tools/train_youtube_policy_fasttext.py

All category labels come from the category used to find a result, not human
review. The quantized result is copied into the Android app's bundled assets.
"""

from __future__ import annotations

import csv
import hashlib
import json
import os
import re
import shutil
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
POLICY_XLSX = Path(os.environ.get(
    "YOUTUBE_POLICY_XLSX", ROOT / "YouTube_Policy_Category_Search_Results.xlsx"
))
AUDIT_FILES = [
    ROOT / "YouTube_Toxicity_Audit_Filter_On.xls",
    ROOT / "YouTube_Toxicity_Audit_Attempt_2_Filter_On.xls",
]
OUTPUT = Path(os.environ.get("YOUTUBE_POLICY_OUTPUT", ROOT / "artifacts" / "youtube_policy_fasttext"))
APP_MODEL_ASSET = ROOT / "android" / "app" / "src" / "main" / "assets" / "youtube_policy_category_fasttext.ftz"
PASS_CATEGORIES = {
    "job_search",
    "iskcon_content",
    "health",
    "cooking",
    "education",
}
ISKCON_CONTROVERSY_CATEGORY = "iskcon_controversies"
ISKCON_CONTENT_CATEGORY = "iskcon_content"
BLOCK_LABEL = "__label__block"
PASS_LABEL = "__label__pass"
PASS_CATEGORY_CONFIDENCE_THRESHOLD = 0.60
NS = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")


def cell_value(cell: ET.Element) -> str:
    inline = cell.find("x:is", NS)
    if inline is not None:
        return "".join(part.text or "" for part in inline.iter() if part.tag.endswith("}t"))
    value = cell.find("x:v", NS)
    return value.text if value is not None and value.text else ""


def row_values(row: ET.Element) -> list[str]:
    values: dict[int, str] = {}
    sequential_col = 0
    for cell in row.findall("x:c", NS):
        ref = cell.get("r", "")
        letters = re.match(r"([A-Z]+)", ref)
        if letters:
            col = 0
            for char in letters.group(1):
                col = col * 26 + ord(char) - 64
            sequential_col = col
        else:
            sequential_col += 1
        values[sequential_col - 1] = cell_value(cell)
    return [values.get(i, "") for i in range(max(values, default=-1) + 1)]


def read_policy_results(path: Path) -> list[dict[str, str]]:
    if not path.is_file():
        raise FileNotFoundError(f"Missing policy workbook: {path}")
    examples = []
    with zipfile.ZipFile(path) as book, book.open("xl/worksheets/sheet2.xml") as xml:
        rows = ET.iterparse(xml, events=("end",))
        headers = None
        for _, row in rows:
            if row.tag != f"{{{NS['x']}}}row":
                continue
            vals = row_values(row)
            row.clear()
            if headers is None:
                headers = vals
                continue
            record = dict(zip(headers, vals))
            if record.get("Result type", "").lower() != "video":
                continue
            video_id = record.get("YouTube ID", "").strip()
            if not VIDEO_ID_RE.fullmatch(video_id):
                continue
            category = record.get("Category ID", "").strip()
            if not category:
                continue
            examples.append({
                "video_id": video_id,
                "category": category,
                "language": record.get("Language", ""),
                "query": record.get("Search query", ""),
                "title": record.get("Title", ""),
                "description": record.get("Description snippet", ""),
                "channel": record.get("Channel", ""),
                "source": "policy_searches",
            })
    return examples


def read_audit_results(path: Path) -> list[dict[str, str]]:
    if not path.is_file():
        raise FileNotFoundError(f"Missing toxicity audit workbook: {path}")
    examples = []
    root = ET.parse(path).getroot()
    for worksheet in root.iter():
        if not worksheet.tag.endswith("Worksheet"):
            continue
        table = next((child for child in worksheet if child.tag.endswith("Table")), None)
        if table is None:
            continue
        rows = [child for child in table if child.tag.endswith("Row")]
        if not rows:
            continue
        def cells(row: ET.Element) -> list[str]:
            result = []
            for cell in row:
                if cell.tag.endswith("Cell"):
                    data = next((child for child in cell if child.tag.endswith("Data")), None)
                    result.append("" if data is None else "".join(data.itertext()))
            return result
        headers = cells(rows[0])
        if "Category" not in headers or "Title" not in headers:
            continue
        for row in rows[1:]:
            values = dict(zip(headers, cells(row)))
            category = values.get("Category", "").strip()
            video_id = values.get("Video or channel ID", "").strip()
            if not category or not VIDEO_ID_RE.fullmatch(video_id):
                continue
            if values.get("Result type", "video").lower() not in ("", "video"):
                continue
            examples.append({
                "video_id": video_id,
                "category": category,
                "language": "",
                "query": values.get("Search query", ""),
                "title": values.get("Title", ""),
                "description": values.get("Description", ""),
                "channel": values.get("Channel", ""),
                "source": path.name,
            })
    return examples


def normalize_group(text: str) -> str:
    return " ".join(text.casefold().split())


def make_examples() -> list[dict[str, str]]:
    all_rows = read_policy_results(POLICY_XLSX)
    for audit_file in AUDIT_FILES:
        all_rows.extend(read_audit_results(audit_file))

    # One video is one observation; if it appears in both the allowed search
    # and any blocked category, block wins (conservative policy resolution).
    by_video: dict[str, dict[str, str]] = {}
    for item in all_rows:
        old = by_video.get(item["video_id"])
        if old is None:
            by_video[item["video_id"]] = item
        elif item["category"] == ISKCON_CONTROVERSY_CATEGORY:
            old["category"] = item["category"]
            old["query"] = item["query"]
            old["language"] = item["language"] or old["language"]
            old["source"] += ";" + item["source"]
        elif item["category"] == ISKCON_CONTENT_CATEGORY:
            # Explicit ISKCON content searches outrank broad religion matches;
            # an explicit controversy match above remains blocked.
            if old["category"] != ISKCON_CONTROVERSY_CATEGORY:
                old["category"] = item["category"]
                old["query"] = item["query"]
                old["language"] = item["language"] or old["language"]
            old["source"] += ";" + item["source"]
        elif item["category"] not in PASS_CATEGORIES and old["category"] not in {
            ISKCON_CONTENT_CATEGORY, ISKCON_CONTROVERSY_CATEGORY,
        }:
            # Other blocked-category matches retain the existing block-wins rule.
            old["category"] = item["category"]
            old["query"] = item["query"]
            old["language"] = item["language"] or old["language"]
            old["source"] += ";" + item["source"]
        else:
            old["source"] += ";" + item["source"]

    # Deduplicate exact text across IDs as well, retaining blocked if labels
    # conflict. This also gives the split a text-level leakage boundary.
    by_text: dict[str, dict[str, str]] = {}
    for item in by_video.values():
        text = " ".join(part.strip() for part in (item["title"], item["description"], item["channel"]) if part.strip())
        if not text:
            continue
        item["text"] = text
        item["label"] = PASS_LABEL if item["category"] in PASS_CATEGORIES else BLOCK_LABEL
        item["query_group"] = normalize_group(
            f"{item['category']} {item['language']} {item['query']}"
        )
        group = normalize_group(text)
        prior = by_text.get(group)
        if prior is None or (prior["label"] == PASS_LABEL and item["label"] == BLOCK_LABEL):
            by_text[group] = item
    return list(by_text.values())


def split_for_test(items: list[dict[str, str]]) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    train, test = [], []
    for item in items:
        digest = hashlib.sha256(item["query_group"].encode("utf-8")).digest()
        (test if int.from_bytes(digest[:4], "big") % 5 == 0 else train).append(item)
    return train, test


def write_fasttext_file(path: Path, items: list[dict[str, str]]) -> None:
    with path.open("w", encoding="utf-8", newline="\n") as stream:
        for item in items:
            text = " ".join(item["text"].split()).replace("\n", " ")
            stream.write(f"{item['label']} {text}\n")


def train_category_classifier(
    train: list[dict[str, str]], test: list[dict[str, str]]
) -> dict:
    import fasttext

    train_path = OUTPUT / "category_train.txt"
    test_path = OUTPUT / "category_test.txt"
    for path, rows in ((train_path, train), (test_path, test)):
        with path.open("w", encoding="utf-8", newline="\n") as stream:
            for item in rows:
                text = " ".join(item["text"].split()).replace("\n", " ")
                stream.write(f"__label__{item['category']} {text}\n")

    model_path = OUTPUT / "youtube_policy_category_fasttext.ftz"
    model = fasttext.train_supervised(
        input=str(train_path), epoch=30, lr=0.5, wordNgrams=2,
        dim=100, minn=2, maxn=5, bucket=200_000, loss="softmax", thread=4,
    )
    model.quantize(input=str(train_path), retrain=True, cutoff=100_000, qnorm=True, dsub=2)
    model.save_model(str(model_path))

    by_language: dict[str, Counter] = defaultdict(Counter)
    by_category: dict[str, Counter] = defaultdict(Counter)
    mistakes = []
    correct = 0
    policy_counts = {threshold: Counter() for threshold in (0.50, 0.60, 0.70, 0.80)}
    for item in test:
        prediction = model.f.predict(item["text"].replace("\n", " "), 1, 0.0, "strict")
        predicted = prediction[0][1].removeprefix("__label__") if prediction else ""
        score = float(prediction[0][0]) if prediction else 0.0
        actual = item["category"]
        correct += predicted == actual
        by_language[item["language"] or "unknown"]["correct"] += predicted == actual
        by_language[item["language"] or "unknown"]["total"] += 1
        by_category[actual]["correct"] += predicted == actual
        by_category[actual]["total"] += 1
        if predicted != actual:
            mistakes.append({
                "video_id": item["video_id"], "language": item["language"],
                "actual_category": actual, "predicted_category": predicted,
                "query": item["query"], "title": item["title"],
                "description": item["description"], "channel": item["channel"],
            })
        actual_allowed = actual in PASS_CATEGORIES
        predicted_allowed = predicted in PASS_CATEGORIES
        for threshold, counts in policy_counts.items():
            passed = predicted_allowed and score >= threshold
            counts["actual_allowed"] += actual_allowed
            counts["actual_blocked"] += not actual_allowed
            counts["passed"] += passed
            counts["correctly_passed"] += passed and actual_allowed
            counts["blocked_correctly"] += not passed and not actual_allowed

    errors_path = OUTPUT / "category_review_errors.csv"
    with errors_path.open("w", encoding="utf-8-sig", newline="") as stream:
        fields = ["video_id", "language", "actual_category", "predicted_category", "query", "title", "description", "channel"]
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows(mistakes)
    return {
        "model_path": str(model_path.relative_to(ROOT)),
        "model_bytes": model_path.stat().st_size,
        "accuracy": correct / len(test) if test else 0.0,
        "support": len(test),
        "pass_category_confidence_threshold": PASS_CATEGORY_CONFIDENCE_THRESHOLD,
        "pass_policy_metrics_by_threshold": {
            f"{threshold:.2f}": {
                "pass_precision": counts["correctly_passed"] / counts["passed"] if counts["passed"] else 0.0,
                "pass_recall": counts["correctly_passed"] / counts["actual_allowed"] if counts["actual_allowed"] else 0.0,
                "blocked_recall": counts["blocked_correctly"] / counts["actual_blocked"] if counts["actual_blocked"] else 0.0,
                "passed_examples": counts["passed"],
                "support": len(test),
            }
            for threshold, counts in policy_counts.items()
        },
        "metrics_by_language": {
            language: {
                "accuracy": counts["correct"] / counts["total"] if counts["total"] else 0.0,
                "support": counts["total"],
            }
            for language, counts in by_language.items()
        },
        "metrics_by_category": {
            category: {
                "recall": counts["correct"] / counts["total"] if counts["total"] else 0.0,
                "support": counts["total"],
            }
            for category, counts in sorted(by_category.items())
        },
        "misclassified_examples": len(mistakes),
        "review_errors_path": str(errors_path.relative_to(ROOT)),
    }


def main() -> int:
    items = make_examples()
    train, test = split_for_test(items)
    category_counts = Counter(item["category"] for item in items)
    label_counts = Counter(item["label"] for item in items)
    print(f"Deduplicated examples: {len(items)} (train={len(train)}, test={len(test)})")
    print("Category counts:", json.dumps(category_counts, ensure_ascii=False, sort_keys=True))
    print("Label counts:", json.dumps(label_counts, sort_keys=True))
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with (OUTPUT / "deduplicated_examples.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        fields = ["video_id", "category", "language", "query", "label", "title", "description", "channel", "source"]
        writer = csv.DictWriter(stream, fieldnames=fields)
        writer.writeheader()
        writer.writerows({field: item.get(field, "") for field in fields} for item in items)
    try:
        report = train_category_classifier(train, test)
    except RuntimeError as exc:
        print(f"TRAINING NOT RUN: {exc}", file=sys.stderr)
        return 2
    report["deduplicated_examples"] = len(items)
    report["category_counts"] = category_counts
    report["label_counts"] = label_counts
    report["split_method"] = "Deterministic 80/20 split by search-query group; exact video/text duplicates are deduplicated before splitting."
    report["categories_blocked"] = sorted(category for category in category_counts if category not in PASS_CATEGORIES)
    report["categories_passed"] = sorted(category for category in category_counts if category in PASS_CATEGORIES)
    APP_MODEL_ASSET.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(OUTPUT / "youtube_policy_category_fasttext.ftz", APP_MODEL_ASSET)
    legacy_asset = APP_MODEL_ASSET.with_name("youtube_policy_fasttext.ftz")
    if legacy_asset.exists():
        legacy_asset.unlink()
    report["android_asset_path"] = str(APP_MODEL_ASSET.relative_to(ROOT))
    report["android_asset_bytes"] = APP_MODEL_ASSET.stat().st_size
    with (OUTPUT / "evaluation.json").open("w", encoding="utf-8") as stream:
        json.dump(report, stream, indent=2, ensure_ascii=False)
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
