#!/bin/bash
# run_ingest_loop.sh — Keep running ingestion until all movies are done (idempotent via dedup)
TRIPOD_DIR="/Users/alejandrorenteria/.gemini/antigravity/playground/volatile-event/data/TRIPOD"
SERVER="http://localhost:8200"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LOG="/tmp/ingest_loop.log"

echo "Starting ingestion loop at $(date)" | tee -a "$LOG"

while true; do
    COUNT=$(curl -s "$SERVER/library/stats" 2>/dev/null | python3 -c "import sys,json; print(json.load(sys.stdin).get('count',0))" 2>/dev/null || echo "0")
    echo "[$(date)] Library: $COUNT entries" | tee -a "$LOG"

    # 98 = 99 movies - 1 with no synopsis
    if [ "$COUNT" -ge 98 ]; then
        echo "All movies ingested! ($COUNT entries)" | tee -a "$LOG"
        break
    fi

    echo "[$(date)] Running ingestion pass..." | tee -a "$LOG"
    cd "$SCRIPT_DIR" && python3 ingest_tripod.py --tripod-dir "$TRIPOD_DIR" --server "$SERVER" >> "$LOG" 2>&1
    EXIT=$?
    echo "[$(date)] Ingestion exited with code $EXIT" | tee -a "$LOG"
    sleep 1
done

echo "Final stats:" | tee -a "$LOG"
curl -s "$SERVER/library/stats" | python3 -m json.tool | tee -a "$LOG"
