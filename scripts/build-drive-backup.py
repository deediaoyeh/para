#!/usr/bin/env python3
import datetime
import json
import os
import subprocess

BUCKETS = [
    ("inbox", "1U-FJMhBa957LD3aeAo_9mYWJuVCOzWZ2"),
    ("projects", "1ug4vlMWb2h6QMZUqgwUizcjJ4QKzrJAW"),
    ("areas", "1DBig0riis0tU5hnUwtxVOtjQss3tIYNV"),
    ("resources", "167Uo81nUJUGtlpmdFseVf20ceaK8brfm"),
    ("archives", "141j2jowAetO7SWXTYS04fcC_ma_V7uMp"),
]
BACKUPS_FOLDER_ID = "1TmLSrLWtrJRipr50A05jESARJNfTHO3T"
DATE_TAG = datetime.date.today().isoformat()
OUT_PATH = f"/tmp/para-backup-{DATE_TAG}.json"
TMP_NOTE_PATH = "/tmp/para_tmp_note_download"


def run_gdrive(args):
    res = subprocess.run(["gdrive", *args], check=True, capture_output=True, text=True)
    return res.stdout


def main():
    notes = []
    for bucket_key, folder_id in BUCKETS:
        files = json.loads(run_gdrive(["readonly", "ls", folder_id, "--json"])) or []
        for f in files:
            name = f.get("name") or ""
            lower = name.lower()
            mime = f.get("mimeType") or ""
            is_html = mime == "text/html" or lower.endswith(".html")
            is_md = not is_html and (
                mime in ("text/markdown", "text/plain") or lower.endswith(".md")
            )
            if not is_html and not is_md:
                continue
            if os.path.exists(TMP_NOTE_PATH):
                os.remove(TMP_NOTE_PATH)
            run_gdrive(["readonly", "download", f["id"], "--out", TMP_NOTE_PATH])
            with open(TMP_NOTE_PATH, "r", encoding="utf-8", errors="replace") as fp:
                raw_content = fp.read()
            notes.append(
                {
                    "id": f["id"],
                    "name": name,
                    "bucket": bucket_key,
                    "mimeType": mime,
                    "modifiedTime": f.get("modifiedTime"),
                    "isHtml": is_html,
                    "isMarkdown": is_md,
                    "rawContent": raw_content,
                }
            )

    task_lists = []
    try:
        backups = json.loads(
            run_gdrive(["readonly", "ls", BACKUPS_FOLDER_ID, "--json"])
        ) or []
        json_backups = [
            b
            for b in backups
            if (b.get("name") or "").startswith("para-backup-")
            and (b.get("name") or "").endswith(".json")
        ]
        if json_backups:
            if os.path.exists(TMP_NOTE_PATH):
                os.remove(TMP_NOTE_PATH)
            run_gdrive(
                ["readonly", "download", json_backups[0]["id"], "--out", TMP_NOTE_PATH]
            )
            with open(TMP_NOTE_PATH, "r", encoding="utf-8") as fp:
                prev = json.load(fp)
            if isinstance(prev.get("taskLists"), list):
                task_lists = prev["taskLists"]
    except Exception:
        pass

    if os.path.exists(TMP_NOTE_PATH):
        os.remove(TMP_NOTE_PATH)

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    payload = {
        "version": "1.0",
        "app": "para-workspace",
        "exportedAt": now_iso,
        "notesCount": len(notes),
        "taskListsCount": len(task_lists),
        "notes": notes,
        "taskLists": task_lists,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as fp:
        json.dump(payload, fp, ensure_ascii=False, indent=2)

    print(
        json.dumps(
            {
                "outPath": OUT_PATH,
                "notesCount": len(notes),
                "taskListsCount": len(task_lists),
                "bytes": os.path.getsize(OUT_PATH),
            }
        )
    )


if __name__ == "__main__":
    main()
