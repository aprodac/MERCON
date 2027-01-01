#!/bin/sh
# Runs when the web container starts (nginx's /docker-entrypoint.d). One image serves every company;
# Mercon's page title is written in index.html, and some of its import files hold its customers' prices
# and addresses. On any other company's server, take both out before nginx answers.
# Never stops the container: a problem here only leaves the page title as it was.
HTML="${HTML_DIR:-/usr/share/nginx/html}"

case "$(printf '%s' "${CLIENT_NAME:-}" | tr '[:upper:]' '[:lower:]')" in
  '' | mercon | dev) exit 0 ;;
esac

rm -f "$HTML"/templates/MERCON_*.xlsx
for f in "$HTML/index.html" "$HTML/track.html"; do
  [ -f "$f" ] || continue
  sed -i \
    -e 's|<title>[^<]*</title>|<title>Operations Platform</title>|' \
    -e 's|content="MERCON Logistics Operator Platform — |content="Operations platform — |' \
    -e '/href="\/mercon-logo.webp" as="image"/d' \
    -e 's|<link rel="icon"[^>]*>|<link rel="icon" href="data:," />|' \
    "$f" || echo "40-company.sh: could not rename $f" >&2
done
exit 0
