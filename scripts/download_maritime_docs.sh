#!/usr/bin/env bash
# Downloads the public-domain US Coast Guard documents for the maritime safety demo
# into demos/maritime_safety/docs/. Safe to re-run: files already downloaded are skipped.
set -u
cd "$(dirname "$0")/.."
DEST="demos/maritime_safety/docs"
mkdir -p "$DEST"
BASE="https://www.dco.uscg.mil/Portals/9/DCO%20Documents/5p/CG-5PC/INV/Alerts"
ALERTS="USCGSA_2025 USCGSA_1925 USCGSA_1625 USCGSA_1425 USCGSA_1325 USCGSA_1225 USCGSA_1125 USCGSA_0925
USCGSA_0825 USCGSA_0525-CH1 USCGSA_0325 USCGSA_0125 USCGSA_1124 USCGSA_1024 USCGSA_0924 USCGSA_0824 USCGSA_0724
USCGSA_0624 USCGSA_0324 USCGSA_1023 USCGSA_0823 USCGSA_0723 USCGSA_0523 USCGSA_0323 USCGSA_1222 USCGSA_1022"
ok=0; failed=""

fetch() {  # url, output file
  if [ -s "$2" ]; then ok=$((ok + 1)); return; fi
  if curl -fsSL --retry 2 --max-time 120 -A "Mozilla/5.0" -o "$2.part" "$1" \
     && head -c 5 "$2.part" | grep -q "%PDF"; then
    mv "$2.part" "$2"; ok=$((ok + 1)); echo "  ok   $(basename "$2")"
  else
    rm -f "$2.part"; failed="$failed $(basename "$2")"; echo "  FAIL $(basename "$2")"
  fi
}

echo "Downloading into $DEST ..."
fetch "https://www.uscgboating.org/assets/1/AssetManager/Boaters-Guide-to-Federal-Requirements-for-Receational-Boats-20231108.pdf" \
      "$DEST/boaters_guide_federal_requirements.pdf"
for a in $ALERTS; do
  fetch "$BASE/$a.pdf" "$DEST/$a.pdf"
done
echo
echo "$ok documents ready in $DEST"
if [ -n "$failed" ]; then
  echo "Could not download:$failed"
  echo "(The demo still works with 20 or more documents. You can also download a failed file in your browser"
  echo " from the safety alerts page listed in demos/maritime_safety/SOURCES.md and put it in $DEST.)"
fi
