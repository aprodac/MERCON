"""
Where the two MERCON Android apps stand on Google Play, read through the
Play Developer API with the play-upload service account. The status report is
read only: it opens an edit, reads it and throws it away. Only add-group saves
a change (tester groups on test tracks).

Prints, per app: every track (internal / closed / open / production) with its
releases (version name, version codes, status, rollout %), the tester groups
of each test track, and the join links. Markdown, so the workflow can put it
in the run summary.

Not in Google's API (read the Play Console dashboard for these): how many
testers opted in, the 14-day closed-test clock, App content forms, and
production access.

Usage (PLAY_JSON = the service account key JSON):
  python scripts/play-status.py                    status of both apps (read only)
  python scripts/play-status.py add-group <email>  add a Google Group as testers to
                                                   every test track that has a release
Run by .github/workflows/play-status.yml and play-commands.yml (/play comments).
"""
import json
import os
import re
import sys

from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession

API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications"

APPS = [
    # name, package, internal-testing join link (from Play Console → Internal testing → Testers)
    ("Mercon Driver", "tech.mercon.driver", "https://play.google.com/apps/internaltest/4701715702185295677"),
    ("MERCON Operator", "tech.mercon.operator", "https://play.google.com/apps/internaltest/4701063574050053150"),
]

TRACK_ORDER = {"internal": 0, "alpha": 1, "beta": 2, "production": 3}
TRACK_LABEL = {"internal": "Internal testing", "alpha": "Closed testing (alpha)", "beta": "Open testing", "production": "Production"}


def session() -> AuthorizedSession:
    raw = os.environ.get("PLAY_JSON", "").strip()
    if not raw.startswith("{"):
        sys.exit("PLAY_JSON is not a service account JSON key (it should start with '{').")
    creds = service_account.Credentials.from_service_account_info(
        json.loads(raw), scopes=["https://www.googleapis.com/auth/androidpublisher"]
    )
    return AuthorizedSession(creds)


def app_report(s: AuthorizedSession, name: str, pkg: str, internal_link: str) -> list[str]:
    out = [f"## {name} (`{pkg}`)", ""]
    r = s.post(f"{API}/{pkg}/edits")
    if r.status_code != 200:
        return out + [f"Could not read this app: HTTP {r.status_code} {r.text[:300]}", ""]
    edit = r.json()["id"]
    try:
        tracks = s.get(f"{API}/{pkg}/edits/{edit}/tracks").json().get("tracks", [])
        tracks.sort(key=lambda t: (TRACK_ORDER.get(t["track"], 9), t["track"]))
        out += ["| Track | Version | Codes | Status | Rollout |", "|---|---|---|---|---|"]
        test_tracks = []
        for t in tracks:
            label = TRACK_LABEL.get(t["track"], f"Closed testing ({t['track']})")
            releases = t.get("releases") or []
            if not releases:
                out.append(f"| {label} | — | — | no release | — |")
            for rel in releases:
                codes = ", ".join(rel.get("versionCodes", [])) or "—"
                frac = rel.get("userFraction")
                rollout = f"{round(frac * 100)}%" if frac else ("100%" if rel.get("status") == "completed" else "—")
                out.append(f"| {label} | {rel.get('name', '—')} | {codes} | {rel.get('status', '—')} | {rollout} |")
            if t["track"] != "production" and releases:
                test_tracks.append((t["track"], label))
        out.append("")
        for track, label in test_tracks:
            tr = s.get(f"{API}/{pkg}/edits/{edit}/testers/{track}")
            groups = tr.json().get("googleGroups", []) if tr.status_code == 200 else []
            link = internal_link if track == "internal" else f"https://play.google.com/apps/testing/{pkg}"
            out.append(f"- **{label}** · join: {link}" + (f" · Google Groups: {', '.join(groups)}" if groups else ""))
        out.append("")
    finally:
        s.delete(f"{API}/{pkg}/edits/{edit}")  # read only: never commit
    return out


def add_group(s: AuthorizedSession, group: str) -> list[str]:
    """Adds a Google Group to the testers of every test track that has a release.
    Email-list testers set in Play Console are untouched (the API cannot see them)."""
    if not re.fullmatch(r"[A-Za-z0-9._%+-]+@googlegroups\.com", group):
        sys.exit(f"Not a Google Groups address: {group!r}")
    out = [f"# Add tester group `{group}`", ""]
    for name, pkg, _ in APPS:
        edit = s.post(f"{API}/{pkg}/edits").json()["id"]
        changed = []
        try:
            for t in s.get(f"{API}/{pkg}/edits/{edit}/tracks").json().get("tracks", []):
                track = t["track"]
                if track == "production" or not t.get("releases"):
                    continue
                cur = s.get(f"{API}/{pkg}/edits/{edit}/testers/{track}")
                groups = cur.json().get("googleGroups", []) if cur.status_code == 200 else []
                if group in groups:
                    out.append(f"- {name} · {TRACK_LABEL.get(track, track)}: already there")
                    continue
                r = s.put(f"{API}/{pkg}/edits/{edit}/testers/{track}", json={"googleGroups": groups + [group]})
                if r.status_code != 200:
                    out.append(f"- {name} · {TRACK_LABEL.get(track, track)}: FAILED HTTP {r.status_code} {r.text[:200]}")
                    continue
                changed.append(track)
                out.append(f"- {name} · {TRACK_LABEL.get(track, track)}: added")
            if changed:
                c = s.post(f"{API}/{pkg}/edits/{edit}:commit")
                if c.status_code != 200:
                    out.append(f"- {name}: saving FAILED HTTP {c.status_code} {c.text[:200]}")
                edit = None
        finally:
            if edit:
                s.delete(f"{API}/{pkg}/edits/{edit}")
    return out + [""]


def main() -> None:
    s = session()
    if len(sys.argv) >= 3 and sys.argv[1] == "add-group":
        write("\n".join(add_group(s, sys.argv[2])))
        return
    lines = ["# Google Play status", ""]
    for name, pkg, link in APPS:
        lines += app_report(s, name, pkg, link)
    lines += [
        "_Opted-in tester count, the 14-day closed-test clock, App content forms and production access are not in Google's API — see each app's Play Console dashboard._",
        "",
    ]
    write("\n".join(lines))


def write(text: str) -> None:
    """Prints the report, adds it to the run summary and, when PLAY_OUT is set, to that file."""
    print(text)
    for path in (os.environ.get("GITHUB_STEP_SUMMARY"), os.environ.get("PLAY_OUT")):
        if path:
            with open(path, "a", encoding="utf-8") as f:
                f.write(text + "\n")


if __name__ == "__main__":
    main()
