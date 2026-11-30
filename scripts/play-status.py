"""
Where the two MERCON Android apps stand on Google Play, read through the
Play Developer API with the play-upload service account (read only: it opens
an edit, reads it and throws it away — nothing is ever committed).

Prints, per app: every track (internal / closed / open / production) with its
releases (version name, version codes, status, rollout %), the tester groups
of each test track, and the join links. Markdown, so the workflow can put it
in the run summary.

Not in Google's API (read the Play Console dashboard for these): how many
testers opted in, the 14-day closed-test clock, App content forms, and
production access.

Usage: PLAY_JSON='<service account key JSON>' python scripts/play-status.py
Run by .github/workflows/play-status.yml.
"""
import json
import os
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


def main() -> None:
    s = session()
    lines = ["# Google Play status", ""]
    for name, pkg, link in APPS:
        lines += app_report(s, name, pkg, link)
    lines += [
        "_Opted-in tester count, the 14-day closed-test clock, App content forms and production access are not in Google's API — see each app's Play Console dashboard._",
        "",
    ]
    text = "\n".join(lines)
    print(text)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(text)


if __name__ == "__main__":
    main()
