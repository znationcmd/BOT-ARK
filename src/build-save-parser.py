import json
import sys
import re
import uuid
from arkparser import WorldSave

def canonical_guid(value):
    return str(uuid.UUID(str(value)))

def emit(value):
    print(json.dumps(value, separators=(",", ":")), flush=True)

try:
    save = WorldSave.load(sys.argv[1], lazy_properties=True)
    if not save.is_asa:
        emit({"error": "not_asa"})
        sys.exit(2)
    rows = {}
    missing = 0
    conflicts = 0
    for obj in save.get_structures():
        if not obj.guid or not obj.class_name:
            missing += 1
        else:
            guid, cls = canonical_guid(obj.guid), str(obj.class_name)
            if guid in rows and rows[guid] != cls:
                conflicts += 1
            rows[guid] = cls
        obj.evict_properties()
    # arkparser identifies per-row errors by GUID. Preserve those IDs in the
    # historical seen set so a later successful reparse is not a new build.
    # ActorTransforms affects coordinates, not structure identity.
    uncertain = set()
    positional_errors = 0
    unknown = 0
    guid_pattern = r"([0-9a-fA-F-]{32,36})"
    for err in save.parse_errors:
        match = re.match(r"^GUID " + guid_pattern + r":", err)
        if not match:
            match = re.match(r"^Properties for .*? \(" + guid_pattern + r"\):", err)
        if match:
            try:
                uncertain.add(canonical_guid(match.group(1)))
            except ValueError:
                unknown += 1
        elif err.startswith("ActorTransforms:"):
            positional_errors += 1
        else:
            unknown += 1
    errors = save.parse_error_count
    if missing or conflicts or unknown or len(uncertain) > max(10, len(rows) // 100):
        emit({"error": "incomplete", "parse_errors": errors,
              "missing_ids": missing, "conflicts": conflicts,
              "unknown_errors": unknown, "structures": len(rows)})
        sys.exit(2)
    for guid in uncertain:
        rows.pop(guid, None)
    emit({"objects": save.object_count, "structures": rows,
          "uncertain": sorted(uncertain), "positional_errors": positional_errors})
except Exception as exc:
    emit({"error": type(exc).__name__})
    sys.exit(2)
